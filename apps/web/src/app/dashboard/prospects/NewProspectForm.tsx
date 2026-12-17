"use client";

import { useActionState } from "react";
import { createProspectAction, type ActionResult } from "./actions";

export function NewProspectForm() {
  const [state, formAction, pending] = useActionState<ActionResult, FormData>(createProspectAction, undefined);

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="text-xs font-medium text-[var(--color-text-muted)]">Business website</label>
        <input
          name="businessWebsite"
          required
          placeholder="https://example-roofing.com"
          className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="text-xs font-medium text-[var(--color-text-muted)]">Business name (optional)</label>
        <input name="businessName" className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] px-3 py-2 text-sm" />
      </div>
      <div>
        <label className="text-xs font-medium text-[var(--color-text-muted)]">Location (optional)</label>
        <input name="location" className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] px-3 py-2 text-sm" />
      </div>
      <div>
        <label className="text-xs font-medium text-[var(--color-text-muted)]">Industry (optional)</label>
        <input
          name="industry"
          placeholder="HVAC, Roofing, Dental…"
          className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="text-xs font-medium text-[var(--color-text-muted)]">Target service (optional)</label>
        <input
          name="targetService"
          placeholder="SEO, website redesign…"
          className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] px-3 py-2 text-sm"
        />
      </div>
      <div className="sm:col-span-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
        >
          {pending ? "Adding…" : "Add prospect"}
        </button>
        {state?.error && <p className="mt-2 text-sm text-[var(--color-danger)]">{state.error}</p>}
      </div>
    </form>
  );
}
