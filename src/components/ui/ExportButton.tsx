'use client';

import { useState, useEffect, useRef } from 'react';

export interface ExportButtonItem {
  type: string;
  label: string;
}

export interface ExportButtonProps {
  items: ExportButtonItem[];
  label?: string;
  /** Greys out the trigger — used when the role lacks the module's `export` action. */
  disabled?: boolean;
  /** Tooltip for the trigger, e.g. the reason it is disabled. */
  title?: string;
}

// ── Export dropdown ───────────────────────────────────────────
// Reusable export menu — renders a button that toggles a list of download
// links to `/api/export/{type}`. Closes on outside-click and Escape, restoring
// focus to the trigger. Extracted verbatim from the analytics page so any
// surface can offer report downloads with identical styling/behavior.
export default function ExportButton({ items, label = 'Export', disabled = false, title }: ExportButtonProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); } };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button ref={triggerRef} type="button" onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu" aria-expanded={open}
        disabled={disabled} title={title}
        className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm font-medium text-charcoal transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-white">
        <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" /></svg>
        {label}
        <svg className={`size-3 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
      </button>
      {open && (
        <ul role="menu" className="absolute right-0 top-full z-50 mt-1 w-56 rounded-xl border border-neutral-200 bg-white py-1 shadow-lg">
          {items.map((item) => (
            <li key={item.type} role="menuitem">
              <a href={`/api/export/${item.type}`} download onClick={() => setOpen(false)}
                className="flex items-center gap-2 px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-50 capitalize transition-colors">
                <svg className="size-4 text-neutral-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" /></svg>
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
