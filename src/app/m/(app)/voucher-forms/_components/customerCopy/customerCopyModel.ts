// Customer copy step (plan 3.5, spec §6.9): recipients, validation, the
// server's refusals in plain words, and the "Sent to …" line. Pure.
import { z } from 'zod';
import { fmtTime } from '@/lib/format/date';

export const MAX_RECIPIENTS = 3;
export const NOTE_MAX = 500;

const email = z.email().max(254);

/** Per-field problem ('' when fine); a blank extra row is fine, a blank first row is not. */
export function emailErrors(list: readonly string[]): string[] {
  const seen = new Set<string>();
  return list.map((raw, i) => {
    const v = raw.trim().toLowerCase();
    if (!v) return i === 0 ? 'Enter the customer’s email.' : '';
    if (!email.safeParse(v).success) return 'That doesn’t look like an email address.';
    if (seen.has(v)) return 'Already in the list.';
    seen.add(v);
    return '';
  });
}

/** The addresses to send to: trimmed, non-blank, de-duplicated. */
export function recipients(list: readonly string[]): string[] {
  return [...new Set(list.map((e) => e.trim().toLowerCase()).filter(Boolean))].slice(0, MAX_RECIPIENTS);
}

export function canSend(list: readonly string[]): boolean {
  return recipients(list).length > 0 && emailErrors(list).every((e) => e === '');
}

/** The send route's refusals, in the CCR's words. */
export function sendErrorMessage(status: number, fallback?: string): string {
  switch (status) {
    case 409: return 'Finish and sign the voucher first.';
    case 429: return 'Too many sends — try again later.';
    case 503: return 'Email isn’t set up — use Share instead.';
    case 413: return 'The PDF is too large to email — use Share instead.';
    case 400: return 'Check the email addresses.';
    default: return fallback || 'Could not send the email. Try again or use Share.';
  }
}

/** "Sent to a@x.sg at 14:05" / "Sent to a@x.sg and 1 more at 14:05". */
export function sentLine(sentTo: readonly string[], sentAt: string | null | undefined): string {
  if (sentTo.length === 0) return '';
  const who = sentTo.length === 1 ? sentTo[0] : `${sentTo[0]} and ${sentTo.length - 1} more`;
  const time = sentAt ? fmtTime(sentAt) : '';
  return time ? `Sent to ${who} at ${time}` : `Sent to ${who}`;
}

export const SKIP_REASONS = ['Customer declined', 'No email', 'Will send later'] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];
