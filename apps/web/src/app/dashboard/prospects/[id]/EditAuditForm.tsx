"use client";

import { useActionState, useState } from "react";
import { saveAuditAction, type ActionResult } from "../actions";

interface AuditEditableFields {
  businessDescription: string;
  overallScore: number;
  websiteExperienceScore: number;
  seoOpportunityScore: number;
  leadConversionScore: number;
  trustScore: number;
  marketingReadinessScore: number;
  recommendedServices: string[];
  qualificationScore: number;
  qualificationPriority: string;
  qualificationReason: string;
  missingInformation: string[];
}

const SCORE_FIELDS: { key: keyof AuditEditableFields; label: string }[] = [
  { key: "overallScore", label: "Overall score" },
  { key: "websiteExperienceScore", label: "Website experience" },
  { key: "seoOpportunityScore", label: "SEO opportunity" },
  { key: "leadConversionScore", label: "Lead conversion" },
  { key: "trustScore", label: "Trust" },
  { key: "marketingReadinessScore", label: "Marketing readiness" },
];

export function EditAuditForm({ prospectId, audit }: { prospectId: string; audit: AuditEditableFields }) {
  const [isEditing, setIsEditing] = useState(false);
  const [state, formAction, pending] = useActionState<ActionResult, FormData>(saveAuditAction, undefined);

  if (!isEditing) {
    return (
      <button
        type="button"
        onClick={() => setIsEditing(true)}
        className="rounded-md border border-[var(--color-border-strong)] px-4 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-alt)]"
      >
        Edit audit
      </button>
    );
  }

  return (
    <section className="gp-card p-5">
      <h2 className="text-sm font-semibold text-[var(--color-text)]">Edit audit</h2>
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
        Correct the AI&apos;s scores or text by hand. Findings and opportunities are left as the evidence trail and
        aren&apos;t editable here &mdash; regenerate the audit instead if those need to change.
      </p>
      <form action={formAction} className="mt-4 flex flex-col gap-4">
        <input type="hidden" name="prospectId" value={prospectId} />

        <div>
          <label className="text-xs font-medium text-[var(--color-text-muted)]">Business description</label>
          <textarea
            name="businessDescription"
            rows={3}
            defaultValue={audit.businessDescription}
            className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] bg-transparent p-2 text-sm text-[var(--color-text)]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {SCORE_FIELDS.map(({ key, label }) => (
            <div key={key}>
              <label className="text-xs font-medium text-[var(--color-text-muted)]">{label}</label>
              <input
                type="number"
                name={key}
                min={0}
                max={100}
                defaultValue={audit[key] as number}
                className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] bg-transparent p-2 text-sm text-[var(--color-text)]"
              />
            </div>
          ))}
        </div>

        <div>
          <label className="text-xs font-medium text-[var(--color-text-muted)]">
            Recommended services (one per line)
          </label>
          <textarea
            name="recommendedServices"
            rows={3}
            defaultValue={audit.recommendedServices.join("\n")}
            className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] bg-transparent p-2 text-sm text-[var(--color-text)]"
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-[var(--color-text-muted)]">Qualification score</label>
            <input
              type="number"
              name="qualificationScore"
              min={0}
              max={100}
              defaultValue={audit.qualificationScore}
              className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] bg-transparent p-2 text-sm text-[var(--color-text)]"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-[var(--color-text-muted)]">Qualification priority</label>
            <select
              name="qualificationPriority"
              defaultValue={audit.qualificationPriority}
              className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] bg-transparent p-2 text-sm text-[var(--color-text)]"
            >
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-[var(--color-text-muted)]">Qualification reason</label>
          <textarea
            name="qualificationReason"
            rows={2}
            defaultValue={audit.qualificationReason}
            className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] bg-transparent p-2 text-sm text-[var(--color-text)]"
          />
        </div>

        <div>
          <label className="text-xs font-medium text-[var(--color-text-muted)]">Missing information (one per line)</label>
          <textarea
            name="missingInformation"
            rows={2}
            defaultValue={audit.missingInformation.join("\n")}
            className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] bg-transparent p-2 text-sm text-[var(--color-text)]"
          />
        </div>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
          >
            {pending ? "Saving…" : "Save audit"}
          </button>
          <button
            type="button"
            onClick={() => setIsEditing(false)}
            className="rounded-md border border-[var(--color-border-strong)] px-4 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-alt)]"
          >
            Cancel
          </button>
          {state?.error && <span className="text-xs text-[var(--color-danger)]">{state.error}</span>}
        </div>
      </form>
    </section>
  );
}
