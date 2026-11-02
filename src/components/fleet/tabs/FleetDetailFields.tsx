'use client';

import type { ReactNode } from 'react';
import { RecordField } from '@/components/ui/record/RecordField';
import { FLEET_MISSING_TOKENS } from '@/lib/display';
import { EditArea, EditCell } from './FleetInlineEditors';
import { s } from './fleetListing.helpers';
import type { FleetSaveFn, FleetVehicle } from './fleetListingTypes';

interface EditFieldProps {
  label: string;
  field: string;
  v: FleetVehicle;
  onSave: FleetSaveFn;
  canEdit: (field: string) => boolean;
  /** false = no permission gate today (spec F1); kept as-is. */
  gated?: boolean;
  span?: 'full';
}

/** Read-only fc_fleet_listing cell: grey box, "#N/A" reads as missing, hidden when empty (as before). */
export function InfoField({ label, value, kind }: { label: string; value: unknown; kind?: 'date' }) {
  return <RecordField label={label} value={value} kind={kind} readOnlyBox hideWhenMissing missingTokens={FLEET_MISSING_TOKENS} />;
}

/** Label above a single-line inline editor. */
export function EditField({ label, field, v, onSave, canEdit, gated = true, span }: EditFieldProps) {
  return (
    <RecordField label={label} span={span}>
      <EditCell value={s(v[field])} rowId={v.id} field={field} onSave={onSave} disabled={gated ? !canEdit(field) : undefined} />
    </RecordField>
  );
}

/** Label above a multi-line inline editor. */
export function AreaField({ label, field, v, onSave, canEdit, gated = true, span }: EditFieldProps) {
  return (
    <RecordField label={label} span={span}>
      <EditArea value={s(v[field])} rowId={v.id} field={field} onSave={onSave} disabled={gated ? !canEdit(field) : undefined} />
    </RecordField>
  );
}

/** Sub-group heading inside a section ("Schedule", "Booking"). */
export function SubHeading({ children }: { children: ReactNode }) {
  return <h5 className="mb-2 text-2xs font-semibold uppercase tracking-label text-neutral-500">{children}</h5>;
}
