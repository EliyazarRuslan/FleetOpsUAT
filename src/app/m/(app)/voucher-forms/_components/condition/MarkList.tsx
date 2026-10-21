'use client';

import { cn } from '@/lib/utils';
import type { DiagramType } from '@/lib/vehicleCondition/types';
import { markSummary, PIN_TONE_CLASS, pinTone, VIEW_LABEL, type MarkView } from './markModel';

interface MarkListProps {
  diagramType: DiagramType;
  marks: readonly MarkView[];
  numbers: ReadonlyMap<string, number>;
  selectedId: string | null;
  needsPhotoIds: ReadonlySet<string>;
  readOnly: boolean;
  onSelect: (id: string) => void;
}

/**
 * Every mark, in number order, as a plain button — the keyboard and
 * screen-reader path to the same marks the pins show. Opening one switches
 * the diagram to its view.
 */
export default function MarkList({ diagramType, marks, numbers, selectedId, needsPhotoIds, readOnly, onSelect }: MarkListProps) {
  if (marks.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-[var(--color-warm-border)] px-4 py-3 text-mobile-support text-neutral-600">
        {readOnly ? 'No damage recorded.' : 'No damage marked yet. Tap the drawing where you see it.'}
      </p>
    );
  }
  return (
    <ol aria-label="Marks" className="divide-y divide-[var(--color-warm-border)] overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
      {marks.map((m) => {
        const n = numbers.get(m.id) ?? 0;
        const tone = pinTone(m);
        const summary = markSummary(diagramType, m, n);
        const needsPhoto = needsPhotoIds.has(m.id);
        const [num, zone, ...rest] = summary.split(' · ');
        return (
          <li key={m.id} id={`mark-${m.id}`}>
            <button
              type="button"
              disabled={readOnly}
              aria-current={m.id === selectedId ? 'true' : undefined}
              aria-label={`${summary}${needsPhoto ? ' · Needs a photo' : ''} · ${VIEW_LABEL[m.view]} view`}
              onClick={() => onSelect(m.id)}
              className={cn(
                'interactive flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left disabled:cursor-default',
                m.id === selectedId && 'bg-[var(--color-primary-50)]',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-full border-2 font-mono text-mobile-label font-bold tabular-nums',
                  PIN_TONE_CLASS[tone],
                )}
              >
                {num}
              </span>
              <span aria-hidden className="flex min-w-0 flex-1 flex-col">
                <span className={cn('truncate text-mobile-support font-semibold text-charcoal', tone === 'resolved' && 'line-through decoration-neutral-400')}>
                  {zone}
                </span>
                <span className="truncate text-mobile-label text-neutral-600">
                  {rest.join(' · ')} · {VIEW_LABEL[m.view]}
                </span>
              </span>
              {needsPhoto && (
                <span aria-hidden className="shrink-0 rounded-full bg-[var(--status-danger-bg)] px-2 py-0.5 text-mobile-label font-semibold text-[var(--status-danger-fg)]">
                  Needs photo
                </span>
              )}
              {!readOnly && (
                <svg aria-hidden className="size-4 shrink-0 text-neutral-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
