/**
 * Vehicle Voucher Forms — field builders.
 *
 * Shared by the voucher registry and the pre-open template (moved verbatim
 * from registry.ts).
 *
 * Client-safe module: pure data, no DB/server imports.
 */

import type { VoucherField } from './types';

/* ── Field builders ────────────────────────────────────────────────────────
 * Every builder returns a fresh object so that checklists reused across the
 * open/close sections of a voucher never share references.
 */

export type FieldExtra = Omit<Partial<VoucherField>, 'key' | 'label' | 'kind'>;

export const text = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'text',
  ...extra,
});

export const textarea = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'textarea',
  ...extra,
});

export const dateField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'date',
  ...extra,
});

export const timeField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'time',
  ...extra,
});

export const num = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'number',
  ...extra,
});

export const sel = (
  key: string,
  label: string,
  options: readonly string[],
  extra: FieldExtra = {},
): VoucherField => ({ key, label, kind: 'select', options, ...extra });

export const selD = (
  key: string,
  label: string,
  options: readonly string[],
  detailLabel: string,
  extra: FieldExtra = {},
): VoucherField => ({ key, label, kind: 'selectDetail', options, detailLabel, ...extra });

export const fuelField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'fuel',
  ...extra,
});

export const evField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'ev',
  ...extra,
});

export const qtyField = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'qty',
  ...extra,
});

export const checkbox = (key: string, label: string, extra: FieldExtra = {}): VoucherField => ({
  key,
  label,
  kind: 'checkbox',
  ...extra,
});
