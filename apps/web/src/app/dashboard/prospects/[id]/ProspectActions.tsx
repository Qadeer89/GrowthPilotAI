"use client";

import { useActionState } from "react";
import { researchProspectAction, generateAuditAction, type ActionResult } from "../actions";

export function ProspectActions({ prospectId, hasAudit }: { prospectId: string; hasAudit: boolean }) {
  const [researchState, researchAction, researchPending] = useActionState<ActionResult, FormData>(
    researchProspectAction,
    undefined,
  );
  const [auditState, auditFormAction, auditPending] = useActionState<ActionResult, FormData>(
    generateAuditAction,
    undefined,
  );

  return (
    <div className="flex flex-wrap items-start gap-3">
      <form action={researchAction}>
        <input type="hidden" name="prospectId" value={prospectId} />
        <button
          type="submit"
          disabled={researchPending}
          className="rounded-md border border-[var(--color-border-strong)] px-4 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-alt)] disabled:opacity-60"
        >
          {researchPending ? "Scanning website…" : "Research website"}
        </button>
        {researchState?.error && <p className="mt-2 max-w-sm text-xs text-[var(--color-danger)]">{researchState.error}</p>}
      </form>

      <form action={auditFormAction}>
        <input type="hidden" name="prospectId" value={prospectId} />
        <input type="hidden" name="reuseExistingResearch" value="false" />
        <button
          type="submit"
          disabled={auditPending}
          className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
        >
          {auditPending ? "Generating audit…" : hasAudit ? "Generate again (rescan)" : "Generate audit"}
        </button>
      </form>

      {hasAudit && (
        <form action={auditFormAction}>
          <input type="hidden" name="prospectId" value={prospectId} />
          <input type="hidden" name="reuseExistingResearch" value="true" />
          <button
            type="submit"
            disabled={auditPending}
            className="rounded-md border border-[var(--color-border-strong)] px-4 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-alt)] disabled:opacity-60"
          >
            {auditPending ? "Generating…" : "Generate again (same research)"}
          </button>
        </form>
      )}

      {auditState?.error && <p className="mt-2 w-full max-w-md text-xs text-[var(--color-danger)]">{auditState.error}</p>}
    </div>
  );
}
