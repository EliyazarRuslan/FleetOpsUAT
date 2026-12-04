'use client';

import { useState } from 'react';
import CreateCategoryDialog from './CreateCategoryDialog';

/** "Create category" button — opens the in-app dialog for the given scope. */
export default function CreateCategoryButton({ scope }: { scope: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Add a new category"
        // flat-allow: button — toolbar action
        className="interactive inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-neutral-200 bg-surface-raised px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
      >
        <svg className="size-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
        </svg>
        Create category
      </button>
      <CreateCategoryDialog open={open} onClose={() => setOpen(false)} scope={scope} />
    </>
  );
}
