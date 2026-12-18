"use client";

import { useActionState, useState } from "react";
import { updateProspectWebsiteAction, type ActionResult } from "../actions";

export function EditProspectWebsiteForm({
  prospectId,
  businessWebsite,
  businessName,
}: {
  prospectId: string;
  businessWebsite: string;
  businessName: string;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [state, formAction] = useActionState<ActionResult, FormData>(updateProspectWebsiteAction, undefined);

  if (!isEditing) {
    return (
      <button
        type="button"
        onClick={() => setIsEditing(true)}
        className="text-xs font-medium text-[var(--color-primary)] hover:underline"
      >
        Edit website / name
      </button>
    );
  }

  return (
    <form action={formAction} className="gp-card mt-3 flex flex-col gap-3 p-4">
      <input type="hidden" name="prospectId" value={prospectId} />
      <div>
        <label className="text-xs font-medium text-[var(--color-text-muted)]">Business website</label>
        <input
          name="businessWebsite"
          defaultValue={businessWebsite}
          required
          className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="text-xs font-medium text-[var(--color-text-muted)]">Business name</label>
        <input
          name="businessName"
          defaultValue={businessName}
          className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] px-3 py-2 text-sm"
        />
      </div>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)]"
        >
          Save
        </button>
        <button
          type="button"
          onClick={() => setIsEditing(false)}
          className="text-sm text-[var(--color-text-muted)] hover:underline"
        >
          Cancel
        </button>
      </div>
      {state?.error && <p className="text-xs text-[var(--color-danger)]">{state.error}</p>}
    </form>
  );
}
