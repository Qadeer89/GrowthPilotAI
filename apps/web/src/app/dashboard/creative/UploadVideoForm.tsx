"use client";

import { useActionState } from "react";
import { uploadVideoAction, type ActionResult } from "./actions";

export function UploadVideoForm({ brandId }: { brandId: string }) {
  const [state, formAction, pending] = useActionState<ActionResult, FormData>(uploadVideoAction, undefined);

  return (
    <form action={formAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <input type="hidden" name="brandId" value={brandId} />
      <div className="flex-1">
        <label className="text-xs font-medium text-[var(--color-text-muted)]">Caption / topic</label>
        <input
          name="topic"
          required
          placeholder="e.g. Behind the scenes at the agency"
          className="mt-1 w-full rounded-md border border-[var(--color-border-strong)] px-3 py-2 text-sm text-[var(--color-text)] outline-none focus:border-[var(--color-primary)]"
        />
      </div>
      <div>
        <label className="text-xs font-medium text-[var(--color-text-muted)]">Video file</label>
        <input
          type="file"
          name="video"
          accept="video/*"
          required
          className="mt-1 block text-sm text-[var(--color-text)]"
        />
        <p className="mt-1 text-xs text-[var(--color-text-faint)]">Max 100MB.</p>
      </div>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
      >
        {pending ? "Uploading…" : "Upload video"}
      </button>
      {state?.error && <p className="text-sm text-[var(--color-danger)] sm:basis-full">{state.error}</p>}
    </form>
  );
}
