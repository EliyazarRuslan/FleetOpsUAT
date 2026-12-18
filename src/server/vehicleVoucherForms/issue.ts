/**
 * Issue a voucher PDF — the one place that decides interim vs final.
 *
 * A PDF is issued after every signed stage: signed stages print in full,
 * unsigned ones as a single "Pending" line, and the voucher stays DRAFT with
 * `pdf_url` on its latest interim PDF. Once every required signature is in,
 * the PDF is final and the voucher is SIGNED (`finalizeVoucher`, as before).
 *
 * The file name is derived from the set of signatures, so an offline replay of
 * the same issue lands on the same file: a voucher already pointing at it
 * answers without rendering, and a file already stored under that name (an
 * earlier attempt that stopped before `pdf_url` was written) is reused, never
 * overwritten.
 */
import { closedOnOf } from '@/lib/vehicleVouchers/rentalLegs';
import { completedSignatureSections, pendingSignatureSections } from '@/lib/vehicleVouchers/sectionLocks';
import { readingsMissingAtIssueMessage, STAGE_INCOMPLETE_CODE } from '@/lib/vehicleVouchers/stages';
import { FORM_RETIRED_CODE, FORM_RETIRED_MESSAGE } from '@/lib/vehicleVouchers/retired';
import type { VehicleVoucherForm, VoucherSignature, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { getReadPool } from '@/lib/db';
import { getDetailingJobPhotoSources } from '@/server/detailingPhotos';
import { listReadings } from '@/server/vehicleReadings/store';
import { putUpload, readUploadByAppUrl } from '@/server/sharepoint/store';
import { loadVoucherPdfConditions } from '@/server/vehicleCondition/pdfConditions';
import type { VoucherCaller } from '@/server/vehicleCondition/voucherAccess';
import { attachVoucherPdfToJob } from './attach';
import { jobLocationFor } from './jobLocation';
import { draftPdfIsBehind, issueFileName } from './pdfUrl';
import { labelVoucherJobPhotos, mergeVoucherPhotos, voucherPhotoKey } from './jobPhotos';
import { renderVoucherPdf, type LabelledPdfPhoto } from './pdf';
import { SIGNATURE_MISMATCH_CODE, verifyingSignatureLoader } from './signatureIntegrity';
import { stagesMissingReadings } from './stageSignGate';
import { finalizeVoucher, getVoucherFormWithOwner, setInterimPdf } from './store';
import { loadUploadBytes } from './uploadBytes';

export type IssueOutcome =
  | { kind: 'issued'; pdfUrl: string; final: boolean; voucher: VehicleVoucherForm }
  | { kind: 'refused'; status: number; error: string; code?: string; slots?: string[] };

export interface IssueVoucherArgs {
  form: VehicleVoucherForm;
  /** Null for a voucher saved on a removed form (answers FORM_RETIRED unless already signed). */
  template: VoucherTemplate | null;
  mobileUserId: string;
  /** The full caller, so a second CCR on the job can load the conditions (absent = owner only). */
  caller?: VoucherCaller;
  /** Queued behind its signs: a signature not on the server yet answers 409 SIGNATURE_PENDING (retryable). */
  awaitSignatures: boolean;
  /**
   * Slots the phone just signed; the issue waits until each is on the server.
   * Absent while `awaitSignatures` is set = a phone from before per-stage
   * issuing: it queued the generate behind every signature, so wait for all.
   */
  expectSlots?: readonly string[];
  /** The `signatures` column exactly as read with `form` — the interim write is guarded on it. */
  signaturesText: string | null;
}

/** Shared with the preview route: a signature image that no longer matches what was signed. */
export const SIGNATURE_MISMATCH_MESSAGE =
  'A signature image no longer matches what was signed. Ask the office to review this voucher.';

const VOUCHER_LOCKED: IssueOutcome = { kind: 'refused', status: 409, error: 'Voucher cannot be generated', code: 'VOUCHER_LOCKED' };
const SIGNATURE_PENDING: IssueOutcome = { kind: 'refused', status: 409, error: 'Waiting for signatures to sync', code: 'SIGNATURE_PENDING' };

/** Sections with a required slot whose required slots are all signed, in template order. */
export function signedStageKeys(template: VoucherTemplate, signatures: readonly VoucherSignature[]): string[] {
  return completedSignatureSections(template, signatures);
}

/** Sections with a required slot not yet fully signed, in template order. */
export function pendingStageKeys(template: VoucherTemplate, signatures: readonly VoucherSignature[]): string[] {
  return pendingSignatureSections(template, signatures);
}

/** The signature-derived file name — defined beside the url shape it must satisfy. */
export { issueFileName } from './pdfUrl';

/** Attachments that aren't pictures — the job column also carries voucher PDFs. */

/**
 * The linked job's photos for the voucher's contact sheet, captioned by group
 * (Customer Vehicle n, Replacement Vehicle n, …) — see labelVoucherJobPhotos.
 * Never throws: a voucher that is ready to sign must not fail because the
 * job's photos couldn't be read — it prints without them instead.
 */
export async function jobPhotosFor(jobId: string | null): Promise<LabelledPdfPhoto[]> {
  if (!jobId) return [];
  try {
    return await labelVoucherJobPhotos(await getDetailingJobPhotoSources(jobId));
  } catch (error) {
    console.error(`[voucher-form issue] job ${jobId} photos unavailable:`, error);
    return [];
  }
}

export const REPLACEMENT_DASHBOARD_CAPTION = 'REPLACEMENT VEHICLE DASHBOARD';
export const CUSTOMER_DASHBOARD_CAPTION = 'CUSTOMER VEHICLE DASHBOARD';

/**
 * The dashboard photos printed first among the voucher's photos, each under
 * its own caption: the customer's vehicle at every check that took one
 * (Collected / Start, Return), then the replacement vehicle at Start. Never
 * throws, like {@link jobPhotosFor}.
 */
export async function jobDashboardPhotosFor(jobId: string | null): Promise<LabelledPdfPhoto[]> {
  if (!jobId) return [];
  try {
    const readings = await listReadings(await getReadPool(), jobId);
    const customer = readings
      .filter((r) => r.role === 'USER' && r.photoUrl)
      .map((r) => ({ url: r.photoUrl as string, caption: `${CUSTOMER_DASHBOARD_CAPTION} (${r.checkpoint})` }));
    const replacement = readings
      .filter((r) => r.role === 'REPLACEMENT' && r.checkpoint === 'START' && r.photoUrl)
      .map((r) => ({ url: r.photoUrl as string, caption: REPLACEMENT_DASHBOARD_CAPTION }));
    const seen = new Set<string>();
    return [...customer, ...replacement].filter((photo) => !seen.has(photo.url) && Boolean(seen.add(photo.url)));
  } catch (error) {
    console.error(`[voucher-form issue] job ${jobId} dashboard photos unavailable:`, error);
    return [];
  }
}

/** Every photo a voucher PDF prints: the dashboard photos first, then the job's own. */
export async function voucherPhotosFor(jobId: string | null): Promise<LabelledPdfPhoto[]> {
  const [job, dashboard] = await Promise.all([jobPhotosFor(jobId), jobDashboardPhotosFor(jobId)]);
  return mergeVoucherPhotos(dashboard, job);
}

/**
 * A DRAFT whose stored PDF is behind: a newer signature (draftPdfIsBehind), or
 * job photos that changed since it was rendered. The send and `?current=1`
 * paths answer PDF_OUT_OF_DATE so the phone re-issues before sharing.
 */
export async function draftPdfIsStale(form: VehicleVoucherForm): Promise<boolean> {
  if (form.status !== 'DRAFT') return false;
  if (draftPdfIsBehind(form)) return true;
  const photoKey = voucherPhotoKey(await voucherPhotosFor(form.jobId));
  return form.pdfUrl !== `/uploads/voucher-forms/${form.id}/${issueFileName(form.id, form.signatures, { photoKey })}`;
}

/**
 * Sections still waiting on a signature. An old two-section rental voucher
 * closed on another voucher counts its close part as done — only when the
 * server wrote both `close.closedOn` and the `close` section lock together.
 */
function pendingStagesOf(form: VehicleVoucherForm, template: VoucherTemplate): string[] {
  const pending = pendingStageKeys(template, form.signatures);
  const closedElsewhere = closedOnOf(form.formData ?? {}) !== null && Object.hasOwn(form.sectionLocks ?? {}, 'close');
  return !closedElsewhere ? pending : pending.filter((key) => key !== 'close');
}

/** Every required slot of the template. */
function requiredSlotKeys(template: VoucherTemplate): string[] {
  return template.sections.flatMap((s) => s.signatures.filter((slot) => slot.required).map((slot) => slot.key));
}

/** Gates before anything is rendered; null when the voucher may be issued. */
async function refusal(args: IssueVoucherArgs, template: VoucherTemplate): Promise<IssueOutcome | null> {
  const { form, awaitSignatures } = args;
  const present = new Set(form.signatures.map((s) => s.slotKey));
  const expected = args.expectSlots ?? (awaitSignatures ? requiredSlotKeys(template) : []);
  if (expected.some((slot) => !present.has(slot))) return SIGNATURE_PENDING;

  const signed = signedStageKeys(template, form.signatures);
  const pending = pendingStageKeys(template, form.signatures);
  if (signed.length === 0 && pending.length > 0) {
    return awaitSignatures
      ? SIGNATURE_PENDING
      : { kind: 'refused', status: 400, error: 'Sign a stage first', code: 'SIGNATURE_REQUIRED' };
  }

  const noReadings = await stagesMissingReadings(template, form.id, form.signatures);
  if (noReadings.length > 0) {
    return { kind: 'refused', status: 409, error: readingsMissingAtIssueMessage(noReadings), code: STAGE_INCOMPLETE_CODE };
  }
  return null;
}

type Rendered = { kind: 'pdf'; pdf: Buffer } | IssueOutcome;

/** Render with unsigned stages as "Pending"; refuse when a signature image no longer matches. */
async function render(
  args: IssueVoucherArgs,
  template: VoucherTemplate,
  pending: readonly string[],
  labelledPhotos: LabelledPdfPhoto[],
): Promise<Rendered> {
  const { form } = args;
  // Conditions are part of the signed record: a load failure fails the issue
  // (5xx → the offline queue retries) rather than printing without them.
  const [conditions, jobLocation] = await Promise.all([
    loadVoucherPdfConditions(form.id, args.caller ?? args.mobileUserId),
    jobLocationFor(form.jobId),
  ]);
  // Signatures print only if their PNG still hashes to what was signed (M1).
  const verified = verifyingSignatureLoader(form.signatures, loadUploadBytes);
  const pdf = await renderVoucherPdf(form, template, verified.loader, [], { ...conditions, jobLocation }, {
    pendingSections: new Set(pending),
    labelledPhotos,
  });
  const tampered = verified.mismatches();
  if (tampered.length === 0) return { kind: 'pdf', pdf };
  console.error(`[voucher-form issue] voucher ${form.id}: signature image changed after signing`, { slots: tampered });
  return {
    kind: 'refused',
    status: 409,
    error: SIGNATURE_MISMATCH_MESSAGE,
    code: SIGNATURE_MISMATCH_CODE,
    slots: tampered,
  };
}

const PDF_HEADER = Buffer.from('%PDF-');
const PDF_EOF = Buffer.from('%%EOF');
/** How far from the end the closing `%%EOF` may sit (trailing whitespace / a final newline). */
const EOF_WINDOW_BYTES = 1024;

/** Starts with `%PDF-` and has `%%EOF` in its last 1 KB — not a write that stopped part way. */
export function looksLikeCompletePdf(bytes: Buffer): boolean {
  if (bytes.length < PDF_HEADER.length || !bytes.subarray(0, PDF_HEADER.length).equals(PDF_HEADER)) return false;
  return bytes.subarray(Math.max(0, bytes.length - EOF_WINDOW_BYTES)).includes(PDF_EOF);
}

/**
 * Store the PDF under its signature-derived key unless a complete PDF is
 * already there (an issued file is never overwritten). A stored file that is
 * not a complete PDF (a write cut short) counts as absent and the fresh render
 * is stored over it. A failed existence check throws (5xx, the queue retries)
 * rather than risk writing over a file it could not read.
 */
async function storeOnce(form: VehicleVoucherForm, relativeKey: string, appUrl: string, pdf: Buffer): Promise<string> {
  const existing = await readUploadByAppUrl(appUrl);
  if (existing && looksLikeCompletePdf(existing.buffer)) return appUrl;
  if (existing) {
    console.error(`[voucher-issue] voucher ${form.id}: stored ${relativeKey.split('/').pop()} is not a complete PDF — storing the fresh render over it`);
  }
  const stored = await putUpload({
    buffer: pdf,
    mimeType: 'application/pdf',
    category: 'voucher-forms',
    vehicleNumber: form.vehicleNumber ?? null,
    extension: 'pdf',
    relativeKey,
  });
  return stored.appUrl;
}

/** The voucher lost the DRAFT race (finalised or voided meanwhile): answer what it holds now. */
async function settledElsewhere(id: number, otherwise: IssueOutcome): Promise<IssueOutcome> {
  const latest = await getVoucherFormWithOwner(id);
  if (latest?.form.status === 'SIGNED' && latest.form.pdfUrl) {
    return { kind: 'issued', pdfUrl: latest.form.pdfUrl, final: true, voucher: latest.form };
  }
  return latest?.form.status === 'DRAFT' ? otherwise : VOUCHER_LOCKED;
}

/**
 * The guarded interim write missed: the voucher was finalised / voided, or its
 * signatures changed after this request read them (a newer sign landed). Re-read
 * once and decide again on the fresh row; a second miss answers
 * SIGNATURE_PENDING (retryable) — never a loop.
 */
async function retryOnFresh(args: IssueVoucherArgs): Promise<IssueOutcome> {
  const latest = await getVoucherFormWithOwner(args.form.id);
  if (!latest) return VOUCHER_LOCKED;
  return issueOnce({ ...args, form: latest.form, signaturesText: latest.signaturesText }, false);
}

/**
 * Decision order: already SIGNED with a PDF → it (final); not DRAFT →
 * VOUCHER_LOCKED; removed form → FORM_RETIRED; an expected slot missing →
 * SIGNATURE_PENDING; no signed stage → SIGNATURE_REQUIRED (400) or, queued,
 * SIGNATURE_PENDING; a signed stage without readings → STAGE_INCOMPLETE; the
 * voucher already on this signature set's interim PDF → it; else render
 * (signature check), store once, then finalise (nothing pending) or point the
 * draft at the interim PDF — guarded on the signatures it was rendered from,
 * re-deciding once on a fresh read when that misses — and swap the job's
 * attachment.
 */
export async function issueVoucher(args: IssueVoucherArgs): Promise<IssueOutcome> {
  return issueOnce(args, true);
}

async function issueOnce(args: IssueVoucherArgs, mayRetry: boolean): Promise<IssueOutcome> {
  const { form, template } = args;
  if (form.status === 'SIGNED' && form.pdfUrl) {
    return { kind: 'issued', pdfUrl: form.pdfUrl, final: true, voucher: form };
  }
  if (form.status !== 'DRAFT') return VOUCHER_LOCKED;
  if (!template) return { kind: 'refused', status: 409, error: FORM_RETIRED_MESSAGE, code: FORM_RETIRED_CODE };

  const refused = await refusal(args, template);
  if (refused) return refused;

  const pending = pendingStagesOf(form, template);
  const final = pending.length === 0;
  // The photos are read before the name is chosen: an interim PDF is named by
  // its signatures AND the photos it prints, so one taken after a stage was
  // signed re-renders the draft (a final PDF is named by signatures alone).
  const photos = await voucherPhotosFor(form.jobId);
  const photoKey = voucherPhotoKey(photos);
  const relativeKey = `voucher-forms/${form.id}/${issueFileName(form.id, form.signatures, { final, photoKey })}`;
  const appUrl = `/uploads/${relativeKey}`;
  if (!final && form.pdfUrl === appUrl) {
    // Replay of an issue that already landed; re-attaching is a no-op unless
    // the earlier attempt stopped before the job was updated.
    await attachVoucherPdfToJob(form);
    return { kind: 'issued', pdfUrl: appUrl, final: false, voucher: form };
  }

  const rendered = await render(args, template, pending, photos);
  if (rendered.kind !== 'pdf') return rendered;
  const pdfUrl = await storeOnce(form, relativeKey, appUrl, rendered.pdf);

  const written = final
    ? await finalizeVoucher(form.id, pdfUrl)
    : await setInterimPdf(form.id, pdfUrl, args.signaturesText);
  if (!written) {
    if (final) return settledElsewhere(form.id, VOUCHER_LOCKED);
    return mayRetry ? retryOnFresh(args) : settledElsewhere(form.id, SIGNATURE_PENDING);
  }

  await attachVoucherPdfToJob(written);
  return { kind: 'issued', pdfUrl, final, voucher: written };
}
