'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import {
  SECTION_STATUS_TEXT,
  isSectionOpen,
  type SectionChoice,
  type SectionStatus,
} from './sectionState';
import { SECTION_OPEN_EVENT, sectionIdFromHash, type SectionOpenDetail } from './sectionNav';
import { TONE_TEXT, TONE_TINT, sectionMark } from './tone';

interface FormSectionProps {
  /** Anchor id — lets `SectionJumpList` jump straight here. */
  id: string;
  title: string;
  status: SectionStatus;
  /** One-line summary shown while the section is closed (e.g. "SGL1234A · Hilux"). */
  summary?: string | null;
  /** Replaces the status word (e.g. "3 photos") — the status still drives opening. */
  statusText?: string | null;
  defaultOpen?: boolean;
  /** Always-reachable content under the closed header (e.g. tap-to-call) — outside the toggle button. */
  peek?: ReactNode;
  children: ReactNode;
}

/**
 * Opens the section when a jump link / Edit button asks for it (custom
 * event) or the URL hash points at it. Subscribes once per id + status.
 */
function useOpenRequests(id: string, status: SectionStatus, open: (choice: SectionChoice) => void) {
  useEffect(() => {
    const openMe = () => open({ open: true, status });
    const onRequest = (e: Event) => {
      if ((e as CustomEvent<SectionOpenDetail>).detail?.id === id) openMe();
    };
    const onHash = () => {
      if (sectionIdFromHash(window.location.hash) === id) openMe();
    };
    window.addEventListener(SECTION_OPEN_EVENT, onRequest);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener(SECTION_OPEN_EVENT, onRequest);
      window.removeEventListener('hashchange', onHash);
    };
  }, [id, status, open]);
}

/**
 * Collapsible form section: opens itself when it needs input or has an
 * error, shows a status mark, a one-line summary + status word (and any
 * `peek`) when closed, and keeps its fields
 * mounted (hidden) so collapsing never loses typed input. A jump link or
 * Edit button opens it through `requestSectionOpen`.
 */
export default function FormSection({
  id,
  title,
  status,
  summary,
  statusText,
  defaultOpen = false,
  peek,
  children,
}: FormSectionProps) {
  const [choice, setChoice] = useState<SectionChoice | null>(null);
  const open = isSectionOpen(status, choice, defaultOpen);
  const panelId = useId();
  useOpenRequests(id, status, setChoice);
  const mark = sectionMark(status);
  return (
    <section id={id} className="mobile-card scroll-mt-20">
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setChoice({ open: !open, status })}
          className="interactive flex min-h-14 w-full items-center gap-3 rounded-mobile-card px-3.5 py-2 text-left"
        >
          <span
            aria-hidden
            className={cn(
              'flex size-7 shrink-0 items-center justify-center rounded-full text-mobile-caption font-bold',
              TONE_TINT[mark.tone],
            )}
          >
            {mark.glyph}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-mobile-title font-semibold text-charcoal">{title}</span>
            {!open && summary && <span className="truncate text-mobile-caption text-neutral-500">{summary}</span>}
          </span>
          <span className={cn('shrink-0 text-mobile-label font-medium', TONE_TEXT[mark.tone])}>
            {statusText || SECTION_STATUS_TEXT[status]}
          </span>
          <svg
            aria-hidden
            className={cn(
              'size-4 shrink-0 text-neutral-400 transition-transform motion-reduce:transition-none',
              open && 'rotate-90',
            )}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </h3>
      {!open && peek && <div className="px-3.5 pb-3">{peek}</div>}
      <div id={panelId} hidden={!open} className="border-t border-[var(--mobile-hairline)] px-4 pt-4 pb-4">
        {children}
      </div>
    </section>
  );
}
