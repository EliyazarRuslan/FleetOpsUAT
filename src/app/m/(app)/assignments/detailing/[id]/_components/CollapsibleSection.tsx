'use client';

import { useState, type ReactNode } from 'react';

interface CollapsibleSectionProps {
  title: string;
  children: ReactNode;
  /** Sections start open — pass false for low-priority ones. */
  defaultOpen?: boolean;
  /** Small suffix beside the title (e.g. photo count, required mark). */
  badge?: ReactNode;
}

/**
 * Mobile form section with the eyebrow header as a collapse/expand toggle.
 * Replaces the static SectionHeader + content pairs in the detailing form.
 */
export default function CollapsibleSection({
  title,
  children,
  defaultOpen = true,
  badge,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="mt-6 first:mt-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="interactive mb-3 flex w-full items-center gap-2 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40"
      >
        <span className="text-[10px] font-semibold uppercase tracking-widest text-[var(--color-primary-dark)]">
          {title}
        </span>
        {badge}
        <span className="h-px flex-1 bg-[var(--color-warm-border)]" aria-hidden />
        <svg
          aria-hidden
          className={`size-3.5 shrink-0 text-neutral-400 transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
        </svg>
      </button>
      {open && children}
    </section>
  );
}
