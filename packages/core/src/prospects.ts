import { prisma } from "@growthpilot/db";
import { requireMembership, requirePermission } from "./rbac";
import { PERMISSIONS } from "./permissions";
import { writeAuditLog } from "./audit";
import { enforceUsageLimit } from "./billing";
import { checkRateLimit } from "./rate-limit";
import { NotFoundError, ValidationError } from "./errors";
import { scanWebsite, type WebsiteResearchObservations } from "./prospect-research";

/**
 * Accepts a website typed with or without an `http(s)://` scheme (the new-
 * prospect form takes plain text, not an `<input type="url">`) and returns
 * both the absolute URL to store/scan and the lowercased-host dedup key --
 * no protocol/www/trailing slash/query string (spec Section 2/8: "avoid
 * duplicate prospect records where practical"). Throws ValidationError for
 * anything that isn't a well-formed http(s) URL; this is a syntax check
 * only, not the SSRF/reachability validation the website scanner itself
 * does before ever fetching the URL.
 */
function parseWebsite(raw: string): { url: URL; normalizedWebsite: string } {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    throw new ValidationError("Enter a valid website URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ValidationError("Enter a valid website URL");
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!host.includes(".")) {
    throw new ValidationError("Enter a valid website URL");
  }
  const normalizedWebsite = `${host}${url.pathname}`.replace(/\/+$/, "");
  return { url, normalizedWebsite };
}

export function normalizeWebsite(raw: string): string {
  return parseWebsite(raw).normalizedWebsite;
}

export async function createProspect(input: {
  organizationId: string;
  workspaceId: string;
  actorUserId: string;
  businessWebsite: string;
  businessName?: string;
  location?: string;
  industry?: string;
  targetService?: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.PROSPECT_MANAGE);

  const { url, normalizedWebsite } = parseWebsite(input.businessWebsite);

  const existing = await prisma.prospect.findUnique({
    where: { organizationId_normalizedWebsite: { organizationId: input.organizationId, normalizedWebsite } },
  });
  if (existing) return existing;

  const periodStart = new Date();
  periodStart.setDate(1);
  periodStart.setHours(0, 0, 0, 0);
  const prospectsThisMonth = await prisma.prospect.count({
    where: { organizationId: input.organizationId, createdAt: { gte: periodStart } },
  });
  await enforceUsageLimit(input.organizationId, "monthlyProspectResearch", prospectsThisMonth);

  const prospect = await prisma.prospect.create({
    data: {
      organizationId: input.organizationId,
      workspaceId: input.workspaceId,
      businessWebsite: url.toString(),
      normalizedWebsite,
      businessName: input.businessName?.trim() || null,
      location: input.location?.trim() || null,
      industry: input.industry?.trim() || null,
      targetService: input.targetService?.trim() || null,
      createdByUserId: input.actorUserId,
    },
  });

  await writeAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    action: "prospect.created",
    targetType: "Prospect",
    targetId: prospect.id,
  });

  return prospect;
}

/**
 * Lets the agency fix a prospect's website/name after a bad entry -- e.g. a
 * typo'd domain that failed research, or a URL typed without a scheme that
 * the scanner then rejected (createProspect's dedup-by-normalizedWebsite
 * return-existing behavior means re-submitting the "add prospect" form with
 * a corrected URL just hands back the same stuck record, with no way to
 * actually correct it). Resets status back to "pending" and clears any
 * failureReason so the corrected website can be researched again.
 */
export async function updateProspectWebsite(input: {
  organizationId: string;
  actorUserId: string;
  prospectId: string;
  businessWebsite: string;
  businessName?: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.PROSPECT_MANAGE);

  const prospect = await prisma.prospect.findFirst({
    where: { id: input.prospectId, organizationId: input.organizationId },
  });
  if (!prospect) throw new NotFoundError("Prospect not found in this organization");

  const { url, normalizedWebsite } = parseWebsite(input.businessWebsite);

  if (normalizedWebsite !== prospect.normalizedWebsite) {
    const clash = await prisma.prospect.findUnique({
      where: { organizationId_normalizedWebsite: { organizationId: input.organizationId, normalizedWebsite } },
    });
    if (clash) throw new ValidationError("Another prospect already uses this website");
  }

  const updated = await prisma.prospect.update({
    where: { id: input.prospectId },
    data: {
      businessWebsite: url.toString(),
      normalizedWebsite,
      businessName: input.businessName?.trim() || prospect.businessName,
      status: "pending",
      failureReason: null,
    },
  });

  await writeAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    action: "prospect.website_edited",
    targetType: "Prospect",
    targetId: updated.id,
  });

  return updated;
}

