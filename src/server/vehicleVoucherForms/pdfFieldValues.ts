/**
 * How a voucher field's stored answer reads in print — shared by the house
 * renderer (pdf.ts) and the Executive stage body (pdfExecutiveStage.ts).
 * Pure: no pdf-lib drawing here.
 */
import {
  EV_LEVELS,
  FUEL_LEVELS,
  type VoucherField,
  type VoucherFieldValue,
} from '@/lib/vehicleVouchers/types';

export function valueText(value: VoucherFieldValue | undefined): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

export function optionsFor(field: VoucherField): readonly string[] {
  if (field.kind === 'fuel') return FUEL_LEVELS;
  if (field.kind === 'ev') return EV_LEVELS;
  if (field.kind === 'checkbox') return ['Yes', 'No'];
  return field.options ?? [];
}

export function isOptionField(field: VoucherField): boolean {
  return (
    field.kind === 'select' ||
    field.kind === 'selectDetail' ||
    field.kind === 'fuel' ||
    field.kind === 'ev' ||
    field.kind === 'checkbox'
  );
}

/** Checklist rows: the kinds whose problem choices are listed in `flagged`. */
export function isChecklistRow(field: VoucherField): boolean {
  return field.kind === 'select' || field.kind === 'selectDetail';
}
