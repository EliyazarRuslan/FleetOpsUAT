'use client';

import { isValidMonth, shiftMonth } from '@/lib/monthUtils';
import Button from './Button';

interface Props {
  month: string;
  onChange: (month: string) => void;
  id?: string;
}

/** ‹ [yyyy-mm] › — month navigation shared by the Roster, Payout and Management Dashboard toolbars. */
export default function MonthPicker({ month, onChange, id = 'roster-month' }: Props) {
  return (
    <div className="flex items-center gap-1">
      <Button variant="command" size="sm" onClick={() => onChange(shiftMonth(month, -1))} aria-label="Previous month">
        ‹
      </Button>
      <label htmlFor={id} className="sr-only">Month</label>
      <input
        id={id}
        type="month"
        value={month}
        onChange={(e) => { if (isValidMonth(e.target.value)) onChange(e.target.value); }}
        className="h-8 rounded-md border border-[var(--color-warm-border)] bg-white px-3 text-sm font-medium text-charcoal focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
      />
      <Button variant="command" size="sm" onClick={() => onChange(shiftMonth(month, 1))} aria-label="Next month">
        ›
      </Button>
    </div>
  );
}
