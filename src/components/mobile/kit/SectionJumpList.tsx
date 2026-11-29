'use client';

import { SECTION_STATUS_TEXT, type SectionStatus } from './sectionState';
import { cn } from '@/lib/utils';
import { requestSectionOpen } from './sectionNav';
import { useSectionInView } from './useSectionInView';
import { TONE_TEXT, sectionMark } from './tone';

export interface JumpTarget {
  id: string;
  title: string;
  status: SectionStatus;
}

/**
 * Horizontal "jump to section" strip so experienced staff can move between
 * form sections freely instead of stepping through each one. A jump opens
 * the target section even when it is collapsed (the hash link still works
 * without script). The section on screen is tinted, so the reader can see
 * where they are in the form.
 */
export default function SectionJumpList({ sections }: { sections: readonly JumpTarget[] }) {
  const current = useSectionInView(sections.map((s) => s.id));
  if (sections.length < 2) return null;
  return (
    <nav aria-label="Form sections" className="-mx-4 overflow-x-auto px-4 scrollbar-none">
      <ul className="m-0 flex list-none gap-2 p-0">
        {sections.map((s) => (
          <li key={s.id} className="shrink-0">
            <a
              href={`#${s.id}`}
              onClick={() => requestSectionOpen(s.id)}
              aria-current={s.id === current ? 'location' : undefined}
              className={cn(
                'interactive flex min-h-11 items-center gap-1.5 rounded-mobile-control border px-3 text-mobile-caption text-charcoal',
                s.id === current
                  ? 'border-[var(--color-primary)] bg-[color-mix(in_srgb,var(--color-primary)_16%,var(--color-surface-raised))]'
                  : 'border-[var(--mobile-hairline)] bg-[var(--color-surface-raised)]',
              )}
            >
              <span className="font-semibold">{s.title}</span>
              <span
                className={cn(
                  'text-mobile-label font-medium',
                  s.id === current ? 'text-[var(--color-primary-accessible)]' : TONE_TEXT[sectionMark(s.status).tone],
                )}
              >
                · {SECTION_STATUS_TEXT[s.status]}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
