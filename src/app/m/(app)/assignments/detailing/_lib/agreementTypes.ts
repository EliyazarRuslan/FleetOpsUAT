/**
 * The phone's view of a job's rental agreement (GET
 * /api/mobile/assignments/<id>/agreement-signing) and the checks the sign
 * screen runs before the customer can press Sign. Mirrors the server's
 * mobileView.ts / schemas.ts — keep the two in step.
 */
import type { AgreementSigningStatus } from './agreementOfflineSign';

/** Points, origin bottom left, on the upright page (as the page images show it). */
export interface AgreementBox { x: number; y: number; w: number; h: number }

export interface AgreementSigningView extends AgreementSigningStatus {
  originalSha256: string;
  pageCount: number;
  /** One-based page that carries the Hirer box. */
  signPage: number | null;
  box: AgreementBox | null;
  pageWidth: number | null;
  pageHeight: number | null;
  /** Versioned (`?v=<signingId>`) — safe to keep offline for this agreement only. */
  pageImageUrls: string[];
  prefill: { name: string | null; emails: string[] };
  /** This CCR holds an open handover visit and the agreement awaits a signature. */
  canSign: boolean;
}

/** Shown when a sign or can't-sign was kept on the phone to send later. */
export const QUEUED_MESSAGE = 'Saved on this phone — will upload when online';

export const NAME_MAX = 100;
export const ID_NOTE_MAX = 40;
/** The PDF font only prints Latin-1 — same rule and words as the server. */
export const LATIN1_MESSAGE = "Use English letters for the name (other scripts can't be printed on the PDF yet).";
const PRINTABLE = /^[\x20-\x7E\xA0-\xFF]*$/;

/** '' when fine, else the line to show. */
export function nameError(raw: string): string {
  const v = raw.trim();
  if (!v) return 'Enter the name of the person signing.';
  if (!PRINTABLE.test(v)) return LATIN1_MESSAGE;
  if (v.length > NAME_MAX) return `Keep the name under ${NAME_MAX} characters.`;
  return '';
}

/** Designation is optional; same printable rule as the name. */
export function designationError(raw: string): string {
  const v = raw.trim();
  if (!PRINTABLE.test(v)) return LATIN1_MESSAGE.replace('the name', 'the designation');
  if (v.length > NAME_MAX) return `Keep the designation under ${NAME_MAX} characters.`;
  return '';
}

/** Last three digits and the letter of an NRIC / FIN, e.g. `123A`. */
export const NRIC_LAST4 = /^[0-9]{3}[A-Z]$/;

export function nricError(raw: string): string {
  const v = raw.trim().toUpperCase();
  if (!v) return 'Enter the last 3 digits and letter of the NRIC.';
  return NRIC_LAST4.test(v) ? '' : 'Use 3 digits and the letter, e.g. 123A.';
}

export function idNoteError(raw: string): string {
  const v = raw.trim();
  if (!v) return 'Enter the passport number or a note.';
  return v.length > ID_NOTE_MAX ? `Keep it under ${ID_NOTE_MAX} characters.` : '';
}

/** Where the box sits on its page, in percent (top-left origin) — for CSS variables. */
export function boxPercent(box: AgreementBox, pageWidth: number, pageHeight: number) {
  const pct = (n: number, of: number) => `${Math.round((n / of) * 10000) / 100}%`;
  return {
    left: pct(box.x, pageWidth),
    top: pct(pageHeight - box.y - box.h, pageHeight),
    width: pct(box.w, pageWidth),
    height: pct(box.h, pageHeight),
  };
}
