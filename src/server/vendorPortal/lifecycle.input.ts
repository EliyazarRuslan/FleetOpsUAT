// Input validation for the vendor quotation lifecycle (Task 2.9). Everything
// here is pure: it runs before any database call, so a bad request writes nothing.
import { z } from 'zod';
import { LINE_TYPES, MAX_LINES, priceLines, vendorLinesSchema, type QuoteTotals } from '@/lib/vendorPortal/totals';

export class VendorQuoteError extends Error {
  constructor(message: string, public readonly status: 400 | 404 | 409 | 503) {
    super(message);
    this.name = 'VendorQuoteError';
  }
}

/** The verified vendor principal; `username` goes to the audit log's userEmail. */
export interface VendorActor { vendorId: string; vendorUserId: string; username: string; displayName: string }

const MAX_DRAFT_BYTES = 64 * 1024;
const MAX_NOTE_CHARS = 1000;
export const MSG = {
  lines: 'Check the quote lines',
  notFound: 'Quote not found',
  cantChange: "This quote can't be changed now",
  changed: 'Quotation changed — reload',
  decided: 'This quote was just decided — reload',
  approval: 'Could not update the approval — try again',
  keyReused: 'This request was already used for a different action',
  suppWaiting: 'A supplementary quote is already waiting',
  jobClosed: 'This job is already closed',
  busy: 'Busy — please try again',
} as const;

/** Workshop job statuses on which no vendor quote may be submitted or amended. */
export const CLOSED_JOB_STATUSES: ReadonlySet<string> = new Set(['COMPLETED', 'CANCELLED']);

const keySchema = z.uuid();
const revisionSchema = z.number().int().min(0);
const noteSchema = z.string().max(MAX_NOTE_CHARS).optional();
/** Drafts may be incomplete: every field optional, but bounded. */
const draftLinesSchema = z.array(z.object({
  itemType: z.enum(LINE_TYPES).optional(),
  description: z.string().max(500).optional(),
  quantity: z.number().finite().min(0).max(99_999).nullable().optional(),
  unitPrice: z.number().finite().min(0).max(9_999_999.99).nullable().optional(),
})).max(MAX_LINES);

export const bad = (message: string) => new VendorQuoteError(message, 400);

export function parseLines(lines: unknown): QuoteTotals {
  const parsed = vendorLinesSchema.safeParse(lines);
  if (parsed.success) return priceLines(parsed.data);
  const detail = parsed.error.issues.slice(0, 3).map((i) => {
    const [line, field] = i.path;
    return typeof line === 'number' ? `line ${line + 1}${field ? ` ${String(field)}` : ''}: ${i.message}` : i.message;
  });
  throw bad(`${MSG.lines}: ${detail.join('; ')}`);
}
export function parseKey(key: unknown): string {
  if (!keySchema.safeParse(key).success) throw bad('Missing or invalid idempotency key');
  return String(key).toLowerCase();
}
export function parseRevision(rev: unknown): number {
  if (!revisionSchema.safeParse(rev).success) throw bad('Missing or invalid revision');
  return rev as number;
}
export function parseNote(note: unknown, label: string): string | null {
  if (!noteSchema.safeParse(note).success) throw bad(`${label} must be ${MAX_NOTE_CHARS} characters or fewer`);
  const s = typeof note === 'string' ? note.trim() : '';
  return s === '' ? null : s;
}
export function assertQuotationId(id: number): void {
  if (!Number.isInteger(id) || id <= 0) throw new VendorQuoteError(MSG.notFound, 404);
}

export function draftJson(lines: unknown): string {
  if (!Array.isArray(lines) || lines.length > MAX_LINES) throw bad(MSG.lines);
  let raw: string;
  try {
    raw = JSON.stringify(lines);
  } catch {
    throw bad(MSG.lines);
  }
  if (Buffer.byteLength(raw, 'utf8') > MAX_DRAFT_BYTES) throw bad('Draft is too large');
  const parsed = draftLinesSchema.safeParse(lines);
  if (!parsed.success) throw bad(MSG.lines);
  return JSON.stringify(parsed.data);
}
