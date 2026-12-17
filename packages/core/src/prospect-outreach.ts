import { prisma } from "@growthpilot/db";
import { generateProspectOutreach as runAiOutreach, type ProspectAuditSummary } from "@growthpilot/ai";
import { requirePermission, requireMembership } from "./rbac";
import { PERMISSIONS } from "./permissions";
import { writeAuditLog } from "./audit";
import { enforceUsageLimit } from "./billing";
import { recordUsage } from "./usage";
import { NotFoundError, ValidationError } from "./errors";

interface RawFinding {
  title?: string;
  recommendation?: string;
}
interface RawOpportunity {
  opportunity?: string;
  suggestedSolution?: string;
  relevantService?: string;
}

function toAuditSummary(audit: {
  businessDescription: string | null;
  overallScore: number;
  findings: unknown;
  opportunities: unknown;
  recommendedServices: string[];
  qualificationReason: string;
}): ProspectAuditSummary {
  const findings = Array.isArray(audit.findings) ? (audit.findings as RawFinding[]) : [];
  const opportunities = Array.isArray(audit.opportunities) ? (audit.opportunities as RawOpportunity[]) : [];

  return {
    businessDescription: audit.businessDescription,
    overallScore: audit.overallScore,
    findings: findings.map((f) => ({ title: f.title ?? "", recommendation: f.recommendation ?? "" })),
    opportunities: opportunities.map((o) => ({
      opportunity: o.opportunity ?? "",
      suggestedSolution: o.suggestedSolution ?? "",
      relevantService: o.relevantService ?? "",
    })),
    recommendedServices: audit.recommendedServices,
    qualificationReason: audit.qualificationReason,
  };
}

/**
 * Generates (or regenerates) outreach content for a prospect. Requires an
 * existing audit -- outreach is grounded in the audit's vetted findings/
 * opportunities, never in raw scraped page text, so there must be one to
 * draw from. Overwrites in place (no version history), matching the spec's
 * "all generated content must remain editable" -- see updateProspectOutreach
 * for the user's own edits after generation.
 */
export async function generateOutreachForProspect(input: {
  organizationId: string;
  actorUserId: string;
  prospectId: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.PROSPECT_MANAGE);

  const prospect = await prisma.prospect.findFirst({
    where: { id: input.prospectId, organizationId: input.organizationId },
    include: { audit: true },
  });
  if (!prospect) throw new NotFoundError("Prospect not found in this organization");
  if (!prospect.audit) throw new ValidationError("Generate an audit for this prospect before generating outreach.");

  const periodStart = new Date();
  periodStart.setDate(1);
  periodStart.setHours(0, 0, 0, 0);
  const outreachThisMonth = await prisma.prospectOutreach.count({
    where: { organizationId: input.organizationId, createdAt: { gte: periodStart } },
  });
  await enforceUsageLimit(input.organizationId, "monthlyProspectOutreach", outreachThisMonth);

  const result = await runAiOutreach({
    context: {
      businessName: prospect.businessName,
      location: prospect.location,
      industry: prospect.industry,
      targetService: prospect.targetService,
    },
    audit: toAuditSummary(prospect.audit),
  });

  const sharedFields = {
    coldEmailSubject: result.data.coldEmailSubject,
    coldEmailBody: result.data.coldEmailBody,
    linkedinMessage: result.data.linkedinMessage,
    videoScript: result.data.videoScript,
    salesPitch: result.data.salesPitch,
  };

  const outreach = await prisma.prospectOutreach.upsert({
    where: { prospectId: input.prospectId },
    create: {
      organizationId: input.organizationId,
      prospectId: input.prospectId,
      createdByUserId: input.actorUserId,
      ...sharedFields,
    },
    update: sharedFields,
  });

  await recordUsage({
    organizationId: input.organizationId,
    workspaceId: prospect.workspaceId,
    feature: "prospect_outreach_generation",
    provider: "openai",
    model: result.model,
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
    createdByUserId: input.actorUserId,
  });

  await writeAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    action: "prospect.outreach_generated",
    targetType: "ProspectOutreach",
    targetId: outreach.id,
  });

  return outreach;
}

/**
 * Saves the user's own manual edits to previously-generated outreach
 * content. No AI call -- this is the "must remain fully editable" half of
 * the feature. Only overwrites fields actually provided.
 */
export async function updateProspectOutreach(input: {
  organizationId: string;
  actorUserId: string;
  prospectId: string;
  coldEmailSubject?: string;
  coldEmailBody?: string;
  linkedinMessage?: string;
  videoScript?: string;
  salesPitch?: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.PROSPECT_MANAGE);

  const existing = await prisma.prospectOutreach.findFirst({
    where: { prospectId: input.prospectId, organizationId: input.organizationId },
  });
  if (!existing) throw new NotFoundError("No outreach content exists yet for this prospect");

  const outreach = await prisma.prospectOutreach.update({
    where: { prospectId: input.prospectId },
    data: {
      coldEmailSubject: input.coldEmailSubject,
      coldEmailBody: input.coldEmailBody,
      linkedinMessage: input.linkedinMessage,
      videoScript: input.videoScript,
      salesPitch: input.salesPitch,
    },
  });

  await writeAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    action: "prospect.outreach_edited",
    targetType: "ProspectOutreach",
    targetId: outreach.id,
  });

  return outreach;
}

export async function getProspectOutreach(organizationId: string, actorUserId: string, prospectId: string) {
  await requireMembership(organizationId, actorUserId);

  return prisma.prospectOutreach.findFirst({ where: { prospectId, organizationId } });
}
