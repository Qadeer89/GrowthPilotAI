"use client";

import { useState, useTransition } from "react";
import { researchProspectAction, generateAuditAction, type ActionResult } from "../actions";

function toFormData(fields: Record<string, string>): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  return formData;
}

/**
 * The combined "scan + audit" flow is two real, sequential backend calls
 * (researchProspectWebsite, then generateAuditForProspect). Rather than
 * showing one opaque "Generating..." state for the whole ~20-30s, each
 * stage label below only appears once its own await has actually started
 * and only advances once the previous call has actually resolved -- no
 * timer-driven fake progress, just the two real network round trips the
 * spec asks to be shown honestly.
 */
export function ProspectActions({ prospectId, hasAudit }: { prospectId: string; hasAudit: boolean }) {
  const [isPending, startTransition] = useTransition();
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function runFullScanAndAudit() {
    setError(null);
    startTransition(async () => {
      setStage("Fetching and analyzing website…");
      const researchResult = await researchProspectAction(undefined, toFormData({ prospectId }));
      if (researchResult?.error) {
        setStage(null);
        setError(researchResult.error);
        return;
      }

      setStage("Generating AI findings and audit…");
      const auditResult = await generateAuditAction(
        undefined,
        toFormData({ prospectId, reuseExistingResearch: "true" }),
      );
      setStage(null);
      if (auditResult?.error) setError(auditResult.error);
    });
  }

  function runAuditOnly() {
    setError(null);
    startTransition(async () => {
      setStage("Generating AI findings and audit…");
      const auditResult = await generateAuditAction(
        undefined,
        toFormData({ prospectId, reuseExistingResearch: "true" }),
      );
      setStage(null);
      if (auditResult?.error) setError(auditResult.error);
    });
  }

  function runResearchOnly() {
    setError(null);
    startTransition(async () => {
      setStage("Fetching and analyzing website…");
      const researchResult = await researchProspectAction(undefined, toFormData({ prospectId }));
      setStage(null);
      if (researchResult?.error) setError(researchResult.error);
    });
  }

  return (
    <div className="flex flex-wrap items-start gap-3">
      <button
        type="button"
        onClick={runResearchOnly}
        disabled={isPending}
        className="rounded-md border border-[var(--color-border-strong)] px-4 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-alt)] disabled:opacity-60"
      >
        Research website
      </button>

      <button
        type="button"
        onClick={runFullScanAndAudit}
        disabled={isPending}
        className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
      >
        {hasAudit ? "Generate again (rescan)" : "Generate audit"}
      </button>

      {hasAudit && (
        <button
          type="button"
          onClick={runAuditOnly}
          disabled={isPending}
          className="rounded-md border border-[var(--color-border-strong)] px-4 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-alt)] disabled:opacity-60"
        >
          Generate again (same research)
        </button>
      )}

      {isPending && stage && (
        <span className="flex items-center gap-2 py-2 text-xs text-[var(--color-text-muted)]">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--color-primary)]" />
          {stage}
        </span>
      )}
      {error && <p className="mt-2 w-full max-w-md text-xs text-[var(--color-danger)]">{error}</p>}
    </div>
  );
}
