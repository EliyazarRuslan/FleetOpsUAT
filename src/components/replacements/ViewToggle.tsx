'use client';

import { cn } from '@/lib/utils';
import { TAB_ACTIVE, TAB_BASE, TAB_IDLE, TAB_TRACK } from '@/components/ui/tabs/tabStyles';

export type ModuleView = 'table' | 'board';

const VIEWS: { id: ModuleView; label: string; path: string }[] = [
  { id: 'table', label: 'Table', path: 'M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5' },
  { id: 'board', label: 'Board', path: 'M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v7h-4z' },
];

/**
 * Table | Board segmented control for the Replacements module, drawn with the
 * shared tab styles so it reads as a sibling of the section tabs. A toggle
 * (aria-pressed), not a tablist: both views show the same panel. Available
 * on mobile too, so a saved board preference can be switched back.
 */
export default function ViewToggle({
  view,
  onChange,
}: {
  view: ModuleView;
  onChange: (v: ModuleView) => void;
}) {
  return (
    <div className={cn('inline-flex items-center gap-1', TAB_TRACK)} role="group" aria-label="View">
      {VIEWS.map((v) => (
        <button
          key={v.id}
          type="button"
          aria-pressed={view === v.id}
          onClick={() => onChange(v.id)}
          className={cn(TAB_BASE, view === v.id ? TAB_ACTIVE : TAB_IDLE)}
        >
          <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d={v.path} />
          </svg>
          {v.label}
        </button>
      ))}
    </div>
  );
}
