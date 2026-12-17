import Link from "next/link";
import { auth } from "@/lib/auth";
import { getPrimaryOrganizationForUser, listProspects, getProspectDashboardStats } from "@growthpilot/core";
import { NewProspectForm } from "./NewProspectForm";

const STATUS_BADGE: Record<string, string> = {
  pending: "gp-badge-neutral",
  researching: "gp-badge-warning",
  completed: "gp-badge-success",
  failed: "gp-badge-danger",
};

const PRIORITY_BADGE: Record<string, string> = {
  high: "gp-badge-danger",
  medium: "gp-badge-warning",
  low: "gp-badge-neutral",
};

function StatCard({ label, value, accent = "primary" }: { label: string; value: string | number; accent?: "primary" | "secondary" }) {
  return (
    <div className="gp-card px-4 py-3.5">
      <p className="text-xs text-[var(--color-text-muted)]">{label}</p>
      <p
        className="mt-1 text-xl font-semibold"
        style={{ color: accent === "primary" ? "var(--color-primary)" : "var(--color-secondary)" }}
      >
        {value}
      </p>
    </div>
  );
}

export default async function ProspectsPage() {
  const session = await auth();
  const context = await getPrimaryOrganizationForUser(session!.user.id);
  const organizationId = context!.organization.id;

  const [stats, prospects] = await Promise.all([
    getProspectDashboardStats(organizationId, session!.user.id),
    listProspects(organizationId, session!.user.id),
  ]);

  return (
    <div>
      <h1 className="gp-page-title">Prospect Intelligence</h1>
      <p className="gp-page-subtitle">
        Research a prospective client&apos;s website, get an evidence-backed audit, and see how good a lead-fit they are
        before you pitch.
      </p>

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Total prospects" value={stats.totalProspects} />
        <StatCard label="Pending research" value={stats.pendingResearch} accent="secondary" />
        <StatCard label="Audits completed" value={stats.auditsCompleted} />
        <StatCard label="High priority" value={stats.highPriority} accent="secondary" />
        <StatCard label="Added to CRM" value={stats.addedToCrm} />
      </div>

      <section className="mt-8 gp-card p-6">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">New prospect</h2>
        <div className="mt-3">
          <NewProspectForm />
        </div>
      </section>

      <section className="mt-8">
        <h2 className="gp-section-label mb-2">Prospects</h2>
        <div className="flex flex-col gap-2">
          {prospects.length === 0 && (
            <p className="gp-empty-state">No prospects yet. Add a business website above to start researching.</p>
          )}
          {prospects.map((p) => (
            <Link
              key={p.id}
              href={`/dashboard/prospects/${p.id}`}
              className="flex items-center justify-between gp-card p-3 text-sm hover:border-[var(--color-primary)]"
            >
              <div>
                <p className="font-medium text-[var(--color-text)]">{p.businessName || p.businessWebsite}</p>
                <p className="text-xs text-[var(--color-text-muted)]">{p.businessWebsite}</p>
              </div>
              <div className="flex items-center gap-2">
                {p.audit && (
                  <>
                    <span className="text-xs text-[var(--color-text-muted)]">Score {p.audit.overallScore}</span>
                    <span className={PRIORITY_BADGE[p.audit.qualificationPriority] ?? "gp-badge-neutral"}>
                      {p.audit.qualificationPriority} priority
                    </span>
                  </>
                )}
                <span className={STATUS_BADGE[p.status] ?? "gp-badge-neutral"}>{p.status}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
