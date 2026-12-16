import Link from "next/link";
import { auth } from "@/lib/auth";
import {
  getPrimaryOrganizationForUser,
  getSocialPostResultsForVideo,
  listBrands,
  listVideoProjects,
} from "@growthpilot/core";
import { NewVideoForm } from "./NewVideoForm";
import { UploadVideoForm } from "./UploadVideoForm";
import { VideoProjectCard } from "./VideoProjectCard";

export default async function CreativePage({
  searchParams,
}: {
  searchParams: Promise<{ published?: string; failed?: string; project?: string }>;
}) {
  const { published, failed, project: publishedProjectId } = await searchParams;
  const session = await auth();
  const context = await getPrimaryOrganizationForUser(session!.user.id);
  const organizationId = context!.organization.id;

  const brands = await listBrands(organizationId, session!.user.id);

  if (brands.length === 0) {
    return (
      <div>
        <h1 className="gp-page-title">Creative & Video Studio</h1>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">
          Add a brand first.{" "}
          <Link href="/dashboard/brand" className="text-[var(--color-primary)] hover:underline">
            Go to Brand Settings
          </Link>
          .
        </p>
      </div>
    );
  }

  const projects = await listVideoProjects(organizationId, session!.user.id);

  const failedDetails =
    publishedProjectId && Number(failed) > 0
      ? (await getSocialPostResultsForVideo(organizationId, publishedProjectId, session!.user.id)).filter(
          (d) => d.status === "failed",
        )
      : [];

  return (
    <div>
      <h1 className="gp-page-title">Creative & Video Studio</h1>
      <p className="gp-page-subtitle">
        Concept → script → storyboard → images → voiceover → rendered video, end to end.
      </p>

      {(published !== undefined || failed !== undefined) && (
        <div className="mt-3 text-sm">
          {Number(published) > 0 && (
            <p className="text-[var(--color-success)]">
              Published to {published} connected account{Number(published) === 1 ? "" : "s"}.
            </p>
          )}
          {Number(failed) > 0 && (
            <p className="text-[var(--color-danger)]">
              {failed} publish attempt{Number(failed) === 1 ? "" : "s"} failed.
            </p>
          )}
          {failedDetails.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-[var(--color-danger)]">
              {failedDetails.map((d, i) => (
                <li key={i} className="capitalize">
                  {d.provider} ({d.account}): <span className="normal-case">{d.reason ?? "Unknown error"}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <section className="mt-6 gp-card p-6">
        <NewVideoForm brandId={brands[0].id} />
      </section>

      <section className="mt-6 gp-card p-6">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Upload your own video</h2>
        <p className="mt-1 text-xs text-[var(--color-text-muted)]">
          Already have a finished video? Upload it here and publish it straight to your connected accounts, no
          AI generation step needed.
        </p>
        <div className="mt-3">
          <UploadVideoForm brandId={brands[0].id} />
        </div>
      </section>

      <section className="mt-8 flex flex-col gap-4">
        {projects.length === 0 && <p className="text-sm text-[var(--color-text-muted)]">No videos started yet.</p>}
        {projects.map((project) => (
          <VideoProjectCard key={project.id} project={project} />
        ))}
      </section>
    </div>
  );
}
