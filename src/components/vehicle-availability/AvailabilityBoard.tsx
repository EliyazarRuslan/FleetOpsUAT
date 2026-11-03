'use client';

import { useMemo, useState } from 'react';
import Modal from '@/components/ui/modal';
import CaseHeader from '@/components/ui/case/CaseHeader';
import { modalTitle } from '@/components/ui/dialogClose';
import { BoardCard, BoardColumn, BoardScroller } from '@/components/replacements/BoardLayout';
import AvailabilityRowDetail from './AvailabilityRowDetail';
import { VehicleStatusBadge } from './StatusPicker';
import { daysOutClass, displayDate } from './helpers';
import { STATUS_OPTIONS, statusDisplay, statusKey } from './statusVocabulary';
import type { AvailabilityRow, AvailabilitySave } from './types';

const NO_STATUS_KEY = '';

/** Legend order index for a status key; unknowns sort after known statuses. */
const STATUS_ORDER = new Map(STATUS_OPTIONS.map((s, i) => [statusKey(s), i] as const));

function orderIndex(key: string): number {
  return STATUS_ORDER.get(key) ?? Number.MAX_SAFE_INTEGER;
}

function RowMeta({ r }: { r: AvailabilityRow }) {
  const date = displayDate(r.dateOut);
  const hasDays = Boolean(r.daysOut?.trim());
  if (!hasDays && date === '—') return null;
  return (
    <span className="flex flex-wrap items-center gap-x-2">
      {hasDays && <span className={daysOutClass(r.daysOut)}>{r.daysOut}d out</span>}
      {date !== '—' && <span>· since {date}</span>}
    </span>
  );
}

interface AvailabilityBoardProps {
  rows: AvailabilityRow[];
  onSave?: AvailabilitySave;
  canEdit?: (field: string) => boolean;
}

/**
 * Board (kanban) presentation of an availability register, one column per
 * status (spelling variants and LT / Long Term merged), in the workbook legend
 * order. A card opens the vehicle's detail panel with the same editors as the
 * table's expanded row.
 */
export default function AvailabilityBoard({ rows, onSave, canEdit }: AvailabilityBoardProps) {
  const [openId, setOpenId] = useState<number | null>(null);
  const columns = useMemo(() => {
    const map = new Map<string, AvailabilityRow[]>();
    for (const r of rows) {
      const key = statusKey(r.status) || NO_STATUS_KEY;
      map.set(key, [...(map.get(key) ?? []), r]);
    }
    const keys = [...map.keys()].sort((a, b) => orderIndex(a) - orderIndex(b) || a.localeCompare(b));
    return keys.map((key) => {
      const list = map.get(key) ?? [];
      return { key, label: key ? statusDisplay(list[0]?.status) : 'No status', rows: list };
    });
  }, [rows]);
  const categoryOptions = useMemo(
    () => [...new Set(rows.flatMap((r) => (r.category?.trim() ? [r.category.trim()] : [])))].sort(),
    [rows],
  );
  const open = openId == null ? undefined : rows.find((r) => r.id === openId);

  return (
    <div className="p-3">
      <BoardScroller>
        {columns.map((col) => (
          <BoardColumn key={col.key || 'none'} label={col.label} count={col.rows.length}>
            {col.rows.map((r) => (
              <BoardCard
                key={r.id}
                plate={r.vehicleNo}
                makeModel={r.makeModel}
                colour={r.colour}
                tag={r.category}
                meta={<RowMeta r={r} />}
                onOpen={() => setOpenId(r.id)}
              />
            ))}
          </BoardColumn>
        ))}
      </BoardScroller>
      <Modal open={Boolean(open)} onClose={() => setOpenId(null)} variant="drawer" size="lg" padded={false} title={modalTitle('View vehicle', open?.vehicleNo)}>
        {open && (
          <>
            <div className="border-b border-neutral-100 px-6 py-4">
              <CaseHeader eyebrow="Availability register" plate={open.vehicleNo} model={open.makeModel} status={<VehicleStatusBadge status={open.status} size="md" />} />
            </div>
            <AvailabilityRowDetail row={open} onSave={onSave} categoryOptions={categoryOptions} canEdit={canEdit} />
          </>
        )}
      </Modal>
    </div>
  );
}
