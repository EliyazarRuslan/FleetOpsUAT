'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import StatusBadge from '@/components/ui/StatusBadge';
import { toast } from '@/components/ui/Toast';
import { availabilityStatusTone } from '@/lib/availabilityStatus';
import { displayDate } from './helpers';
import { CategorySelect, RemarksArea, StatusSelect, TextInput } from './InlineEditors';
import type { AvailabilityRow, AvailabilitySave } from './types';
import type { ReactNode } from 'react';

/** Header action: move this register row into the Replacement Pool. */
function MoveToPoolButton({ row }: { row: AvailabilityRow }) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/vehicle-availability/move-to-pool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Move failed');
      return json.data as { vehicle: string };
    },
    onSuccess: (data) => {
      toast.success(`${data.vehicle} moved to Replacement Pool`);
      queryClient.invalidateQueries({ queryKey: ['vehicle-availability'] });
      queryClient.invalidateQueries({ queryKey: ['replacements'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <button
      type="button"
      onClick={() => {
        if (window.confirm(`Move ${row.vehicleNo} to the Replacement Pool? It will leave this register.`)) {
          mutation.mutate();
        }
      }}
      disabled={mutation.isPending}
      title="Create a Replacement Pool entry from this vehicle and remove it from this register"
      className="interactive rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-semibold text-charcoal hover:border-charcoal disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
    >
      {mutation.isPending ? 'Moving…' : 'Move to Replacement Pool'}
    </button>
  );
}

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
}

// Stable default so the memoized children below don't see a new [] each render.
const NO_OPTIONS: string[] = [];

/** Expanded detail — renders plain divs (no table assumptions) so mobile can reuse it. */
export default function AvailabilityRowDetail({ row, onSave, categoryOptions = NO_OPTIONS }: AvailabilityRowDetailProps) {
  return (
    <div className="border-b-2 border-t border-neutral-200 bg-white px-6 py-5">
      <div className="mb-5 flex flex-wrap items-center gap-3 border-b border-neutral-100 pb-4">
        <span className="text-sm font-bold text-charcoal">{row.vehicleNo}</span>
        <span className="text-xs text-neutral-500">
          {[row.makeModel, row.colour].filter(Boolean).join(' · ') || '—'}
        </span>
        <span className="ml-auto flex items-center gap-3">
          {onSave && <MoveToPoolButton row={row} />}
          {onSave && (
            <span className="flex items-center gap-1.5">
              <span className="label-th text-neutral-400">Category</span>
              <CategorySelect row={row} value={row.category} options={categoryOptions} onSave={onSave} />
            </span>
          )}
          {onSave ? (
            <StatusSelect row={row} value={row.status} onSave={onSave} />
          ) : (
            row.status && (
              <StatusBadge tone={availabilityStatusTone(row.status)} size="sm">
                {row.status}
              </StatusBadge>
            )
          )}
          {row.daysOut?.trim() && (
            <span className="font-mono text-xs tabular-nums text-neutral-500">{row.daysOut} days out</span>
          )}
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <DetailCard
            title="Vehicle"
            fields={[
              { label: 'OBU / IU', value: row.obuUnit },
              { label: 'ORD', value: displayDate(row.ordDate) === '—' ? null : displayDate(row.ordDate) },
              { label: 'Age (Years)', value: row.ageYears },
              {
                label: 'Mileage',
                value: row.mileage,
                editor: onSave ? (
                  <TextInput row={row} field="mileage" value={row.mileage} onSave={onSave} ariaLabel="Edit mileage" />
                ) : undefined,
              },
              { label: 'Ownership', value: row.ownership },
              { label: 'LE', value: row.le },
              { label: 'Cartrack', value: row.cartrack },
              { label: 'VEP Install', value: row.vepInstall },
              { label: 'In-Car Camera', value: row.inCarCamera },
            ]}
          />
          <DetailCard
            title="Movement"
            fields={[
              { label: 'Date Out', value: displayDate(row.dateOut) === '—' ? null : displayDate(row.dateOut) },
              { label: 'Days Out', value: row.daysOut },
              { label: 'Ready to Return', value: row.dateReadyToReturn },
              {
                label: 'Contract End',
                value: displayDate(row.contractEndDate) === '—' ? null : displayDate(row.contractEndDate),
              },
              { label: 'Location', value: row.location },
              { label: 'Car Park Location', value: row.carParkLocation },
            ]}
          />
        </div>
        <div className="space-y-4">
          <DetailCard
            title="Rental / Reservation"
            fields={[
              { label: 'Customer', value: row.customer },
              { label: 'Reservation Date', value: row.reservationDate },
              { label: 'Test Drive', value: row.testDriveDatetime },
              { label: 'Roll Out Date', value: row.rollOutDate },
              { label: 'Rental Period (ST)', value: row.rentalPeriodSt },
              { label: 'Rental Period (LT)', value: row.rentalPeriodLt },
              { label: 'Replacement Info', value: row.replacementInfo },
            ]}
          />
          {onSave ? (
            <div className="overflow-hidden rounded-lg border border-neutral-200">
              <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-2">
                <h4 className="text-xs font-semibold text-charcoal">Remarks</h4>
              </div>
              <div className="px-4 py-3">
                <RemarksArea row={row} value={row.remarks} onSave={onSave} />
              </div>
            </div>
          ) : (
            row.remarks?.trim() && (
              <div className="overflow-hidden rounded-lg border border-neutral-200">
                <div className="border-b border-neutral-200 bg-neutral-50 px-4 py-2">
                  <h4 className="text-xs font-semibold text-charcoal">Remarks</h4>
                </div>
                <p className="whitespace-pre-wrap break-words px-4 py-3 text-xs text-neutral-700">{row.remarks}</p>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
