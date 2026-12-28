"use client";

import { useActionState } from "react";
import { startMarketScanAction, type ActionResult } from "./actions";

// Only "barbershop" is wired up for the PoC (per the approved scope: prove
// the pipeline on one niche before expanding to dental/HVAC/staffing).
const NICHES = [{ key: "barbershop", label: "Barbershops" }];

export function NewScanForm() {
  const [state, formAction, pending] = useActionState<ActionResult, FormData>(startMarketScanAction, undefined);

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-3">
      <div>
        <label className="text-xs font-medium text-[var(--color-text-muted)]">Niche</label>
        <select name="nicheKey" className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] px-3 py-2 text-sm">
          {NICHES.map((n) => (
            <option key={n.key} value={n.key}>
              {n.label}
            </option>
          ))}
        </select>
      </div>
      <div className="sm:col-span-2">
        <label className="text-xs font-medium text-[var(--color-text-muted)]">Area</label>
        <input
          name="areaLabel"
          required
          placeholder="Dallas, TX"
          className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] px-3 py-2 text-sm"
        />
      </div>
      <div className="sm:col-span-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
        >
          {pending ? "Scanning… (may take a few seconds)" : "Run scan"}
        </button>
        {state?.error && <p className="mt-2 text-sm text-[var(--color-danger)]">{state.error}</p>}
      </div>
      <p className="sm:col-span-3 text-xs text-[var(--color-text-muted)]">
        Discovery uses OpenStreetMap community data (free, public), not a paid provider. Results reflect OSM&apos;s
        mapped coverage, not a verified total market count.
      </p>
    </form>
  );
}
