import { auth } from "@/lib/auth";
import { getPrimaryOrganizationForUser, getMarketScan } from "@growthpilot/core";

const VERIFICATION_BADGE: Record<string, string> = {
  discovered: "gp-badge-neutral",
  website_verified: "gp-badge-warning",
  contact_verified: "gp-badge-success",
  manually_confirmed: "gp-badge-success",
};

export default async function MarketScanDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  const context = await getPrimaryOrganizationForUser(session!.user.id);
  const organizationId = context!.organization.id;

  const scan = await getMarketScan(organizationId, session!.user.id, id);

  const withPhone = scan.businesses.filter((b) => b.phoneKnown).length;
  const withWebsite = scan.businesses.filter((b) => b.websiteKnown).length;
  const verified = scan.businesses.filter((b) => b.verificationStatus !== "discovered").length;

  return (
    <div>
      <h1 className="gp-page-title">
        {scan.nicheKey} &middot; {scan.areaLabel}
      </h1>
      <p className="gp-page-subtitle">
        {scan.totalDiscovered} businesses discovered via OpenStreetMap (community-mapped coverage, not a verified total
        market count). {withPhone} of {scan.totalDiscovered} have a known phone number, {withWebsite} have a known
        website, {verified} reached a higher verification status.
      </p>

      <section className="mt-8">
        <h2 className="gp-section-label mb-2">Discovered businesses</h2>
        <div className="flex flex-col gap-2">
          {scan.businesses.length === 0 && <p className="gp-empty-state">No businesses discovered in this area for this niche.</p>}
          {scan.businesses.map((b) => (
            <div key={b.id} className="gp-card p-3 text-sm">
              <div className="flex items-center justify-between">
                <p className="font-medium text-[var(--color-text)]">{b.name}</p>
                <span className={VERIFICATION_BADGE[b.verificationStatus] ?? "gp-badge-neutral"}>
                  {b.verificationStatus.replace(/_/g, " ")}
                </span>
              </div>
              <p className="text-xs text-[var(--color-text-muted)]">{b.address ?? "Address unknown"}</p>
              <p className="text-xs text-[var(--color-text-muted)]">
                {b.phoneKnown ? b.phone : "Phone unknown"} &middot; {b.websiteKnown ? b.website : "Website unknown"}
              </p>
              {b.verificationFailureReason && (
                <p className="mt-1 text-xs text-[var(--color-danger)]">{b.verificationFailureReason}</p>
              )}
              {b.classificationEvidence && (
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">AI classification: {b.classificationEvidence}</p>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
