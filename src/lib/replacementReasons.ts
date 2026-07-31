import { z } from 'zod';

/**
 * Why a replacement hop happened.
 *
 * Storage: fc_replacement_events.reason (NVARCHAR(200)) holds the CODE on its
 * own, or `OTHER: <free text>` when the CCE picked Other. No schema change was
 * needed — the column already existed and already held bare code strings from
 * the previous swap-only control.
 *
 * Rows predating this vocabulary (backfilled from fc_audit_log) hold NULL, and
 * the retired 'SWAP' code still exists in history. Both round-trip through
 * parseReplacementReason() as an unknown code and render as-is rather than
 * being rewritten.
 */

export const REPLACEMENT_REASON_CODES = [
  'BREAKDOWN',
  'ACCIDENT',
  'SERVICING',
  'CUSTOMER_REJECTED',
  'OTHER',
] as const;

export type ReplacementReasonCode = (typeof REPLACEMENT_REASON_CODES)[number];

export const REPLACEMENT_REASON_LABELS: Record<ReplacementReasonCode, string> = {
  BREAKDOWN: 'Breakdown',
  ACCIDENT: 'Accident',
  SERVICING: 'Servicing',
  CUSTOMER_REJECTED: 'Customer rejected',
  OTHER: 'Other',
};

/** Free text is only carried for OTHER; keep it well inside the 200-char column. */
export const REASON_NOTE_MAX = 140;

export const replacementReasonCodeSchema = z.enum(REPLACEMENT_REASON_CODES);

export const replacementReasonNoteSchema = z.string().trim().max(REASON_NOTE_MAX);

/**
 * Boundary schema shared by every assign endpoint. Both fields are optional so
 * a caller may omit the reason entirely (legacy clients, scripted assigns), but
 * picking OTHER without saying why is rejected.
 */
export const assignReasonSchema = z
  .object({
    reasonCode: replacementReasonCodeSchema.optional(),
    reasonNote: replacementReasonNoteSchema.optional(),
  })
  .refine((v) => v.reasonCode !== 'OTHER' || Boolean(v.reasonNote), {
    message: 'Describe the reason when choosing Other',
    path: ['reasonNote'],
  });

export interface ParsedReplacementReason {
  /** Null when the stored value is empty or not a known code. */
  code: ReplacementReasonCode | null;
  /** The free text after `OTHER: `, or the raw value when the code is unknown. */
  note: string | null;
  /** Ready to render — '—' when nothing was ever recorded. */
  label: string;
}

const EMPTY_REASON: ParsedReplacementReason = { code: null, note: null, label: '—' };

const isReasonCode = (v: string): v is ReplacementReasonCode =>
  (REPLACEMENT_REASON_CODES as readonly string[]).includes(v);

/** Build the stored column value. Returns null when there is nothing to record. */
export function encodeReplacementReason(
  code: ReplacementReasonCode | null | undefined,
  note?: string | null,
): string | null {
  if (!code) return null;
  const trimmed = note?.trim().slice(0, REASON_NOTE_MAX);
  if (code === 'OTHER' && trimmed) return `OTHER: ${trimmed}`;
  return code;
}

/** Read a stored column value back. Never throws; unknown text renders as itself. */
export function parseReplacementReason(raw: string | null | undefined): ParsedReplacementReason {
  const value = raw?.trim();
  if (!value) return EMPTY_REASON;

  const separator = value.indexOf(':');
  const head = (separator === -1 ? value : value.slice(0, separator)).trim().toUpperCase();
  const tail = separator === -1 ? '' : value.slice(separator + 1).trim();

  if (isReasonCode(head)) {
    const label = REPLACEMENT_REASON_LABELS[head];
    return { code: head, note: tail || null, label: tail ? `${label} — ${tail}` : label };
  }
  return { code: null, note: value, label: value };
}
