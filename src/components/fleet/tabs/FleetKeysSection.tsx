'use client';

import { FOCUS_RING } from '@/components/ui/controlStates';
import { FieldShell } from '@/components/ui/form/LockedAdornment';
import RecordSection from '@/components/ui/record/RecordSection';
import { RecordField, RecordFieldGrid } from '@/components/ui/record/RecordField';
import { toDateInput } from './fleetListing.helpers';
import type { FleetSaveFn, FleetVehicle } from './fleetListingTypes';

// flat-allow: input
const KEY_INPUT = `kit-text-field block w-full rounded border border-neutral-200 px-1.5 [--field-padding:0.375rem] py-0.5 text-xs text-neutral-700 focus:border-[var(--status-warning-border)] ${FOCUS_RING}`;
const DENIED = 'Not permitted for your role';

interface KeysProps {
  v: FleetVehicle;
  onSave: FleetSaveFn;
  canEdit: (field: string) => boolean;
}

/** Uncontrolled number/date input that saves on blur when the value changed. */
function BlurInput({ v, onSave, canEdit, field, label, type, initial }: KeysProps & { field: string; label: string; type: 'number' | 'date'; initial: string }) {
  const allowed = canEdit(field);
  return (
    <FieldShell locked={!allowed}>
      <input
        type={type}
        aria-label={label}
        min={type === 'number' ? 0 : undefined}
        max={type === 'number' ? 10 : undefined}
        defaultValue={initial}
        onBlur={(e) => {
          const val = type === 'number' ? e.target.value.trim() : e.target.value;
          if (val !== initial) onSave(String(v.id), field, val);
        }}
        disabled={!allowed}
        title={allowed ? undefined : DENIED}
        className={KEY_INPUT}
      />
    </FieldShell>
  );
}

/**
 * Keys section. Inputs stay uncontrolled (defaultValue + onBlur) with stable
 * identity, so a re-layout never drops typed text before blur. Payloads are
 * unchanged: numbers as text, dates as ISO, Missing as '1' / '0'.
 */
export default function FleetKeysSection({ v, onSave, canEdit }: KeysProps) {
  const keysTotal = v.keysTotal == null ? null : Number(v.keysTotal);
  const keysHanded = v.keysHanded == null ? null : Number(v.keysHanded);
  const onHand = Math.max(0, (keysTotal ?? 0) - (keysHanded ?? 0));
  const p = { v, onSave, canEdit };
  const canEditRemarks = canEdit('keyRemarks');

  const missingToggle = (
    <label className="flex items-center gap-1.5 text-xs font-medium text-neutral-600 has-disabled:cursor-not-allowed has-disabled:text-disabled-fg">
      <input
        type="checkbox"
        checked={Boolean(v.keysMissing)}
        onChange={(e) => onSave(String(v.id), 'keysMissing', e.target.checked ? '1' : '0')}
        disabled={!canEdit('keysMissing')}
        title={canEdit('keysMissing') ? undefined : DENIED}
        className="size-3.5 accent-red-600 disabled:cursor-not-allowed"
      />
      Missing
    </label>
  );

  return (
    <RecordSection flat title="Keys" headerAction={missingToggle}>
      <RecordFieldGrid cols={2}>
        <RecordField label="Total Keys">
          <BlurInput {...p} field="keysTotal" label="Total keys" type="number" initial={String(keysTotal ?? '')} />
        </RecordField>
        <RecordField label="Handed To Customer">
          <BlurInput {...p} field="keysHanded" label="Keys handed to customer" type="number" initial={String(keysHanded ?? '')} />
        </RecordField>
        <RecordField label="On Hand">
          {/* Computed (total − handed) — read-only plain value. */}
          <span className="flex min-h-8 w-full items-center py-1 tabular-nums text-sm font-semibold text-ink">{onHand}</span>
        </RecordField>
        <RecordField label="Date Pass Key" className="sm:col-start-1">
          <BlurInput {...p} field="datePassKey" label="Date pass key" type="date" initial={toDateInput(v.datePassKey)} />
        </RecordField>
        <RecordField label="Date Return Key">
          <BlurInput {...p} field="dateReturnKey" label="Date return key" type="date" initial={toDateInput(v.dateReturnKey)} />
        </RecordField>
        <RecordField label="Remarks" span="full">
          <FieldShell locked={!canEditRemarks} multiline>
            <textarea
              rows={2}
              aria-label="Key remarks"
              defaultValue={String(v.keyRemarks ?? '')}
              onBlur={(e) => {
                const val = e.target.value;
                if (val !== String(v.keyRemarks ?? '')) onSave(String(v.id), 'keyRemarks', val);
              }}
              disabled={!canEditRemarks}
              title={canEditRemarks ? undefined : DENIED}
              className={`${KEY_INPUT} resize-y py-1`}
            />
          </FieldShell>
        </RecordField>
      </RecordFieldGrid>
    </RecordSection>
  );
}
