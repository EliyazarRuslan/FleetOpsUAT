// Vendor uploads (spec §15 "Malicious uploads"; plan Task 2.12). The file type
// is decided by magic bytes, never by the client: the declared MIME must agree
// with the sniffed type. Files go through the shared SharePoint-primary writer
// (`putUpload`) under `/uploads/vendor/<vendorId>/<uuid>.<ext>`, so the stored
// URL satisfies the `^/uploads/` rule. A PDF attached to one of this vendor's
// editable quotations is recorded on `quotations.pdf_url`; images just return
// their URL for now.
import { randomUUID } from 'node:crypto';
import { getPool, sql } from '@/lib/db';
import { putUpload } from '@/server/sharepoint/store';
import { readExec, readQuoteState } from './lifecycle.sql';
import { audit, ensureSchema } from './lifecycle.core';
import { MSG, VendorQuoteError, type VendorActor } from './lifecycle.input';

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export type SniffedType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | 'image/heif';

const EXT: Readonly<Record<SniffedType, string>> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png',
  'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif',
};
const HEIC_BRANDS = new Set(['heic', 'heix']);
const HEIF_BRANDS = new Set(['mif1', 'heif']);
/** Quotation states a vendor PDF may still be attached in. */
const ATTACHABLE = ['AWAITING_VENDOR', 'REJECTED', 'WITHDRAWN', 'PENDING'] as const;

const ascii = (b: Uint8Array, from: number, to: number) => Buffer.from(b.subarray(from, to)).toString('latin1');
const startsWith = (b: Uint8Array, sig: readonly number[]) => sig.every((v, i) => b[i] === v);

/** The file type its first bytes prove, or null for anything off the allow-list. */
export function sniffType(head: Uint8Array): SniffedType | null {
  if (ascii(head, 0, 5) === '%PDF-') return 'application/pdf';
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'image/webp';
  if (ascii(head, 4, 8) === 'ftyp') {
    const brand = ascii(head, 8, 12).toLowerCase();
    if (HEIC_BRANDS.has(brand)) return 'image/heic';
    if (HEIF_BRANDS.has(brand)) return 'image/heif';
  }
  return null;
}

/** Does the client's declared MIME agree with the sniffed type? */
export function declaredMatches(declared: string, sniffed: SniffedType): boolean {
  const d = declared.split(';')[0].trim().toLowerCase();
  if (d === sniffed) return true;
  if (sniffed === 'image/jpeg') return d === 'image/jpg' || d === 'image/pjpeg';
  // Browsers label HEIF-family files inconsistently; both are the same container.
  if (sniffed === 'image/heic' || sniffed === 'image/heif') return d === 'image/heic' || d === 'image/heif';
  return false;
}

/** Folder-safe vendor id segment (ids are cuids; anything else is refused). */
function vendorSegment(vendorId: string): string {
  if (!/^[\w-]{1,100}$/.test(vendorId)) throw new Error('unexpected vendor id shape');
  return vendorId;
}

export interface VendorUploadResult { url: string; contentType: SniffedType; size: number; attachedToQuotation: boolean }

async function assertOwnQuotation(actor: VendorActor, quotationId: number, isPdf: boolean): Promise<void> {
  const state = await readQuoteState(await readExec(), actor.vendorId, quotationId);
  if (!state) throw new VendorQuoteError(MSG.notFound, 404);
  if (isPdf && !(ATTACHABLE as readonly string[]).includes(state.status)) {
    throw new VendorQuoteError(MSG.cantChange, 409);
  }
}

async function attachPdf(vendorId: string, quotationId: number, url: string): Promise<void> {
  const pool = await getPool();
  const r = await pool.request()
    .input('id', sql.Int, quotationId)
    .input('vendorId', sql.NVarChar(100), vendorId)
    .input('url', sql.NVarChar(500), url)
    .query(`
      UPDATE quotations SET pdf_url = @url, updated_at = GETDATE()
      WHERE id = @id AND vendor_id = @vendorId
        AND status IN (${ATTACHABLE.map((s) => `'${s}'`).join(', ')})
    `);
  if ((r.rowsAffected?.[0] ?? 0) !== 1) throw new VendorQuoteError(MSG.cantChange, 409);
}

/**
 * Store one vendor file. `buffer` is the whole file (size already capped by
 * the route); `quotationId`, when given, must be one of this vendor's quotes.
 */
export async function storeVendorUpload(
  actor: VendorActor,
  input: { buffer: Buffer; declaredType: string; quotationId?: number | null },
): Promise<VendorUploadResult> {
  if (input.buffer.length === 0) throw new VendorQuoteError('The file is empty', 400);
  if (input.buffer.length > MAX_UPLOAD_BYTES) throw new VendorQuoteError('File too large — maximum 15 MB', 400);
  const sniffed = sniffType(input.buffer.subarray(0, 16));
  if (!sniffed || !declaredMatches(input.declaredType, sniffed)) {
    throw new VendorQuoteError('Unsupported file — use PDF, JPEG, PNG, WebP or HEIC', 400);
  }
  await ensureSchema();
  const isPdf = sniffed === 'application/pdf';
  const quotationId = input.quotationId ?? null;
  if (quotationId != null) await assertOwnQuotation(actor, quotationId, isPdf);

  const ext = EXT[sniffed];
  const stored = await putUpload({
    buffer: input.buffer,
    mimeType: sniffed,
    category: 'vendor-portal',
    vehicleNumber: null,
    extension: ext,
    relativeKey: `vendor/${vendorSegment(actor.vendorId)}/${randomUUID()}.${ext}`,
  });
  if (!stored.appUrl.startsWith('/uploads/')) throw new Error(`unexpected stored url ${stored.appUrl}`);

  const attached = isPdf && quotationId != null;
  if (attached) await attachPdf(actor.vendorId, quotationId, stored.appUrl);
  audit('VENDOR_UPLOAD', actor,
    `Uploaded ${sniffed} (${input.buffer.length} bytes)${quotationId != null ? ` for quotation ${quotationId}` : ''}${attached ? ' — attached as quote PDF' : ''}`);
  return { url: stored.appUrl, contentType: sniffed, size: input.buffer.length, attachedToQuotation: attached };
}
