import { prisma, Prisma } from "@growthpilot/db";
import { generateProspectAudit as runAiAudit } from "@growthpilot/ai";
import { requirePermission } from "./rbac";
import { PERMISSIONS } from "./permissions";
import { writeAuditLog } from "./audit";
import { enforceUsageLimit } from "./billing";
import { recordUsage } from "./usage";
import { NotFoundError } from "./errors";
import { researchProspectWebsite } from "./prospects";
import type { WebsiteResearchObservations } from "./prospect-research";

/**
 * Generates (or regenerates) the AI audit for a prospect. By default this
 * re-runs the website scan first so the audit reflects the current state of
 * the site; pass `reuseExistingResearch: true` for "Generate Again" flows
 * that only want a fresh AI pass over the research already on file (cheaper,
 * and doesn't re-trigger an outbound fetch/rate-limit hit for a simple
 * wording regeneration).
 *
 * On any failure (scan or AI step), the Prospect is marked "failed" with a
 * reason rather than left in "researching" -- callers must not infer success
 * from the absence of a thrown error alone without checking this.
 */
export async function generateAuditForProspect(input: {
  organizationId: string;
  actorUserId: string;
  prospectId: string;
  reuseExistingResearch?: boolean;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.PROSPECT_MANAGE);

  const prospect = await prisma.prospect.findFirst({
    where: { id: input.prospectId, organizationId: input.organizationId },
    include: { audit: true },
  });
  if (!prospect) throw new NotFoundError("Prospect not found in this organization");

  const periodStart = new Date();
  periodStart.setDate(1);
  periodStart.setHours(0, 0, 0, 0);
  const auditsThisMonth = await prisma.prospectAudit.count({
    where: { organizationId: input.organizationId, createdAt: { gte: periodStart } },
  });
  await enforceUsageLimit(input.organizationId, "monthlyProspectAudits", auditsThisMonth);

  const canReuse = Boolean(input.reuseExistingResearch && prospect.audit?.researchObservations);
  let observations: WebsiteResearchObservations;
  if (canReuse) {
    observations = prospect.audit!.researchObservations as unknown as WebsiteResearchObservations;
    await prisma.prospect.update({ where: { id: input.prospectId }, data: { status: "researching", failureReason: null } });
  } else {
    observations = await researchProspectWebsite(input.organizationId, input.actorUserId, input.prospectId);
  }

  try {
    const result = await runAiAudit({
      context: {
        businessName: prospect.businessName,
        location: prospect.location,
        industry: prospect.industry,
        targetService: prospect.targetService,
      },
      observations,
    });

    const sharedFields = {
      businessDescription: result.data.businessDescription,
      overallScore: result.data.scores.overall,
      websiteExperienceScore: result.data.scores.websiteExperience,
      seoOpportunityScore: result.data.scores.seoOpportunity,
      leadConversionScore: result.data.scores.leadConversion,
      trustScore: result.data.scores.trust,
      marketingReadinessScore: result.data.scores.marketingReadiness,
      findings: result.data.findings,
      opportunities: result.data.opportunities,
      recommendedServices: result.data.recommendedServices,
      qualificationScore: result.data.qualification.score,
      qualificationPriority: result.data.qualification.priority,
      qualificationReason: result.data.qualification.reason,
      missingInformation: result.data.qualification.missingInformation,
      researchObservations: observations as unknown as Prisma.InputJsonValue,
    };

    const audit = await prisma.prospectAudit.upsert({
      where: { prospectId: input.prospectId },
      create: {
        organizationId: input.organizationId,
        workspaceId: prospect.workspaceId,
        prospectId: input.prospectId,
        createdByUserId: input.actorUserId,
        ...sharedFields,
      },
      update: sharedFields,
    });

    await prisma.prospect.update({
      where: { id: input.prospectId },
      data: { status: "completed", failureReason: null },
    });

    await recordUsage({
      organizationId: input.organizationId,
      workspaceId: prospect.workspaceId,
      feature: "prospect_audit_generation",
      provider: "openai",
      model: result.model,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      createdByUserId: input.actorUserId,
    });

    await writeAuditLog({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: "prospect.audit_generated",
      targetType: "ProspectAudit",
      targetId: audit.id,
    });

    return audit;
  } catch (err) {
    await prisma.prospect.update({
      where: { id: input.prospectId },
      data: { status: "failed", failureReason: (err as Error).message },
    });
    throw err;
  }
}
