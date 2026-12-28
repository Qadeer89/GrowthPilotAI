"use client";

import { useActionState } from "react";
import { reviewMatchCandidateAction, type ActionResult } from "./actions";

type Business = { id: string; name: string; address: string | null; phone: string | null; website: string | null } | undefined;

export function ReviewQueueItem({
  candidate,
}: {
  candidate: {
    id: string;
    matchedSignals: unknown;
    conflictingSignals: unknown;
    businessA: Business;
    businessB: Business;
  };
}) {
  const [state, formAction, pending] = useActionState<ActionResult, FormData>(reviewMatchCandidateAction, undefined);

  return (
    <div className="gp-card p-3 text-sm">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="font-medium text-[var(--color-text)]">{candidate.businessA?.name}</p>
          <p className="text-xs text-[var(--color-text-muted)]">{candidate.businessA?.address ?? "no address"}</p>
          <p className="text-xs text-[var(--color-text-muted)]">{candidate.businessA?.phone ?? "no phone"}</p>
        </div>
        <div>
          <p className="font-medium text-[var(--color-text)]">{candidate.businessB?.name}</p>
          <p className="text-xs text-[var(--color-text-muted)]">{candidate.businessB?.address ?? "no address"}</p>
          <p className="text-xs text-[var(--color-text-muted)]">{candidate.businessB?.phone ?? "no phone"}</p>
        </div>
      </div>
      <p className="mt-2 text-xs text-[var(--color-text-muted)]">
        Matched: {JSON.stringify(candidate.matchedSignals)} &middot; Conflicting: {JSON.stringify(candidate.conflictingSignals)}
      </p>
      <form action={formAction} className="mt-2 flex gap-2">
        <input type="hidden" name="matchCandidateId" value={candidate.id} />
        <button
          name="decision"
          value="confirmed_merge"
          disabled={pending}
          className="rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60"
        >
          Same business
        </button>
        <button
          name="decision"
          value="rejected"
          disabled={pending}
          className="rounded-md border border-[var(--color-border-strong)] px-3 py-1.5 text-xs font-medium disabled:opacity-60"
        >
          Different businesses
        </button>
      </form>
      {state?.error && <p className="mt-2 text-xs text-[var(--color-danger)]">{state.error}</p>}
    </div>
  );
}