/** Scoped by organizationId — any member can view, same as listWorkspaces. */
export async function listProspects(organizationId: string, actorUserId: string) {
  await requireMembership(organizationId, actorUserId);

  return prisma.prospect.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    include: {
      audit: {
        select: { overallScore: true, qualificationScore: true, qualificationPriority: true },
      },
      leads: { select: { id: true } },
    },
  });
}

export async function getProspect(organizationId: string, actorUserId: string, prospectId: string) {
  await requireMembership(organizationId, actorUserId);

  const prospect = await prisma.prospect.findFirst({
    where: { id: prospectId, organizationId },
    include: { audit: true, outreach: true, leads: { select: { id: true } } },
  });
  if (!prospect) throw new NotFoundError("Prospect not found in this organization");

  return prospect;
}

/**
 * Runs the website scanner (safe-fetch + HTML analysis) for one prospect and
 * records the outcome on the Prospect row. Deliberately stops at "researching"
 * on success rather than "completed" -- this function only performs the raw
 * website scan; Phase 4's AI audit generation is what turns these
 * observations into a scored ProspectAudit and flips status to "completed".
 * Rate-limited per organization since this triggers an outbound HTTP fetch
 * to an arbitrary, user-submitted URL on every call.
 */
export async function researchProspectWebsite(
  organizationId: string,
  actorUserId: string,
  prospectId: string,
): Promise<WebsiteResearchObservations> {
  await requirePermission(organizationId, actorUserId, PERMISSIONS.PROSPECT_MANAGE);

  const prospect = await prisma.prospect.findFirst({ where: { id: prospectId, organizationId } });
  if (!prospect) throw new NotFoundError("Prospect not found in this organization");

  checkRateLimit(`prospect-research:${organizationId}`, 20, 60_000);

  await prisma.prospect.update({ where: { id: prospectId }, data: { status: "researching", failureReason: null } });

  try {
    const observations = await scanWebsite(prospect.businessWebsite);

    await writeAuditLog({
      organizationId,
      actorUserId,
      action: "prospect.researched",
      targetType: "Prospect",
      targetId: prospectId,
    });

    return observations;
  } catch (err) {
    await prisma.prospect.update({
      where: { id: prospectId },
      data: { status: "failed", failureReason: (err as Error).message },
    });
    throw err;
  }
}

export async function getProspectDashboardStats(organizationId: string, actorUserId: string) {
  await requireMembership(organizationId, actorUserId);

  const [totalProspects, pendingResearch, auditsCompleted, highPriority, addedToCrm] = await Promise.all([
    prisma.prospect.count({ where: { organizationId } }),
    prisma.prospect.count({ where: { organizationId, status: { in: ["pending", "researching"] } } }),
    prisma.prospect.count({ where: { organizationId, status: "completed" } }),
    prisma.prospectAudit.count({ where: { organizationId, qualificationPriority: "high" } }),
    prisma.prospect.count({ where: { organizationId, leads: { some: {} } } }),
  ]);

  return { totalProspects, pendingResearch, auditsCompleted, highPriority, addedToCrm };
}

/**
 * Converts a prospect into a Lead ("Add to CRM") -- the Phase 7 handoff
 * from Prospect Intelligence into the existing Leads & CRM pipeline.
 * Requires both PROSPECT_MANAGE and LEADS_MANAGE since it both acts on the
 * prospect and writes into the Lead table. Email is a required, explicit
 * input rather than silently reused from the website scan: a scan only
 * ever *suggests* an email (contactInfo.emailsFound), it never confirms one
 * belongs to a real point of contact, and Lead.email is not nullable.
 */
export async function addProspectToCrm(input: {
  organizationId: string;
  actorUserId: string;
  prospectId: string;
  email: string;
  name?: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.PROSPECT_MANAGE);
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.LEADS_MANAGE);

  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ValidationError("A valid email is required");

  const prospect = await prisma.prospect.findFirst({
    where: { id: input.prospectId, organizationId: input.organizationId },
    include: { leads: { select: { id: true } } },
  });
  if (!prospect) throw new NotFoundError("Prospect not found in this organization");
  if (prospect.leads.length > 0) throw new ValidationError("This prospect has already been added to the CRM");

  const lead = await prisma.lead.create({
    data: {
      organizationId: input.organizationId,
      workspaceId: prospect.workspaceId,
      prospectId: prospect.id,
      name: input.name?.trim() || prospect.businessName || null,
      email,
      status: "new",
    },
  });

  await writeAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    action: "prospect.addedToCrm",
    targetType: "Lead",
    targetId: lead.id,
    metadata: { prospectId: prospect.id },
  });

  return lead;
}
