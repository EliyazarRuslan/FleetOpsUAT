import type { FieldKind } from '@/lib/vehicleVouchers/types';

/** Kinds that need the full row even on a tablet: free text and the wide gauges / pickers. */
const WIDE_KINDS: ReadonlySet<FieldKind> = new Set<FieldKind>(['textarea', 'fuel', 'ev', 'selectDetail']);

/**
 * Grid span of a voucher field. Phones keep the paper's two columns (half
 * fields pair up, full ones span); a tablet (md, 4 columns) puts two full
 * fields or four half fields on a row, and only the wide kinds take the row.
 */
export function fieldSpanClass(field: { kind: FieldKind; half?: boolean }): string {
  if (field.half) return 'col-span-1';
  return WIDE_KINDS.has(field.kind) ? 'col-span-2 md:col-span-4' : 'col-span-2';
}
