/**
 * One gated accessor for voucher templates (pre-open QC, spec 2026-11-02 §3).
 *
 * - `lookupTemplate` resolves any known id — including `pre-open-check` —
 *   whatever the flag says, so records created while the feature was on keep
 *   rendering after it is switched off.
 * - `offeredTemplates` is what a CCR may start: today's list, plus the pre-open
 *   template only when the caller says the feature is on.
 *
 * Client-safe module: pure data, no DB/server imports, no env reads (callers
 * pass the flag so server and browser bundles each use their own flag reader).
 */
import { PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';
import { PREOPEN_TEMPLATE } from './preopenTemplate';
import { VOUCHER_TEMPLATES } from './registry';
import type { VoucherTemplate } from './types';

export const isPreopenTemplateId = (id: string): boolean => id === PREOPEN_VOUCHER_TYPE;

export function lookupTemplate(id: string): VoucherTemplate | null {
  if (isPreopenTemplateId(id)) return PREOPEN_TEMPLATE;
  return VOUCHER_TEMPLATES.find((t) => t.id === id) ?? null;
}

export const offeredTemplates = (preopenOn: boolean): readonly VoucherTemplate[] =>
  preopenOn ? [...VOUCHER_TEMPLATES, PREOPEN_TEMPLATE] : VOUCHER_TEMPLATES;
