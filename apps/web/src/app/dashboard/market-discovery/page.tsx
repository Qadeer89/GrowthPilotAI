import Link from "next/link";
import { auth } from "@/lib/auth";
import { getPrimaryOrganizationForUser, listMarketScans, listReviewQueue } from "@growthpilot/core";
import { NewScanForm } from "./NewScanForm";
import { ReviewQueueItem } from "./ReviewQueueItem";

const STATUS_BADGE: Record<string, string> = {
  pending: "gp-badge-neutral",
  running: "gp-badge-warning",
  completed: "gp-badge-success",
  failed: "gp-badge-danger",
};

export default async function MarketDiscoveryPage() {
  const session = await auth();
  const context = await getPrimaryOrganizationForUser(session!.user.id);
  const organizationId = context!.organization.id;

  const [scans, reviewQueue] = await Promise.all([
    listMarketScans(organizationId, session!.user.id),
    listReviewQueue(organizationId, session!.user.id),
  ]);

  return (
    <div>
      <h1 className="gp-page-title">Market Discovery</h1>
      <p className="gp-page-subtitle">
        Discover businesses in a niche/area from free, public sources (OpenStreetMap). No paid provider is used -- see
        discovered-business status for each record&apos;s verification level.
      </p>

      <section className="mt-8 gp-card p-6">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">New scan</h2>
        <div className="mt-3">
          <NewScanForm />
        </div>
      </section>

      {reviewQueue.length > 0 && (
        <section className="mt-8">
          <h2 className="gp-section-label mb-2">Review queue ({reviewQueue.length})</h2>
          <p className="text-xs text-[var(--color-text-muted)] mb-2">
            Possible duplicates where some signals matched and some conflicted or were missing. Nothing here was
            auto-merged -- confirm or reject each pair.
          </p>
          <div className="flex flex-col gap-2">
            {reviewQueue.map((c) => (
              <ReviewQueueItem key={c.id} candidate={c} />
            ))}
          </div>
        </section>
      )}

      <section className="mt-8">
        <h2 className="gp-section-label mb-2">Scans</h2>
        <div className="flex flex-col gap-2">
          {scans.length === 0 && <p className="gp-empty-state">No scans yet. Run one above to get started.</p>}
          {scans.map((s) => (
            <Link
              key={s.id}
              href={`/dashboard/market-discovery/${s.id}`}
              className="flex items-center justify-between gp-card p-3 text-sm hover:border-[var(--color-primary)]"
            >
              <div>
                <p className="font-medium text-[var(--color-text)]">
                  {s.nicheKey} &middot; {s.areaLabel}
                </p>
                <p className="text-xs text-[var(--color-text-muted)]">
                  {s.totalDiscovered} discovered{s.cacheHit ? " (cached)" : ""} &middot; {s.overpassRequestCount} Overpass
                  request(s)
                </p>
              </div>
              <span className={STATUS_BADGE[s.status] ?? "gp-badge-neutral"}>{s.status}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
