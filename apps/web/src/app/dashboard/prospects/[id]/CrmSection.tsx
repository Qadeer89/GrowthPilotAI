"use client";

import { useActionState } from "react";
import { addProspectToCrmAction, type ActionResult } from "../actions";

export function CrmSection({
  prospectId,
  alreadyAdded,
  suggestedEmail,
  suggestedName,
}: {
  prospectId: string;
  alreadyAdded: boolean;
  suggestedEmail: string;
  suggestedName: string;
}) {
  const [state, formAction, pending] = useActionState<ActionResult, FormData>(addProspectToCrmAction, undefined);

  if (alreadyAdded) {
    return (
      <section className="gp-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--color-text)]">CRM</h2>
          <span className="gp-badge-success">Added to CRM</span>
        </div>
        <p className="mt-2 text-xs text-[var(--color-text-muted)]">
          This prospect is now tracked as a lead in Leads &amp; CRM.
        </p>
      </section>
    );
  }

  return (
    <section className="gp-card p-5">
      <h2 className="text-sm font-semibold text-[var(--color-text)]">Add to CRM</h2>
      <p className="mt-1 text-xs text-[var(--color-text-muted)]">
        Confirm a contact email to turn this prospect into a lead in Leads &amp; CRM.
      </p>
      <form action={formAction} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input type="hidden" name="prospectId" value={prospectId} />
        <div>
          <label className="text-xs font-medium text-[var(--color-text-muted)]">Contact email</label>
          <input
            type="email"
            name="email"
            required
            defaultValue={suggestedEmail}
            placeholder="contact@example.com"
            className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] bg-transparent p-2 text-sm text-[var(--color-text)]"
          />
        </div>
        <div>
          <label className="text-xs font-medium text-[var(--color-text-muted)]">Contact name (optional)</label>
          <input
            type="text"
            name="name"
            defaultValue={suggestedName}
            className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] bg-transparent p-2 text-sm text-[var(--color-text)]"
          />
        </div>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
          >
            {pending ? "Adding…" : "Add to CRM"}
          </button>
          {state?.error && <span className="ml-3 text-xs text-[var(--color-danger)]">{state.error}</span>}
        </div>
      </form>
    </section>
  );
}
