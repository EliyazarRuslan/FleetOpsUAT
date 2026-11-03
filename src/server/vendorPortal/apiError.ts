// Shared error mapping for /api/vendor/* mutation routes (plan Task 2.12):
// VendorQuoteError (incl. QuoteLockBusy) → its status + message; anything else
// is logged and answered with a generic 500 (never echo internals).
import type { NextResponse } from 'next/server';
import { vendorJson } from './guard';
import { VendorQuoteError } from './lifecycle.input';

export function vendorErrorResponse(error: unknown, tag: string): NextResponse {
  if (error instanceof VendorQuoteError) {
    return vendorJson({ success: false, error: error.message }, { status: error.status });
  }
  console.error(`[vendor-portal] ${tag} failed:`, error);
  return vendorJson({ success: false, error: 'An unexpected error occurred' }, { status: 500 });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The request's Idempotency-Key header when it is a UUID, else null. */
export function idempotencyKeyOf(headers: Headers): string | null {
  const key = headers.get('idempotency-key')?.trim() ?? '';
  return UUID.test(key) ? key.toLowerCase() : null;
}

/** A `[qid]` route param as a positive INT quotation id, else null. */
export function parseQuotationIdParam(qid: string): number | null {
  if (!/^\d{1,9}$/.test(qid)) return null;
  const n = Number(qid);
  return n > 0 ? n : null;
}
