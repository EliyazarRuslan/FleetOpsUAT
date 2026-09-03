'use client';

import { cn } from '@/lib/utils';
import type { AssignmentTab } from '../useAssignmentsList';

const TABS: { value: AssignmentTab; label: string }[] = [
  { value: 'active', label: 'Active' },
  { value: 'completed', label: 'Completed' },
];

/** Active / Completed segmented control. */
export default function AssignmentTabs({
  tab,
  onChange,
}: {
  tab: AssignmentTab;
  onChange: (tab: AssignmentTab) => void;
}) {
  return (
    <div className="px-4 pt-3">
      <div
        role="tablist"
        aria-label="Assignment status"
        className="flex rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-1"
      >
        {TABS.map(({ value, label }) => {
          const active = tab === value;
          return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(value)}
              className={cn(
                'min-h-[44px] flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1',
                active
                  ? 'bg-[var(--color-primary-50)] text-[var(--color-primary-dark)] shadow-sm'
                  : 'text-neutral-500 hover:text-[var(--color-primary-dark)]',
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
