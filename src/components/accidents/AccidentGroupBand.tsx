'use client';

import { fmtNumber } from '@/lib/format/number';
import StatusBadge from '@/components/ui/StatusBadge';
import { sectionLabel } from './accidentLabels';
import type { AccidentGroup } from './accidentTableModel';

interface AccidentGroupBandProps {
  group: AccidentGroup;
  open: boolean;
  onToggle: () => void;
}

/** Light, collapsible group row: section name, case count, overdue count. */
export default function AccidentGroupBand({ group, open, onToggle }: AccidentGroupBandProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="interactive dashboard-touch group-band flex w-full items-center gap-3 px-4 py-2 text-left"
    >
      <span className="group-band-label">{sectionLabel(group.key)}</span>
      <span className="group-band-count">{fmtNumber(group.total)}</span>
      {group.overdue > 0 && (
        <StatusBadge tone="danger" size="sm">
          {group.overdue} overdue
        </StatusBadge>
      )}
      <svg
        className={`ml-auto size-3 text-neutral-500 transition-transform ${open ? 'rotate-90' : ''}`}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
      </svg>
    </button>
  );
}
