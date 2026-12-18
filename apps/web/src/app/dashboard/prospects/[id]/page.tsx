import Link from "next/link";
import { auth } from "@/lib/auth";
import { getPrimaryOrganizationForUser, getProspect } from "@growthpilot/core";
import { ProspectActions } from "./ProspectActions";
import { OutreachSection } from "./OutreachSection";
import { CrmSection } from "./CrmSection";
import { EditAuditForm } from "./EditAuditForm";
import { ExportPdfButton } from "./ExportPdfButton";
import { EditProspectWebsiteForm } from "./EditProspectWebsiteForm";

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

interface Finding {
  title: string;
  description: string;
  evidence: string;
  sourceUrl: string | null;
  businessImpact: string;
  recommendation: string;
  confidence: string;
}

interface Opportunity {
  opportunity: string;
  whyItMatters: string;
  suggestedSolution: string;
  relevantService: string;
  complexity: string;
  expectedOutcome: string;
}

function ScoreTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="gp-card px-4 py-3.5">
      <p className="text-xs text-[var(--color-text-muted)]">{label}</p>
      <p className="mt-1 text-xl font-semibold text-[var(--color-primary)]">{value}</p>
    </div>
  );
}

export default async function ProspectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  const context = await getPrimaryOrganizationForUser(session!.user.id);
  const organizationId = context!.organization.id;

  const prospect = await getProspect(organizationId, session!.user.id, id);
  const audit = prospect.audit;
  const findings = (audit?.findings as unknown as Finding[] | undefined) ?? [];
  const opportunities = (audit?.opportunities as unknown as Opportunity[] | undefined) ?? [];
  const researchObservations = audit?.researchObservations as unknown as
    | { contactInfo?: { emailsFound?: string[] } }
    | undefined;
  const suggestedEmail = researchObservations?.contactInfo?.emailsFound?.[0] ?? "";

  return (
    <div>
      <style>{`
        @media print {
          body * { visibility: hidden; }
          #prospect-audit-report, #prospect-audit-report * { visibility: visible; }
          #prospect-audit-report { position: absolute; top: 0; left: 0; width: 100%; }
          .no-print { display: none !important; }
        }
      `}</style>

      <Link href="/dashboard/prospects" className="no-print text-sm text-[var(--color-primary)] hover:underline">
        ← Back to Prospect Intelligence
      </Link>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="gp-page-title">{prospect.businessName || prospect.businessWebsite}</h1>
          <p className="gp-page-subtitle">
            {prospect.businessWebsite}
            {prospect.industry ? ` · ${prospect.industry}` : ""}
            {prospect.location ? ` · ${prospect.location}` : ""}
          </p>
        </div>
        <span className={STATUS_BADGE[prospect.status] ?? "gp-badge-neutral"}>{prospect.status}</span>
      </div>

      <div className="no-print mt-2">
        <EditProspectWebsiteForm
          prospectId={prospect.id}
          businessWebsite={prospect.businessWebsite}
          businessName={prospect.businessName ?? ""}
        />
      </div>

      {prospect.status === "failed" && prospect.failureReason && (
        <p className="mt-3 rounded-md border border-[var(--color-danger)] bg-[var(--color-danger)]/10 px-3 py-2 text-sm text-[var(--color-danger)]">
          Last attempt failed: {prospect.failureReason}
        </p>
      )}

      <div className="no-print mt-5">
        <ProspectActions prospectId={prospect.id} hasAudit={Boolean(audit)} />
      </div>

      {!audit && (
        <p className="gp-empty-state mt-8">
          No audit yet. Click &quot;Generate audit&quot; above to scan the website and produce a scored report.
        </p>
      )}

      {audit && (
        <div id="prospect-audit-report" className="mt-8 flex flex-col gap-8">
          <div className="no-print flex items-center justify-end gap-3">
            <EditAuditForm
              prospectId={prospect.id}
              audit={{
                businessDescription: audit.businessDescription ?? "",
                overallScore: audit.overallScore,
                websiteExperienceScore: audit.websiteExperienceScore,
                seoOpportunityScore: audit.seoOpportunityScore,
                leadConversionScore: audit.leadConversionScore,
                trustScore: audit.trustScore,
                marketingReadinessScore: audit.marketingReadinessScore,
                recommendedServices: audit.recommendedServices,
                qualificationScore: audit.qualificationScore,
                qualificationPriority: audit.qualificationPriority,
                qualificationReason: audit.qualificationReason,
                missingInformation: audit.missingInformation,
              }}
            />
            <ExportPdfButton />
          </div>

          {audit.businessDescription && (
            <section>
              <h2 className="gp-section-label mb-2">Business overview</h2>
              <p className="gp-card p-4 text-sm text-[var(--color-text)]">{audit.businessDescription}</p>
            </section>
          )}

          <section>
            <h2 className="gp-section-label mb-2">Scores</h2>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              <ScoreTile label="Overall" value={audit.overallScore} />
              <ScoreTile label="Website experience" value={audit.websiteExperienceScore} />
              <ScoreTile label="SEO opportunity" value={audit.seoOpportunityScore} />
              <ScoreTile label="Lead conversion" value={audit.leadConversionScore} />
              <ScoreTile label="Trust" value={audit.trustScore} />
              <ScoreTile label="Marketing readiness" value={audit.marketingReadinessScore} />
            </div>
          </section>

          <section className="gp-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--color-text)]">Qualification</h2>
              <span className={PRIORITY_BADGE[audit.qualificationPriority] ?? "gp-badge-neutral"}>
                {audit.qualificationPriority} priority · {audit.qualificationScore}/100
              </span>
            </div>
            <p className="mt-2 text-sm text-[var(--color-text)]">{audit.qualificationReason}</p>
            {audit.missingInformation.length > 0 && (
              <div className="mt-3">
                <p className="text-xs font-medium text-[var(--color-text-muted)]">Missing information</p>
                <ul className="mt-1 list-inside list-disc text-xs text-[var(--color-text-muted)]">
                  {audit.missingInformation.map((m, i) => (
                    <li key={i}>{m}</li>
                  ))}
                </ul>
              </div>
            )}
            <p className="mt-3 text-xs text-[var(--color-text-muted)]">
              This qualification score reflects how good a lead-fit this prospect is for your agency &mdash; it is a
              separate measure from the website audit scores above.
            </p>
          </section>

          {findings.length > 0 && (
            <section>
              <h2 className="gp-section-label mb-2">Top findings</h2>
              <div className="flex flex-col gap-3">
                {findings.map((f, i) => (
                  <div key={i} className="gp-card p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[var(--color-text)]">{f.title}</p>
                      <span className="gp-badge-neutral">{f.confidence} confidence</span>
                    </div>
                    <p className="mt-1 text-sm text-[var(--color-text)]">{f.description}</p>
                    <p className="mt-2 text-xs text-[var(--color-text-muted)]">Evidence: {f.evidence}</p>
                    <p className="mt-1 text-xs text-[var(--color-text-muted)]">Business impact: {f.businessImpact}</p>
                    <p className="mt-1 text-xs font-medium text-[var(--color-text)]">Recommendation: {f.recommendation}</p>
                    {f.sourceUrl && (
                      <a href={f.sourceUrl} target="_blank" className="mt-1 inline-block text-xs text-[var(--color-primary)] hover:underline">
                        Source ↗
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {opportunities.length > 0 && (
            <section>
              <h2 className="gp-section-label mb-2">Growth opportunities</h2>
              <div className="flex flex-col gap-3">
                {opportunities.map((o, i) => (
                  <div key={i} className="gp-card p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[var(--color-text)]">{o.opportunity}</p>
                      <span className="gp-badge-primary">{o.relevantService}</span>
                    </div>
                    <p className="mt-1 text-sm text-[var(--color-text)]">{o.whyItMatters}</p>
                    <p className="mt-1 text-xs text-[var(--color-text-muted)]">Suggested solution: {o.suggestedSolution}</p>
                    <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                      Complexity: {o.complexity} · Expected outcome: {o.expectedOutcome}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {audit.recommendedServices.length > 0 && (
            <section>
              <h2 className="gp-section-label mb-2">Recommended agency services</h2>
              <div className="flex flex-wrap gap-2">
                {audit.recommendedServices.map((s) => (
                  <span key={s} className="gp-badge-primary">
                    {s}
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {audit && (
        <div className="no-print mt-8 flex flex-col gap-8">
          <OutreachSection
            key={prospect.outreach?.updatedAt.toISOString() ?? "none"}
            prospectId={prospect.id}
            outreach={
              prospect.outreach
                ? {
                    coldEmailSubject: prospect.outreach.coldEmailSubject,
                    coldEmailBody: prospect.outreach.coldEmailBody,
                    linkedinMessage: prospect.outreach.linkedinMessage,
                    videoScript: prospect.outreach.videoScript,
                    salesPitch: prospect.outreach.salesPitch,
                  }
                : null
            }
          />

          <CrmSection
            prospectId={prospect.id}
            alreadyAdded={prospect.leads.length > 0}
            suggestedEmail={suggestedEmail}
            suggestedName={prospect.businessName ?? ""}
          />
        </div>
      )}
    </div>
  );
}
