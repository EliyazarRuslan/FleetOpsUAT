// Why the CCR did a Back-To-Back. Pure, client-safe.
import { z } from 'zod';
import { BACK_TO_BACK_LIMITS, BACK_TO_BACK_REASON_CODES, type BackToBackReasonCode } from './types';

export const BACK_TO_BACK_REASON_LABELS: Readonly<Record<BackToBackReasonCode, string>> = {
  NOT_ON_SITE: 'Replacement vehicle not on site',
  CUSTOMER_REQUEST: 'Customer request',
  OTHER: 'Other',
};

/** Picker options, in display order. */
export const BACK_TO_BACK_REASON_OPTIONS: readonly { value: BackToBackReasonCode; label: string }[] =
  BACK_TO_BACK_REASON_CODES.map((value) => ({ value, label: BACK_TO_BACK_REASON_LABELS[value] }));

/** Other needs free text; the listed reasons do not. */
export function reasonNeedsText(code: BackToBackReasonCode): boolean {
  return code === 'OTHER';
}

export const BACK_TO_BACK_REASON_TEXT_REQUIRED = 'Say why, for Other.';

/** Boundary schema for { reason, reasonText }: blank text becomes null; Other must carry text. */
export const backToBackReasonSchema = z
  .object({
    reason: z.enum(BACK_TO_BACK_REASON_CODES),
    reasonText: z.string().trim().max(BACK_TO_BACK_LIMITS.reasonText).nullish(),
  })
  .transform((v) => ({ reason: v.reason, reasonText: v.reasonText ? v.reasonText : null }))
  .refine((v) => !reasonNeedsText(v.reason) || v.reasonText !== null, {
    message: BACK_TO_BACK_REASON_TEXT_REQUIRED,
    path: ['reasonText'],
  });

export type BackToBackReasonInput = z.infer<typeof backToBackReasonSchema>;

/** One line for History / reports: the label, with Other's text after it. */
export function backToBackReasonLine(code: BackToBackReasonCode, text: string | null | undefined): string {
  const label = BACK_TO_BACK_REASON_LABELS[code];
  const extra = (text ?? '').trim();
  return reasonNeedsText(code) && extra ? `${label}: ${extra}` : label;
}
