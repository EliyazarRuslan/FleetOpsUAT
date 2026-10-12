'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import ChainChip from '@/components/replacements/ChainChip';
import CoverLoadChip from '@/components/replacements/CoverLoadChip';
import { useChainSummaries } from '@/hooks/useChainSummaries';
import { useCoverLoads } from '@/hooks/useCoverLoads';
import { replacementInfoRoots, type ChainSummary, type CoverLoad } from '@/lib/replacementChain';
import { displayDate } from './helpers';
import { CategorySelect, RemarksArea, StatusSelect, TextInput } from './InlineEditors';
import { MoveMenu, StandbyVehButton } from './MoveAndStandby';
import type { AvailabilityRow, AvailabilitySave } from './types';
import { useMemo, type ReactNode } from 'react';

interface DetailField {
  label: string;
  value: string | null;
  /** Optional editor node — always rendered (even when value is empty). */
  editor?: ReactNode;
}

/** InfoCell pattern — hides empty fields entirely so sparse Excel data self-compacts. */
function InfoCell({ label, value, editor }: DetailField) {
  const v = value?.trim() ?? '';
  if (!v && !editor) return null;
  return (
    <div>
      <span className="label-th text-neutral-400">{label}</span>
      {editor ? (
        <div className="mt-0.5">{editor}</div>
      ) : (
        <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-neutral-700">{v}</p>
      )}
    </div>
  );
}

/** Card shell; returns null when every field is empty. */
function DetailCard({ title, fields }: { title: string; fields: DetailField[] }) {
  const visible = fields.filter((f) => f.value?.trim() || f.editor);
  if (visible.length === 0) return null;
  return (
    <div className="overflow-hidden rounded-lg border border-neutral-200">
      <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-2">
        <h4 className="text-xs font-semibold text-charcoal">{title}</h4>
      </div>
      <div className="grid grid-cols-2 gap-3 px-4 py-3">
        {visible.map((f) => (
          <InfoCell key={f.label} label={f.label} value={f.value} editor={f.editor} />
        ))}
      </div>
    </div>
  );
}

interface AvailabilityRowDetailProps {
  row: AvailabilityRow;
  /** When provided, status/category/remarks become inline-editable (staged). */
  onSave?: AvailabilitySave;
  /** Category choices for reassignment (section names of the active tab). */
  categoryOptions?: string[];
  /** Field-level edit grant check; when a field returns false its editor is greyed + disabled. */
  canEdit?: (field: string) => boolean;
}

// Stable default so the memoized children below don't see a new [] each render.
const NO_OPTIONS: string[] = [];
const NO_ROOTS: string[] = [];

const ALWAYS_EDITABLE = (): boolean => true;

/** Formatted date, or null when `displayDate` has nothing to show (so the cell hides). */
function dateOrNull(raw: string | null): string | null {
  return displayDate(raw) === '—' ? null : displayDate(raw);
}

interface EditorContext {
  row: AvailabilityRow;
  onSave?: AvailabilitySave;
  canEdit: (field: string) => boolean;
}

function vehicleFields({ row, onSave, canEdit }: EditorContext): DetailField[] {
  return [
    { label: 'OBU / IU', value: row.obuUnit },
    { label: 'ORD', value: dateOrNull(row.ordDate) },
    { label: 'Age (Years)', value: row.ageYears },
    {
      label: 'Mileage',
      value: row.mileage,
      editor: onSave ? (
        <TextInput row={row} field="mileage" value={row.mileage} onSave={onSave} ariaLabel="Edit mileage" disabled={!canEdit('mileage')} />
      ) : undefined,
    },
    { label: 'Ownership', value: row.ownership },
    { label: 'LE', value: row.le },
    { label: 'Cartrack', value: row.cartrack },
    { label: 'VEP Install', value: row.vepInstall },
    { label: 'In-Car Camera', value: row.inCarCamera },
  ];
}

function movementFields(row: AvailabilityRow): DetailField[] {
  return [
    { label: 'Date Out', value: dateOrNull(row.dateOut) },
    { label: 'Days Out', value: row.daysOut ? `${row.daysOut} days` : null },
    { label: 'Ready to Return', value: row.dateReadyToReturn },
    { label: 'Contract End', value: dateOrNull(row.contractEndDate) },
    { label: 'Location', value: row.location },
    { label: 'Parking', value: row.parking },
    { label: 'Car Park Location', value: row.carParkLocation },
  ];
}

