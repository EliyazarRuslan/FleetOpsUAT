// Customer copy step (plan 3.5, spec §6.9): recipients, validation, the
// server's refusals in plain words, and the "Sent to …" / "Shared …" lines. Pure.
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

const SEND_FAILED = 'Could not send the email. Try again or use WhatsApp.';

/** The send route's refusals, in the CCR's words; a 409 (nothing issued yet, …) in the server's own. */
export function sendErrorMessage(status: number, serverMessage?: string): string {
  switch (status) {
    case 409: return serverMessage || SEND_FAILED;
    case 429: return 'Too many sends — try again later.';
    case 503: return 'Email isn’t set up — use WhatsApp instead.';
    case 413: return 'The PDF is too large to email — use WhatsApp instead.';
    case 400: return 'Check the email addresses.';
    default: return SEND_FAILED;
  }
}

/** The send route's code for a draft whose stored PDF predates its latest signature. */
export const PDF_OUT_OF_DATE_CODE = 'PDF_OUT_OF_DATE';

export const COPY_OFFLINE_MESSAGE = 'Connect to send the customer copy.';
export const SHARE_DOWNLOADED_MESSAGE = 'PDF downloaded — attach it in WhatsApp.';

/** "Shared from this phone at 14:05" — handed to the share sheet; the phone cannot know it was sent. */
export function sharedLine(at: string | null): string {
  return at ? `Shared from this phone at ${fmtTime(at)}` : '';
}

/** "Sent to a@x.sg at 14:05" / "Sent to a@x.sg and 1 more at 14:05". */
export function sentLine(sentTo: readonly string[], sentAt: string | null | undefined): string {
  if (sentTo.length === 0) return '';
  const who = sentTo.length === 1 ? sentTo[0] : `${sentTo[0]} and ${sentTo.length - 1} more`;
  const time = sentAt ? fmtTime(sentAt) : '';
  return time ? `Sent to ${who} at ${time}` : `Sent to ${who}`;
}

/** A recorded email: who, and when (null for an old stamp without a time). */
export interface SentStamp {
  sentTo: string[];
  sentAt: string | null;
}

/**
 * Whether the recorded email still stands for the stages signed now. It is
 * current (`sent`) only when sent at or after the newest signature; a stage
 * signed since makes it an `earlier` copy — the CCR must not read it as the
 * final record having gone out. No recipients: neither.
 */
export function sentStampState(
  stamp: SentStamp | null,
  signatures: readonly { signedAt: string }[],
): { sent: SentStamp | null; earlier: SentStamp | null } {
  if (!stamp || stamp.sentTo.length === 0) return { sent: null, earlier: null };
  const newest = Math.max(...signatures.map((s) => new Date(s.signedAt).getTime()));
  const current = signatures.length === 0 || (stamp.sentAt !== null && new Date(stamp.sentAt).getTime() >= newest);
  return current ? { sent: stamp, earlier: null } : { sent: null, earlier: stamp };
}

/** "Earlier copy sent to a@x.sg, b@y.sg at 14:05." — above the Email form once a later stage is signed. */
export function earlierSentLine(stamp: SentStamp): string {
  const who = stamp.sentTo.join(', ');
  return stamp.sentAt ? `Earlier copy sent to ${who} at ${fmtTime(stamp.sentAt)}.` : `Earlier copy sent to ${who}.`;
}

export const SKIP_REASONS = ['Customer declined', 'No email', 'Will send later'] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];
