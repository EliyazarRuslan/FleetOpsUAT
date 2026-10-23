// Generate / read the signed statement PDF (spec 2026-10-23 §4, §11 M2).
// Server-side only: the form is opened (full NRIC — the PDF goes to the
// insurer), every signature image must still hash to what was signed, and the
// file lands in the refused accident bucket under an unguessable name. Only
// access-checked routes ever read it back. Idempotent: a stored PDF is reused.
import { randomUUID } from 'node:crypto';
import { isAccidentFileIn, ACCIDENT_UPLOAD_BUCKET } from '@/lib/accidents/uploads';
import { putUpload } from '@/server/sharepoint/store';
import { sha256Hex } from '@/server/vehicleVoucherForms/signatureIntegrity';
import { loadUploadBytes } from '@/server/vehicleVoucherForms/uploadBytes';
import { AccidentError } from './errors';
import { buildSasLayout } from './pdf/layout';
import { renderSasPdf } from './pdf/render';
import { openForm } from './reportCodec';
import { listReportAttachments, setReportPdf, type ReportAttachment } from './reportFiles';
import { decodeRow, getReportRow, type ReportRow, type SignatureEnvelope } from './reports';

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

async function render(row: ReportRow, header: { incidentNo: string | null; vehicleNo: string | null }, deps: PdfDeps) {
  const { form: stored, driver } = decodeRow(row);
  const form = openForm(stored, driver, row.id);
  const env = row.signatures ? (JSON.parse(row.signatures) as SignatureEnvelope) : null;
  const attachments = await listReportAttachments(row.id);
  const sketchUrl = stored.sketch?.url;
  const [signatures, photos, sketch] = await Promise.all([
    verifiedSignatures(env, deps), photoBytes(row.id, attachments, deps),
    isAccidentFileIn(sketchUrl, row.id) ? deps.load(sketchUrl) : Promise.resolve(null),
  ]);
  const layout = buildSasLayout({
    form, incidentNo: header.incidentNo, vehicleNo: header.vehicleNo, reportId: row.id,
    signatures: env, signedAt: row.signed_at, attachmentCounts: counts(attachments),
  });
  return renderSasPdf(layout, { sketch, signatures, photos });
}

/** The signed statement's PDF url, rendering + storing it on first call. */
export async function ensureStatementPdf(
  reportId: string, header: { incidentNo: string | null; vehicleNo: string | null }, deps: PdfDeps = defaultDeps,
): Promise<string> {
  const row = await getReportRow(reportId);
  if (row.status !== 'SIGNED') throw new AccidentError('NOT_DRAFT', 'Sign the statement before its PDF can be made');
  if (row.pdf_url) return row.pdf_url;
  const bytes = await render(row, header, deps);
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