function rentalFields(
  row: AvailabilityRow,
  chainRoots: string[],
  chains: Map<string, ChainSummary>,
  load: CoverLoad | undefined,
): DetailField[] {
  const hasChain = chainRoots.some((r) => chains.has(r)) || (load?.roots.length ?? 0) > 1;
  return [
    { label: 'Customer', value: row.customer },
    // Company / Sales: list columns on some tabs, hidden there below xl.
    { label: 'Company', value: row.company },
    { label: 'Sales', value: row.sales },
    { label: 'Reservation Date', value: row.reservationDate },
    { label: 'Test Drive', value: row.testDriveDatetime },
    { label: 'Roll Out Date', value: row.rollOutDate },
    { label: 'Rental Period (ST)', value: row.rentalPeriodSt },
    { label: 'Rental Period (LT)', value: row.rentalPeriodLt },
    {
      label: 'Replacement Info',
      value: row.replacementInfo,
      editor: hasChain && (
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-neutral-700">{row.replacementInfo}</span>
          {chainRoots.map((root) => (
            <ChainChip key={root} root={root} summary={chains.get(root)} />
          ))}
          <CoverLoadChip load={load} />
        </span>
      ),
    },
  ];
}

/** Top strip — plate, model, editors / status pill, days out. */
function DetailHeader({ row, onSave, categoryOptions, canEdit }: EditorContext & { categoryOptions: string[] }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-3 border-b border-neutral-100 pb-4">
      <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-charcoal">{row.vehicleNo}</span>
      <span className="text-xs text-neutral-500">
        {[row.makeModel, row.colour].filter(Boolean).join(' · ') || '—'}
      </span>
      <span className="ml-auto flex items-center gap-3">
        {onSave && <StandbyVehButton vehicleNo={row.vehicleNo} source={row.sourceTab} />}
        {onSave && (
          <MoveMenu context={{ kind: 'availability', id: row.id, vehicleNo: row.vehicleNo, sourceTab: row.sourceTab }} />
        )}
        {onSave && (
          <span className="flex items-center gap-1.5">
            <span className="label-th text-neutral-400">Category</span>
            <CategorySelect row={row} value={row.category} options={categoryOptions} onSave={onSave} disabled={!canEdit('category')} />
          </span>
        )}
        {onSave ? (
          <StatusSelect row={row} value={row.status} onSave={onSave} disabled={!canEdit('status')} />
        ) : (
          row.status && (
            <StatusBadge status={row.status} size="sm" />
          )
        )}
        {row.daysOut?.trim() && (
          <span className="whitespace-nowrap text-xs tabular-nums text-neutral-500">{row.daysOut} days out</span>
        )}
      </span>
    </div>
  );
}

/** Remarks — editable box when saving is wired, otherwise read-only (hidden when empty). */
function RemarksCard({ row, onSave, canEdit }: EditorContext) {
  if (onSave) {
    return (
      <div className="overflow-hidden rounded-lg border border-neutral-200">
        <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-2">
          <h4 className="text-xs font-semibold text-charcoal">Remarks</h4>
        </div>
        <div className="px-4 py-3">
          <RemarksArea row={row} value={row.remarks} onSave={onSave} disabled={!canEdit('remarks')} variant="box" />
        </div>
      </div>
    );
  }
  if (!row.remarks?.trim()) return null;
  return (
    <div className="overflow-hidden rounded-lg border border-neutral-200">
      <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-2">
        <h4 className="text-xs font-semibold text-charcoal">Remarks</h4>
      </div>
      <p className="whitespace-pre-wrap break-words px-4 py-3 text-xs text-neutral-700">{row.remarks}</p>
    </div>
  );
}

/** Expanded detail — renders plain divs (no table assumptions) so mobile can reuse it. */
export default function AvailabilityRowDetail({ row, onSave, categoryOptions = NO_OPTIONS, canEdit = ALWAYS_EDITABLE }: AvailabilityRowDetailProps) {
  // Only the expanded row asks, so this is a single lookup, not a per-row fan-out.
  // A cover may be out for several contract vehicles (`Replacement for A, B`).
  const chainRoots = useMemo(() => replacementInfoRoots(row.replacementInfo), [row.replacementInfo]);
  const chains = useChainSummaries(chainRoots);
  const coverPlates = useMemo(() => (row.vehicleNo ? [row.vehicleNo] : NO_ROOTS), [row.vehicleNo]);
  const load = useCoverLoads(coverPlates).get(row.vehicleNo?.trim().toUpperCase() ?? '');

  return (
    <div className="border-b-2 border-t border-neutral-200 bg-white px-6 py-5">
      <DetailHeader row={row} onSave={onSave} categoryOptions={categoryOptions} canEdit={canEdit} />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <DetailCard title="Vehicle" fields={vehicleFields({ row, onSave, canEdit })} />
          <DetailCard title="Movement" fields={movementFields(row)} />
        </div>
        <div className="space-y-4">
          <DetailCard title="Rental / Reservation" fields={rentalFields(row, chainRoots, chains, load)} />
          <RemarksCard row={row} onSave={onSave} canEdit={canEdit} />
        </div>
      </div>
    </div>
  );
}
