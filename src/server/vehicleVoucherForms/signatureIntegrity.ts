/**
 * Signed-signature integrity (security review M1).
 *
 * A signature PNG lives at a deterministic, owner-scoped key
 * (signatureFile.ts) that the generic mobile photo upload would happily
 * overwrite — so after a leg locked, its signature image could be swapped.
 * Two guards close that:
 *
 *  1. At sign time the route records the SHA-256 of the stored PNG on the
 *     signature entry; the PDF render reads signatures through
 *     {@link verifyingSignatureLoader}, which refuses (never prints) bytes
 *     that no longer match and reports the slot so generate answers 409.
 *  2. {@link signatureOverwriteVerdict} stops the photo upload from replacing
 *     a key any recorded signature references. An offline replay of the SAME
 *     bytes is still answered as a success ('unchanged'), so the queue
 *     converges; only different bytes are refused.
 *
 * Signatures recorded before this change carry no hash and are not checked
 * (guard 2 still protects them). Accident statements and rental agreements
 * share the same overwrite guard (guard 2).
 */
import { createHash } from 'node:crypto';
import { getReadPool, sql } from '@/lib/db';
import { readUploadByAppUrl } from '@/server/sharepoint/store';
import type { VoucherSignature } from '@/lib/vehicleVouchers/types';
import type { VoucherImageLoader } from './pdf';

export const SIGNATURE_MISMATCH_CODE = 'SIGNATURE_MISMATCH';
export const SIGNATURE_IMMUTABLE_CODE = 'SIGNATURE_IMMUTABLE';

/** Signature pad PNGs: `/uploads/breakdown-photos/unlinked/{owner}/{clientPhotoId}.png`. */
const SIGNATURE_KEY = /^\/uploads\/breakdown-photos\/unlinked\/[^/]+\/[^/]+\.png$/;

export function sha256Hex(bytes: Buffer | Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function mayBeSignatureUrl(url: string): boolean {
  return SIGNATURE_KEY.test(url);
}

export interface VerifyingLoader {
  loader: VoucherImageLoader;
  /** Slot keys whose stored PNG no longer matches the hash recorded at sign time. */
  mismatches: () => string[];
}

/** Wrap a loader so hashed signature URLs only ever yield the bytes that were signed. */
export function verifyingSignatureLoader(
  signatures: readonly VoucherSignature[],
  load: VoucherImageLoader,
): VerifyingLoader {
  const expected = new Map<string, VoucherSignature[]>();
  for (const s of signatures) {
    if (s.sha256) expected.set(s.url, [...(expected.get(s.url) ?? []), s]);
  }
  const bad = new Set<string>();
  const loader: VoucherImageLoader = async (url) => {
    const bytes = await load(url);
    const entries = expected.get(url);
    if (!bytes || !entries) return bytes;
    const actual = sha256Hex(bytes);
    const mismatched = entries.filter((s) => s.sha256 !== actual);
    for (const s of mismatched) bad.add(s.slotKey);
    return mismatched.length > 0 ? null : bytes;
  };
  return { loader, mismatches: () => [...bad] };
}

// CHARINDEX, not LIKE: the URL carries `_`, a LIKE wildcard. Both
// optional tables use the same signature pad. Guard each lookup so a missing
// table yields no recordset.
const REFERENCED_BY = [
  'SELECT TOP 1 1 AS hit FROM fc_vehicle_voucher_forms WHERE CHARINDEX(@url, signatures) > 0',
  `IF OBJECT_ID('fc_accident_reports') IS NOT NULL
     SELECT TOP 1 1 AS hit FROM fc_accident_reports WHERE CHARINDEX(@url, signatures) > 0`,
  `IF OBJECT_ID('fc_job_agreement_signings') IS NOT NULL
     SELECT TOP 1 1 AS hit FROM fc_job_agreement_signings WHERE signature_url = @url`,
];

async function isReferencedSignatureUrl(url: string): Promise<boolean> {
  const pool = await getReadPool();
  for (const query of REFERENCED_BY) {
    const r = await pool.request().input('url', sql.NVarChar(500), url).query<{ hit: number }>(query);
    if ((r.recordset?.length ?? 0) > 0) return true;
  }
  return false;
}

export type OverwriteVerdict = 'write' | 'unchanged' | 'refuse';

/**
 * May an upload put `buffer` at `url`? 'write' unless a recorded signature
 * references the key AND bytes are already stored there; then 'unchanged'
 * for an identical replay (skip the write, answer success) or 'refuse'.
 */
export async function signatureOverwriteVerdict(url: string, buffer: Buffer): Promise<OverwriteVerdict> {
  if (!mayBeSignatureUrl(url)) return 'write';
  if (!(await isReferencedSignatureUrl(url))) return 'write';
  const existing = await readUploadByAppUrl(url);
  if (!existing) return 'write';
  return existing.buffer.equals(buffer) ? 'unchanged' : 'refuse';
}
