// Generate / read the signed statement PDF (spec 2026-10-23 §4, §11 M2, §3.6).
// Server-side only; every signature image must still hash to what was signed.
// Two variants, both in the statement's own folder of the private accident
// bucket, read back only through access-checked routes:
//   FULL   — clear NRICs, the insurer copy (`pdf_url`, unguessable name, made
//            once). Only staff holding accidents:reveal-nric fetch it, audited.
//   MASKED — `S****567A` for every person; what mobile, the driver's email and
//            staff without reveal-nric get. Rendered on first use and cached
//            at `<case>/<report>/masked.pdf` (a signed statement never changes).
import { randomUUID } from 'node:crypto';
import { isAccidentFileIn, ACCIDENT_UPLOAD_BUCKET } from '@/lib/accidents/uploads';
import { putUpload } from '@/server/sharepoint/store';
import { sha256Hex } from '@/server/vehicleVoucherForms/signatureIntegrity';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';
import { AccidentError } from './errors';
import { buildSasLayout, maskSasNrics, type PdfVariant } from './pdf/layout';
import { renderSasPdf } from './pdf/render';
import { openForm } from './reportCodec';
import { listReportAttachments, setReportPdf, type ReportAttachment } from './reportFiles';
import { decodeRow, formDigest, getReportRow, type ReportRow, type SignatureEnvelope } from './reports';

export interface PdfDeps {
  load: (url: string) => Promise<Buffer | null>;
  store: (relativeKey: string, bytes: Buffer, plate: string | null) => Promise<string>;
}

const defaultDeps: PdfDeps = {
  load: loadUploadBytes,
  store: async (relativeKey, buffer, plate) => (await putUpload({
    buffer, mimeType: 'application/pdf', category: ACCIDENT_UPLOAD_BUCKET, vehicleNumber: plate, extension: 'pdf', relativeKey,
  })).appUrl,
};

/** Signature PNGs in slot order (policyholder, driver, witness), each verified against its recorded hash. */
async function verifiedSignatures(env: SignatureEnvelope | null, deps: PdfDeps): Promise<Array<Buffer | null>> {
  const order = ['POLICYHOLDER', 'DRIVER', 'WITNESS'] as const;
  return Promise.all(order.map(async (role) => {
    const entry = env?.entries.find((e) => e.role === role);
    if (!entry?.url) return null;
    const bytes = await deps.load(entry.url);
    if (!bytes || (entry.sha256 && sha256Hex(bytes) !== entry.sha256)) {
      throw new AccidentError('CONFLICT', 'A signature image no longer matches what was signed — ask the office to review this statement');
    }
    return bytes;
  }));
}

/** Only files inside this statement's own folder are ever opened (a stale or forged url is skipped). */
async function photoBytes(reportId: string, attachments: readonly ReportAttachment[], deps: PdfDeps): Promise<Buffer[]> {
  const urls = attachments.filter((a) => a.kind === 'PHOTO' && isAccidentFileIn(a.url, reportId)).map((a) => a.url as string);
  const loaded = await Promise.all(urls.map((u) => deps.load(u)));
  return loaded.filter((b): b is Buffer => b !== null);
}

function counts(attachments: readonly ReportAttachment[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of attachments) out[a.kind] = (out[a.kind] ?? 0) + 1;
  return out;
}

type Header = { incidentNo: string | null; vehicleNo: string | null };

/** The envelope must name this statement and still match its stored form (no copied or stale envelope). */
function verifiedEnvelope(row: ReportRow): SignatureEnvelope {
  const env = row.signatures ? (JSON.parse(row.signatures) as SignatureEnvelope) : null;
  if (!env || env.reportId !== row.id || env.formSha256 !== formDigest(row)) {
    throw new AccidentError('CONFLICT', 'This statement no longer matches what was signed — ask the office to review it');
  }
  return env;
}

async function render(row: ReportRow, header: Header, deps: PdfDeps, variant: PdfVariant) {
  const env = verifiedEnvelope(row);
  const { form: stored, driver } = decodeRow(row);
  const opened = openForm(stored, driver, row.id);
  const form = variant === 'MASKED' ? maskSasNrics(opened) : opened;
  const attachments = await listReportAttachments(row.id);
  const sketchUrl = stored.sketch?.url;
  const [signatures, photos, sketch] = await Promise.all([
    verifiedSignatures(env, deps), photoBytes(row.id, attachments, deps),
    isAccidentFileIn(sketchUrl, row.id) ? deps.load(sketchUrl) : Promise.resolve(null),
  ]);
  const layout = buildSasLayout({
    form, incidentNo: header.incidentNo, vehicleNo: header.vehicleNo, reportId: row.id,
    signatures: env, signedAt: row.signed_at, attachmentCounts: counts(attachments), variant,
  });
  return renderSasPdf(layout, { sketch, signatures, photos });
}

/** The signed statement's PDF url, rendering + storing it on first call. */
export async function ensureStatementPdf(
  reportId: string, header: Header, deps: PdfDeps = defaultDeps,
): Promise<string> {
  const row = await getReportRow(reportId);
  if (row.status !== 'SIGNED') throw new AccidentError('NOT_DRAFT', 'Sign the statement before its PDF can be made');
  if (row.pdf_url) return row.pdf_url;
  const bytes = await render(row, header, deps, 'FULL');
  const url = await deps.store(`${ACCIDENT_UPLOAD_BUCKET}/${row.case_id}/${row.id}/${randomUUID()}.pdf`, Buffer.from(bytes), header.vehicleNo);
  if (!isAccidentFileIn(url, row.case_id, row.id)) throw new Error(`[accidents] PDF stored at an unexpected url: ${url}`);
  return (await setReportPdf(row.id, url)) ?? url;
}

/** Bytes of a statement's stored PDF, or null. Only a PDF in this statement's own folder is ever read. */
export async function readStatementPdf(
  report: { id: string; caseId: string; pdfUrl: string | null }, deps: Pick<PdfDeps, 'load'> = defaultDeps,
): Promise<Buffer | null> {
  const { pdfUrl } = report;
  if (!isAccidentFileIn(pdfUrl, report.caseId, report.id) || !pdfUrl.endsWith('.pdf')) return null;
  return deps.load(pdfUrl);
}

const maskedKey = (caseId: string, reportId: string) => `${ACCIDENT_UPLOAD_BUCKET}/${caseId}/${reportId}/masked.pdf`;

/** The masked PDF of a signed statement (no clear NRIC), rendering + caching it on first use. */
export async function maskedStatementPdf(
  report: { id: string; caseId: string; status: string }, header: Header, deps: PdfDeps = defaultDeps,
): Promise<Buffer> {
  if (report.status !== 'SIGNED') throw new AccidentError('NOT_DRAFT', 'Sign the statement before its PDF can be made');
  const key = maskedKey(report.caseId, report.id);
  const cached = await deps.load(`/uploads/${key}`);
  if (cached) return cached;
  const row = await getReportRow(report.id);
  if (row.status !== 'SIGNED' || row.case_id !== report.caseId) throw new AccidentError('NOT_DRAFT', 'Sign the statement before its PDF can be made');
  const bytes = Buffer.from(await render(row, header, deps, 'MASKED'));
  const url = await deps.store(key, bytes, header.vehicleNo);
  if (!isAccidentFileIn(url, report.caseId, report.id)) throw new Error(`[accidents] masked PDF stored at an unexpected url: ${url}`);
  return bytes;
}
