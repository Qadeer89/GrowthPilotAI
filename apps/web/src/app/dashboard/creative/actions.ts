"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import {
  createUploadedVideoProject,
  generateAndSaveVideoScript,
  generateVideoAssets,
  getPrimaryOrganizationForUser,
  publishVideoProject,
  renderVideo,
  suggestVideoTopics,
} from "@growthpilot/core";

export type ActionResult = { error: string } | undefined;

export type SuggestTopicsResult = { topics: string[] } | { error: string };

export async function suggestTopicsAction(brandId: string): Promise<SuggestTopicsResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };

  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  try {
    const topics = await suggestVideoTopics({
      organizationId: context.organization.id,
      brandId,
      actorUserId: session.user.id,
    });
    return { topics };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not suggest topics.";
    return { error: message };
  }
}

export async function generateScriptAction(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };

  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const brandId = String(formData.get("brandId") ?? "");
  const topic = String(formData.get("topic") ?? "").trim();
  if (!brandId || !topic) return { error: "Brand and video topic are required." };

  try {
    await generateAndSaveVideoScript({
      organizationId: context.organization.id,
      brandId,
      actorUserId: session.user.id,
      topic,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not generate video script.";
    return { error: message };
  }

  revalidatePath("/dashboard/creative");
  return undefined;
}

export async function generateAssetsAction(formData: FormData) {
  const session = await auth();
  if (!session?.user) return;
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return;

  const videoProjectId = String(formData.get("videoProjectId") ?? "");
  if (!videoProjectId) return;

  await generateVideoAssets({
    organizationId: context.organization.id,
    videoProjectId,
    actorUserId: session.user.id,
  });

  revalidatePath("/dashboard/creative");
}

export async function renderVideoAction(formData: FormData) {
  const session = await auth();
  if (!session?.user) return;
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return;

  const videoProjectId = String(formData.get("videoProjectId") ?? "");
  if (!videoProjectId) return;

  try {
    await renderVideo({
      organizationId: context.organization.id,
      videoProjectId,
      actorUserId: session.user.id,
    });
  } catch {
    // renderVideo already persists status "failed" + failureReason before
    // rethrowing — swallow here so the page re-renders showing that state
    // instead of crashing to the Next.js error boundary.
  }

  revalidatePath("/dashboard/creative");
}

// Matches the Server Action/nginx body-size ceiling (500mb) -- this is the
// actual product limit, not just an infra cap.
const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

export async function uploadVideoAction(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user) return { error: "Not signed in." };

  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return { error: "No organization found." };

  const brandId = String(formData.get("brandId") ?? "");
  const topic = String(formData.get("topic") ?? "").trim();
  const file = formData.get("video");
  if (!brandId || !topic) return { error: "Brand and a caption/topic are required." };
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a video file to upload." };
  if (!file.type.startsWith("video/")) return { error: "That file doesn't look like a video." };
  if (file.size > MAX_UPLOAD_BYTES) {
    return { error: `Video is too large (${(file.size / (1024 * 1024)).toFixed(0)}MB). Max is 100MB.` };
  }

  try {
    const fileBuffer = Buffer.from(await file.arrayBuffer());
    await createUploadedVideoProject({
      organizationId: context.organization.id,
      brandId,
      topic,
      actorUserId: session.user.id,
      fileBuffer,
      mimeType: file.type,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not upload video.";
    return { error: message };
  }

  revalidatePath("/dashboard/creative");
  return undefined;
}

export async function publishVideoAction(formData: FormData) {
  const session = await auth();
  if (!session?.user) return;
  const context = await getPrimaryOrganizationForUser(session.user.id);
  if (!context) return;

  const videoProjectId = String(formData.get("videoProjectId") ?? "");
  if (!videoProjectId) return;

  const results = await publishVideoProject({
    organizationId: context.organization.id,
    videoProjectId,
    actorUserId: session.user.id,
  });

  revalidatePath("/dashboard/creative");

  const published = results.filter((r) => r.status === "published").length;
  const failed = results.filter((r) => r.status === "failed").length;
  // Per-provider results are already persisted on the SocialPost rows
  // publishVideoProject just wrote -- the page re-reads them by
  // videoProjectId instead of carrying the full result list (which can
  // include long failure messages) in the URL's query string, where it can
  // exceed the browser/proxy URL length limit and crash the page on load.
  redirect(`/dashboard/creative?published=${published}&failed=${failed}&project=${videoProjectId}`);
}
