/**
 * One gated accessor for voucher templates (pre-open QC, spec 2026-11-02 §3).
 *
 * - `lookupTemplate` resolves any known id — including `pre-open-check` —
 *   whatever the flag says, so records created while the feature was on keep
 *   rendering after it is switched off.
 * - Offering it to a CCR is the phone picker's gate (`PREOPEN_FAMILY` in
 *   families.ts, shown only while the feature is on and its schema is ready).
 *
 * Client-safe module: pure data, no DB/server imports, no env reads (callers
 * pass the flag so server and browser bundles each use their own flag reader).
 */
import { PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';
import { PREOPEN_TEMPLATE } from './preopenTemplate';
import { findVoucherTemplate } from './registry';
import type { VoucherTemplate } from './types';

export const isPreopenTemplateId = (id: string): boolean => id === PREOPEN_VOUCHER_TYPE;

export function lookupTemplate(id: string): VoucherTemplate | null {
  if (isPreopenTemplateId(id)) return PREOPEN_TEMPLATE;
  return findVoucherTemplate(id);
}
