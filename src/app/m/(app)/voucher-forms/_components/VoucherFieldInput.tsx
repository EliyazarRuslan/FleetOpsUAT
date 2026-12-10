'use client';

import type { ComponentType } from 'react';
import { detailVisible } from '@/lib/vehicleVouchers/stages';
import type { FieldKind, VoucherField, VoucherFieldValue } from '@/lib/vehicleVouchers/types';
import {
  CheckboxField,
  EvField,
  FieldLabel,
  FuelField,
  QtyField,
  SelectField,
  TextField,
  TextareaField,
  type KindRendererProps,
} from './voucherFieldKinds';

/** One renderer per paper-voucher answer-box kind. */
const KIND_RENDERERS: Record<FieldKind, ComponentType<KindRendererProps>> = {
  textarea: TextareaField,
  text: TextField,
  number: TextField,
  date: TextField,
  time: TextField,
  checkbox: CheckboxField,
  qty: QtyField,
  fuel: FuelField,
  ev: EvField,
  select: SelectField,
  selectDetail: SelectField,
};

interface VoucherFieldInputProps {
  field: VoucherField;
  value: VoucherFieldValue | undefined;
  /** Inline blank for selectDetail fields. */
  detail: string;
  onChange: (value: VoucherFieldValue) => void;
  onDetailChange: (value: string) => void;
  disabled?: boolean;
  /** What an earlier stage recorded, shown under the label. */
  hint?: { text: string; flagged: boolean };
  /** Signed voucher — render the captured answer as text, not a control. */
  readOnly?: boolean;
}

/** Text rendering of a captured value for the signed/read-only summary. */
function readOnlyText(field: VoucherField, value: VoucherFieldValue | undefined, detail: string): string {
  if (field.kind === 'checkbox') return value ? 'Yes' : 'No';
  const base = value === null || value === undefined || value === '' ? '—' : String(value);
  return detailVisible(field, value) && detail.trim() !== '' ? `${base} — ${detail}` : base;
}

/** The string a text-style control binds to for any captured value. */
function valueText(value: VoucherFieldValue | undefined): string {
  if (typeof value === 'string') return value;
  return value === null || value === undefined ? '' : String(value);
}

/**
 * One paper-voucher answer box, rendered as the fastest phone control for its
 * kind: printed option lists become tappable chips (the circling-with-a-pen
 * step disappears), the fuel scale becomes a filling gauge, counts become a
 * stepper. Free-entry boxes stay inputs at a 44px touch target.
 */
export default function VoucherFieldInput({
  field,
  value,
  detail,
  onChange,
  onDetailChange,
  disabled = false,
  readOnly = false,
  hint,
}: VoucherFieldInputProps) {
  if (readOnly || field.readOnly) {
    return (
      <div>
        <FieldLabel field={field} value={value} />
        <p className="text-sm text-[var(--color-charcoal)]">{readOnlyText(field, value, detail)}</p>
      </div>
    );
  }

  const Renderer = KIND_RENDERERS[field.kind];
  if (!Renderer) return null;

  return (
    <Renderer
      field={field}
      value={value}
      text={valueText(value)}
      detail={detail}
      hint={hint}
      onChange={onChange}
      onDetailChange={onDetailChange}
      disabled={disabled}
    />
  );
}
