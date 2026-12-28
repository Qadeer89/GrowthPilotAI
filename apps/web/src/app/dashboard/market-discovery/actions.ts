"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { getPrimaryOrganizationForUser, listWorkspaces, startMarketScan, reviewMatchCandidate } from "@growthpilot/core";

export type ActionResult = { error: string } | undefined;

export async function startMarketScanAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const nicheKey = String(formData.get("nicheKey") ?? "").trim();
  const areaLabel = String(formData.get("areaLabel") ?? "").trim();
  if (!nicheKey) return { error: "Choose a niche." };
  if (!areaLabel) return { error: "Enter an area, e.g. \"Dallas, TX\"." };

  const workspaces = await listWorkspaces(context.organization.id, session.user.id);
  if (workspaces.length === 0) return { error: "No workspace found for this organization." };

  try {
    await startMarketScan({
      organizationId: context.organization.id,
      workspaceId: workspaces[0].id,
      actorUserId: session.user.id,
      nicheKey,
      areaLabel,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not run this scan." };
  }

  revalidatePath("/dashboard/market-discovery");
  return undefined;
}

export async function reviewMatchCandidateAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const matchCandidateId = String(formData.get("matchCandidateId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  if (!matchCandidateId) return { error: "Missing match candidate id." };
  if (decision !== "confirmed_merge" && decision !== "rejected") return { error: "Invalid decision." };

  try {
    await reviewMatchCandidate({
      organizationId: context.organization.id,
      actorUserId: session.user.id,
      matchCandidateId,
      decision,
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Could not record this decision." };
  }

  revalidatePath("/dashboard/market-discovery");
  return undefined;
}
