'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { PlateCell } from '@/components/ui/table';
import AccidentGroupBand from './AccidentGroupBand';
import AccidentRowDetail, { type AccidentRowDetailProps } from './AccidentRowDetail';
import { ClaimCell } from './AccidentCells';
import type { AccidentGroup } from './accidentTableModel';
import type { AccidentRow } from './types';

type DetailProps = Omit<AccidentRowDetailProps, 'row'>;

interface AccidentMobileListProps {
  groups: AccidentGroup[];
  showBands: boolean;
  collapsed: ReadonlySet<string>;
  onToggleGroup: (key: string) => void;
  expandedId: string | null;
  onToggleRow: (id: string) => void;
  detail: DetailProps;
}

function summaryLine(r: AccidentRow): string {
  return [r.mxAccidentNo ? `MX ${r.mxAccidentNo}` : null, r.workshop, r.cce].filter(Boolean).join(' · ') || '—';
}

function MobileCard({ row, expanded, onToggle, detail }: { row: AccidentRow; expanded: boolean; onToggle: () => void; detail: DetailProps }) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className={`interactive block w-full px-4 py-3 text-left ${expanded ? 'bg-amber-50/40' : ''}`}
      >
        <span className="flex flex-wrap items-center gap-2">
          <PlateCell plate={row.vehicleNo} />
          {row.claimType?.trim() && <ClaimCell row={row} />}
          {row.isOverdue && <StatusBadge tone="danger" size="sm">Overdue</StatusBadge>}
        </span>
        <span className="mt-0.5 block truncate text-xs text-neutral-500">{summaryLine(row)}</span>
      </button>
      {expanded && <AccidentRowDetail row={row} {...detail} />}
    </div>
  );
}

/** Card list for narrow screens — same groups, paging and detail as the table. */
export default function AccidentMobileList({ groups, showBands, collapsed, onToggleGroup, expandedId, onToggleRow, detail }: AccidentMobileListProps) {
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
                  <MobileCard key={r.id} row={r} expanded={expandedId === r.id} onToggle={() => onToggleRow(r.id)} detail={detail} />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
