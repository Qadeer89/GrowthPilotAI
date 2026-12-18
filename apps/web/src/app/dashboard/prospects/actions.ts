"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import {
  getPrimaryOrganizationForUser,
  listWorkspaces,
  createProspect,
  updateProspectWebsite,
  researchProspectWebsite,
  generateAuditForProspect,
  generateOutreachForProspect,
  updateProspectOutreach,
  addProspectToCrm,
  updateProspectAudit,
} from "@growthpilot/core";

export type ActionResult = { error: string } | undefined;

export async function createProspectAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const businessWebsite = String(formData.get("businessWebsite") ?? "").trim();
  if (!businessWebsite) return { error: "A business website is required." };

  const workspaces = await listWorkspaces(context.organization.id, session.user.id);
  if (workspaces.length === 0) return { error: "No workspace found for this organization." };

  try {
    await createProspect({
      organizationId: context.organization.id,
      workspaceId: workspaces[0].id,
      actorUserId: session.user.id,
      businessWebsite,
      businessName: String(formData.get("businessName") ?? "").trim() || undefined,
      location: String(formData.get("location") ?? "").trim() || undefined,
      industry: String(formData.get("industry") ?? "").trim() || undefined,
      targetService: String(formData.get("targetService") ?? "").trim() || undefined,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not add this prospect." };
  }

  revalidatePath("/dashboard/prospects");
  return undefined;
}

export async function researchProspectAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const prospectId = String(formData.get("prospectId") ?? "");
  if (!prospectId) return { error: "Missing prospect id." };

  try {
    await researchProspectWebsite(context.organization.id, session.user.id, prospectId);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not research this website." };
  }

  revalidatePath(`/dashboard/prospects/${prospectId}`);
  revalidatePath("/dashboard/prospects");
  return undefined;
}

export async function generateOutreachAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const prospectId = String(formData.get("prospectId") ?? "");
  if (!prospectId) return { error: "Missing prospect id." };

  try {
    await generateOutreachForProspect({
      organizationId: context.organization.id,
      actorUserId: session.user.id,
      prospectId,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not generate outreach content." };
  }

  revalidatePath(`/dashboard/prospects/${prospectId}`);
  return undefined;
}

export async function saveOutreachAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const prospectId = String(formData.get("prospectId") ?? "");
  if (!prospectId) return { error: "Missing prospect id." };

  try {
    await updateProspectOutreach({
      organizationId: context.organization.id,
      actorUserId: session.user.id,
      prospectId,
      coldEmailSubject: String(formData.get("coldEmailSubject") ?? ""),
      coldEmailBody: String(formData.get("coldEmailBody") ?? ""),
      linkedinMessage: String(formData.get("linkedinMessage") ?? ""),
      videoScript: String(formData.get("videoScript") ?? ""),
      salesPitch: String(formData.get("salesPitch") ?? ""),
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save your edits." };
  }

  revalidatePath(`/dashboard/prospects/${prospectId}`);
  return undefined;
}

export async function generateAuditAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const prospectId = String(formData.get("prospectId") ?? "");
  if (!prospectId) return { error: "Missing prospect id." };
  const reuseExistingResearch = String(formData.get("reuseExistingResearch") ?? "") === "true";

  try {
    await generateAuditForProspect({
      organizationId: context.organization.id,
      actorUserId: session.user.id,
      prospectId,
      reuseExistingResearch,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not generate the audit." };
  }

  revalidatePath(`/dashboard/prospects/${prospectId}`);
  revalidatePath("/dashboard/prospects");
  return undefined;
}

export async function addProspectToCrmAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const prospectId = String(formData.get("prospectId") ?? "");
  if (!prospectId) return { error: "Missing prospect id." };
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "An email is required to add this prospect to the CRM." };

  try {
    await addProspectToCrm({
      organizationId: context.organization.id,
      actorUserId: session.user.id,
      prospectId,
      email,
      name: String(formData.get("name") ?? "").trim() || undefined,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not add this prospect to the CRM." };
  }

  revalidatePath(`/dashboard/prospects/${prospectId}`);
  revalidatePath("/dashboard/prospects");
  revalidatePath("/dashboard/leads");
  return undefined;
}

export async function saveAuditAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const prospectId = String(formData.get("prospectId") ?? "");
  if (!prospectId) return { error: "Missing prospect id." };

  const toNumber = (key: string) => {
    const raw = formData.get(key);
    if (raw === null || raw === "") return undefined;
    const num = Number(raw);
    return Number.isNaN(num) ? undefined : num;
  };
  const toList = (key: string) =>
    String(formData.get(key) ?? "")
      .split(/\r?\n|,/)
      .map((s) => s.trim())
      .filter(Boolean);

  try {
    await updateProspectAudit({
      organizationId: context.organization.id,
      actorUserId: session.user.id,
      prospectId,
      businessDescription: String(formData.get("businessDescription") ?? ""),
      overallScore: toNumber("overallScore"),
      websiteExperienceScore: toNumber("websiteExperienceScore"),
      seoOpportunityScore: toNumber("seoOpportunityScore"),
      leadConversionScore: toNumber("leadConversionScore"),
      trustScore: toNumber("trustScore"),
      marketingReadinessScore: toNumber("marketingReadinessScore"),
      recommendedServices: toList("recommendedServices"),
      qualificationScore: toNumber("qualificationScore"),
      qualificationPriority: String(formData.get("qualificationPriority") ?? ""),
      qualificationReason: String(formData.get("qualificationReason") ?? ""),
      missingInformation: toList("missingInformation"),
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not save your edits to the audit." };
  }

  revalidatePath(`/dashboard/prospects/${prospectId}`);
  revalidatePath("/dashboard/prospects");
  return undefined;
}

export async function updateProspectWebsiteAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const prospectId = String(formData.get("prospectId") ?? "");
  const businessWebsite = String(formData.get("businessWebsite") ?? "").trim();
  if (!prospectId) return { error: "Missing prospect id." };
  if (!businessWebsite) return { error: "A business website is required." };

  try {
    await updateProspectWebsite({
      organizationId: context.organization.id,
      actorUserId: session.user.id,
      prospectId,
      businessWebsite,
      businessName: String(formData.get("businessName") ?? "").trim() || undefined,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not update this prospect's website." };
  }

  revalidatePath(`/dashboard/prospects/${prospectId}`);
  revalidatePath("/dashboard/prospects");
  return undefined;
}
