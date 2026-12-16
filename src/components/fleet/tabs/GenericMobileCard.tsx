'use client';

import { useState } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import GenericCellDisplay from './GenericCellDisplay';
import GenericEditableCell from './GenericEditableCell';
import type { ColumnDef } from './genericFleetTypes';

interface GenericMobileCardProps {
  item: Record<string, unknown>;
  columns: ColumnDef[];
  onSave?: (id: string, key: string, val: string) => void;
  canEdit: (field: string) => boolean;
}

function DetailRow({ item, col, onSave, canEdit }: { item: Record<string, unknown>; col: ColumnDef; onSave?: GenericMobileCardProps['onSave']; canEdit: (field: string) => boolean }) {
  const val = item[col.key];
  const editable = col.editable && item.id && onSave;
  return (
    <div className="flex items-start gap-2 text-sm">
      <span className="w-28 shrink-0 pt-0.5 text-xs text-neutral-500">{col.label}</span>
      <div className="min-w-0 flex-1 text-neutral-700">
        {editable
          ? <GenericEditableCell value={val} column={col} rowId={String(item.id)} onSave={onSave} disabled={!canEdit(col.key)} />
          : <GenericCellDisplay column={col} value={val} />}
      </div>
    </div>
  );
}

/** Phone layout: the identifier + first status badge, tap to expand every field. */
export default function GenericMobileCard({ item, columns, onSave, canEdit }: GenericMobileCardProps) {
  const [expanded, setExpanded] = useState(false);
  const titleCol = columns[0];
  const titleValue = String(item[titleCol?.key] ?? '');
  const statusCol = columns.find((col, idx) => idx > 0 && col.badge?.(item[col.key]));
  const statusBadge = statusCol ? statusCol.badge?.(item[statusCol.key]) : null;

  return (
    <div className="px-4 py-3">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="interactive dashboard-touch flex w-full items-center gap-2 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
      >
        <svg className={`size-3.5 shrink-0 text-neutral-500 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`} viewBox="0 0 20 20" fill="currentColor" aria-hidden>
          <path fillRule="evenodd" d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z" clipRule="evenodd" />
        </svg>
        <span className="truncate whitespace-nowrap text-sm font-semibold tabular-nums text-ink">{titleValue}</span>
        {statusBadge && <StatusBadge tone={statusBadge.tone} size="sm" className="ml-auto">{statusBadge.text}</StatusBadge>}
      </button>

      {expanded && (
        <div className="mt-2 space-y-2 border-t border-neutral-100 pt-2">
          {columns.slice(1).map((col) => (
            <DetailRow key={col.key} item={item} col={col} onSave={onSave} canEdit={canEdit} />
          ))}
        </div>
      )}
    </div>
  );
}
