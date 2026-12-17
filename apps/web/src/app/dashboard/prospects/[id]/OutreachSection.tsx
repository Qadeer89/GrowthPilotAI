"use client";

import { useActionState, useState } from "react";
import { generateOutreachAction, saveOutreachAction, type ActionResult } from "../actions";

interface OutreachData {
  coldEmailSubject: string;
  coldEmailBody: string;
  linkedinMessage: string;
  videoScript: string;
  salesPitch: string;
}

const FIELDS: { key: keyof OutreachData; label: string; rows: number }[] = [
  { key: "coldEmailSubject", label: "Cold email subject", rows: 1 },
  { key: "coldEmailBody", label: "Cold email body", rows: 6 },
  { key: "linkedinMessage", label: "LinkedIn message", rows: 3 },
  { key: "videoScript", label: "Personalized video script", rows: 6 },
  { key: "salesPitch", label: "Internal sales pitch (for your team)", rows: 5 },
];

export function OutreachSection({ prospectId, outreach }: { prospectId: string; outreach: OutreachData | null }) {
  const [generateState, generateAction, generatePending] = useActionState<ActionResult, FormData>(
    generateOutreachAction,
    undefined,
  );
  const [saveState, saveFormAction, savePending] = useActionState<ActionResult, FormData>(
    saveOutreachAction,
    undefined,
  );
  const [draft, setDraft] = useState<OutreachData | null>(outreach);

  return (
    <section className="gp-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Outreach content</h2>
        <form action={generateAction}>
          <input type="hidden" name="prospectId" value={prospectId} />
          <button
            type="submit"
            disabled={generatePending}
            className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
          >
            {generatePending ? "Generating…" : outreach ? "Regenerate outreach" : "Generate outreach"}
          </button>
        </form>
      </div>
      {generateState?.error && <p className="mt-2 text-xs text-[var(--color-danger)]">{generateState.error}</p>}

      {!draft && (
        <p className="gp-empty-state mt-3">
          No outreach drafted yet. Click &quot;Generate outreach&quot; to draft a cold email, LinkedIn message, video
          script, and internal sales pitch based on this prospect&apos;s audit.
        </p>
      )}

      {draft && (
        <form action={saveFormAction} className="mt-4 flex flex-col gap-4">
          <input type="hidden" name="prospectId" value={prospectId} />
          {FIELDS.map(({ key, label, rows }) => (
            <div key={key}>
              <label className="text-xs font-medium text-[var(--color-text-muted)]">{label}</label>
              <textarea
                name={key}
                rows={rows}
                value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] bg-transparent p-2 text-sm text-[var(--color-text)]"
              />
            </div>
          ))}
          <div>
            <button
              type="submit"
              disabled={savePending}
              className="rounded-md border border-[var(--color-border-strong)] px-4 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-alt)] disabled:opacity-60"
            >
              {savePending ? "Saving…" : "Save edits"}
            </button>
            {saveState?.error && <span className="ml-3 text-xs text-[var(--color-danger)]">{saveState.error}</span>}
          </div>
        </form>
      )}
    </section>
  );
}
