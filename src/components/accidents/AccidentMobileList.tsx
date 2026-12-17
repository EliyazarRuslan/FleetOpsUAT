'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { PlateCell } from '@/components/ui/table';
import AccidentGroupBand from './AccidentGroupBand';
import { ClaimCell } from './AccidentCells';
import type { AccidentGroup } from './accidentTableModel';
import type { AccidentRow } from './types';

interface AccidentMobileListProps {
  groups: AccidentGroup[];
  showBands: boolean;
  collapsed: ReadonlySet<string>;
  onToggleGroup: (key: string) => void;
  selectedId: string | null;
  onOpenRow: (id: string) => void;
  /** CCE code → person name. */
  personName: (value: string | null | undefined) => string;
}

function summaryLine(r: AccidentRow, personName: AccidentMobileListProps['personName']): string {
  return [r.mxAccidentNo ? `MX ${r.mxAccidentNo}` : null, r.workshop, r.cce ? personName(r.cce) : null].filter(Boolean).join(' · ') || '—';
}

function MobileCard({ row, selected, onOpen, personName }: { row: AccidentRow; selected: boolean; onOpen: () => void; personName: AccidentMobileListProps['personName'] }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={`Open details for ${row.vehicleNo}`}
      className={`interactive dashboard-touch block w-full px-4 py-3 text-left ${selected ? 'bg-[var(--status-warning-bg)]/40' : ''}`}
    >
      <span className="flex flex-wrap items-center gap-2">
        <PlateCell plate={row.vehicleNo} />
        {row.claimType?.trim() && <ClaimCell row={row} />}
        {row.isOverdue && <StatusBadge tone="danger" size="sm">Overdue</StatusBadge>}
      </span>
      <span className="mt-0.5 block truncate text-xs text-neutral-500">{summaryLine(row, personName)}</span>
    </button>
  );
}

/** Card list for narrow screens — same groups and paging as the table; a card opens the case drawer. */
export default function AccidentMobileList({ groups, showBands, collapsed, onToggleGroup, selectedId, onOpenRow, personName }: AccidentMobileListProps) {
  return (
    <div className="md:hidden">
      {groups.map((group) => {
        const open = !showBands || !collapsed.has(group.key);
        return (
          <div key={group.key}>
            {showBands && <AccidentGroupBand group={group} open={open} onToggle={() => onToggleGroup(group.key)} />}
            {open && (
              <div className="divide-y divide-neutral-100">
                {group.rows.map((r) => (
                  <MobileCard key={r.id} row={r} selected={selectedId === r.id} onOpen={() => onOpenRow(r.id)} personName={personName} />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
