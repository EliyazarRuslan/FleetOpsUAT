import { randomBytes } from 'node:crypto';
import { sql } from '@/lib/db';
import { isStorableAttachmentUrl } from '@/lib/detailingAttachments';
import type { Box } from './defaultBox';
import type { NricInput } from './format';
import type { StampInput } from './stamp';
import { SigningError, type SigningRow, type SigningStatus, type UnableReason } from './types';

type Pool = sql.ConnectionPool;
type Tx = sql.Transaction;
type NewPlacing = {
  jobId: string; originalPhotoId: string; originalUrl: string; originalSha256: string;
  filename: string; pageCount: number; createdBy: string;
};
type MobileInput = {
  signingId: string; originalSha256: string; witness: { mobileUserId: string; name: string };
};
type SignInput = MobileInput & {
  clientSignId: string; signer: StampInput['signer']; signatureUrl: string;
  signatureSha256: string; signedAtDevice: Date | null;
};
type UnableInput = MobileInput & { clientId: string; reason: UnableReason; note?: string | null };
type StampResult = { ok: true; signedPhotoId: string; signedUrl: string; signedSha256: string } | { ok: false };

// Only fixed identifiers enter the SQL projection. Reads and OUTPUT return the same shape.
const fields = {
  id: 'id', jobId: 'job_id', originalPhotoId: 'original_photo_id', originalUrl: 'original_url',
  originalSha256: 'original_sha256', originalFilename: 'original_filename', pageCount: 'page_count',
  signPage: 'sign_page', boxX: 'box_x', boxY: 'box_y', boxW: 'box_w', boxH: 'box_h',
  status: 'status', stampStatus: 'stamp_status', signerName: 'signer_name',
  signerDesignation: 'signer_designation', signerNricLast4: 'signer_nric_last4',
  signerNoNric: 'signer_no_nric', signerIdNote: 'signer_id_note', signatureUrl: 'signature_url',
  signatureSha256: 'signature_sha256', witnessMobileUserId: 'witness_mobile_user_id',
  witnessName: 'witness_name', signedAtDevice: 'signed_at_device', receivedAt: 'received_at',
  signedPhotoId: 'signed_photo_id', signedUrl: 'signed_url', signedSha256: 'signed_sha256',
  unableReason: 'unable_reason', unableNote: 'unable_note', voidedBy: 'voided_by',
  voidedAt: 'voided_at', voidReason: 'void_reason', replacedById: 'replaced_by_id',
  clientSignId: 'client_sign_id', customerEmail: 'customer_email', sentTo: 'sent_to', sentAt: 'sent_at',
  createdBy: 'created_by', createdAt: 'created_at', updatedAt: 'updated_at',
} satisfies Record<keyof SigningRow, string>;

function projection(prefix: '' | 'INSERTED.') {
  return Object.entries(fields).map(([key, column]) => `${prefix}${column} AS [${key}]`).join(', ');
}
const columns = projection('');
const returning = projection('INSERTED.');
const badState = () => new SigningError('AGREEMENT_SIGN_BAD_STATE');

function uploadUrl(url: string) {
  if (!isStorableAttachmentUrl(url)) throw new Error('Expected a stored upload URL');
  return url;
}

export async function getById(pool: Pool, id: string): Promise<SigningRow | null> {
  const result = await pool.request().input('id', id)
    .query<SigningRow>(`SELECT ${columns} FROM fc_job_agreement_signings WHERE id = @id`);
  return result.recordset[0] ?? null;
}

export async function getActiveForJob(pool: Pool, jobId: string): Promise<SigningRow | null> {
  const result = await pool.request().input('jobId', jobId)
    .input('placing', 'placing').input('awaiting', 'awaiting').input('signed', 'signed').input('unable', 'unable')
    .query<SigningRow>(`SELECT ${columns} FROM fc_job_agreement_signings
      WHERE job_id = @jobId AND status IN (@placing, @awaiting, @signed, @unable)`);
  return result.recordset[0] ?? null;
}

export async function getHistoryForJob(pool: Pool, jobId: string): Promise<SigningRow[]> {
  const result = await pool.request().input('jobId', jobId).input('voided', 'voided').input('replaced', 'replaced')
    .query<SigningRow>(`SELECT ${columns} FROM fc_job_agreement_signings
      WHERE job_id = @jobId AND status IN (@voided, @replaced) ORDER BY created_at DESC, id DESC`);
  return result.recordset;
}

async function transaction<T>(pool: Pool, work: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = pool.transaction();
  await tx.begin();
  try {
    const result = await work(tx);
    await tx.commit();
    return result;
  } catch (error) {
    console.error('[agreement-signing] transaction failed', error);
    await tx.rollback().catch(e => console.error('[agreement-signing] rollback failed', e));
    const dbError = error as { number?: number; originalError?: { info?: { number?: number } } };
    const number = dbError?.number ?? dbError?.originalError?.info?.number;
    if (number === 2601 || number === 2627) throw new SigningError('AGREEMENT_SIGN_ACTIVE_EXISTS');
    throw error;
  }
}

async function lockRow(tx: Tx, id: string, ...allowed: SigningStatus[]) {
  const result = await tx.request().input('id', id).query<SigningRow>(
    `SELECT ${columns} FROM fc_job_agreement_signings WITH (UPDLOCK, ROWLOCK) WHERE id = @id`,
  );
  const row = result.recordset[0];
  if (!row || (allowed.length && !allowed.includes(row.status))) throw badState();
  return row;
}

async function logEvent(tx: Tx, signingId: string, event: string, actor: string, detail?: object) {
  await tx.request().input('signingId', signingId).input('event', event).input('actor', actor)
    .input('detail', sql.NVarChar(sql.MAX), detail ? JSON.stringify(detail) : null)
    .query(`INSERT INTO fc_job_agreement_signing_events (signing_id, event, actor, detail)
            VALUES (@signingId, @event, @actor, @detail)`);
}

// The SET fragments are literals at each call site. All data is bound on the request.
async function update(request: sql.Request, id: string, assignments: string): Promise<SigningRow> {
  const result = await request.input('id', id).query<SigningRow>(
    `UPDATE fc_job_agreement_signings SET ${assignments}, updated_at = GETDATE()
     OUTPUT ${returning} WHERE id = @id`,
  );
  if (!result.recordset[0]) throw badState();
  return result.recordset[0];
}

function signingId() {
  return `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
}

async function insertPlacing(tx: Tx, id: string, data: NewPlacing, actor: string): Promise<SigningRow> {
  const result = await tx.request().input('id', id).input('jobId', data.jobId)
    .input('originalPhotoId', data.originalPhotoId).input('originalUrl', uploadUrl(data.originalUrl))
    .input('originalSha256', data.originalSha256.toLowerCase()).input('filename', data.filename)
    .input('pageCount', sql.Int, data.pageCount).input('createdBy', data.createdBy).input('status', 'placing')
    .query<SigningRow>(`INSERT INTO fc_job_agreement_signings
      (id, job_id, original_photo_id, original_url, original_sha256, original_filename, page_count, created_by, status)
      OUTPUT ${returning}
      VALUES (@id, @jobId, @originalPhotoId, @originalUrl, @originalSha256, @filename, @pageCount, @createdBy, @status)`);
  if (!result.recordset[0]) throw badState();
  await logEvent(tx, id, 'placing', actor);
  return result.recordset[0];
}

export function createPlacing(pool: Pool, data: NewPlacing) {
  return transaction(pool, tx => insertPlacing(tx, signingId(), data, data.createdBy));
}

export function confirmPlacement(pool: Pool, id: string, placement: { signPage: number; box: Box }, actor: string) {
  return transaction(pool, async tx => {
    const current = await lockRow(tx, id, 'placing');
    const { signPage, box } = placement;
    if (!Number.isInteger(signPage) || signPage < 1 || signPage > current.pageCount) throw badState();
    const point = sql.Decimal(12, 4);
    const request = tx.request().input('status', 'awaiting').input('signPage', sql.Int, signPage)
      .input('x', point, box.x).input('y', point, box.y).input('w', point, box.w).input('h', point, box.h);
    const row = await update(request, id,
      'status = @status, sign_page = @signPage, box_x = @x, box_y = @y, box_w = @w, box_h = @h');
    await logEvent(tx, id, 'awaiting', actor, placement);
    return row;
  });
}

export function cancelPlacing(pool: Pool, id: string, actor: string) {
  return transaction(pool, async tx => {
    await lockRow(tx, id, 'placing');
    await tx.request().input('id', id).query('DELETE FROM fc_job_agreement_signings WHERE id = @id');
    await logEvent(tx, id, 'cancelled', actor);
  });
}

export function replaceSigning(pool: Pool, id: string, data: NewPlacing, actor: string) {
  return transaction(pool, async tx => {
    const current = await lockRow(tx, id, 'awaiting');
    if (current.jobId !== data.jobId) throw badState();
    const replacedById = signingId();
    const request = tx.request().input('status', 'replaced').input('replacedById', replacedById);
    await update(request, id, 'status = @status, replaced_by_id = @replacedById');
    await logEvent(tx, id, 'replaced', actor, { replacedById });
    return insertPlacing(tx, replacedById, data, actor);
  });
}

export function voidSigning(pool: Pool, id: string, reason: string, actor: string) {
  return transaction(pool, async tx => {
    await lockRow(tx, id, 'signed', 'unable');
    const request = tx.request().input('status', 'voided').input('reason', reason).input('actor', actor);
    const row = await update(request, id,
      'status = @status, voided_by = @actor, voided_at = GETDATE(), void_reason = @reason');
    await logEvent(tx, id, 'voided', actor, { reason });
    return row;
  });
}

export function clampSignedAt(device: Date | null, received: Date): Date {
  if (!device) return received;
  const offset = device.getTime() - received.getTime();
  return offset >= -7 * 86_400_000 && offset <= 5 * 60_000 ? device : received;
}

function recordMobile(
  pool: Pool, data: MobileInput, clientSignId: string, status: 'signed' | 'unable',
  write: (request: sql.Request, received: Date) => Promise<SigningRow>,
) {
  return transaction(pool, async tx => {
    // Scope replay to this document. The same lock serializes retries, competing phones and replacement.
    const current = await lockRow(tx, data.signingId);
    if (current.clientSignId === clientSignId) return { replay: true, row: current };
    if (current.status === 'replaced' || current.originalSha256.trim().toLowerCase() !== data.originalSha256.toLowerCase()) {
      throw new SigningError('AGREEMENT_SIGN_REPLACED');
    }
    if (current.status === 'voided') throw new SigningError('AGREEMENT_SIGN_VOIDED');
    if (current.status === 'signed') throw new SigningError('AGREEMENT_SIGN_ALREADY_SIGNED');
    if (current.status !== 'awaiting') throw badState();

    const received = new Date();
    const request = tx.request().input('status', status).input('clientSignId', clientSignId)
      .input('witnessMobileUserId', data.witness.mobileUserId).input('witnessName', data.witness.name)
      .input('receivedAt', sql.DateTime2, received);
    const row = await write(request, received);
    await logEvent(tx, data.signingId, status, data.witness.mobileUserId, { clientSignId });
    return { replay: false, row };
  });
}

const mobileFields = `status = @status, client_sign_id = @clientSignId, received_at = @receivedAt,
  witness_mobile_user_id = @witnessMobileUserId, witness_name = @witnessName`;

function hasNoNric(nric: NricInput): nric is Extract<NricInput, { noNric: true }> {
  return 'noNric' in nric && nric.noNric === true;
}

export function recordSign(pool: Pool, data: SignInput) {
  return recordMobile(pool, data, data.clientSignId, 'signed', (request, received) => {
    const { name, designation, nric } = data.signer;
    const noNric = hasNoNric(nric);
    const signRequest = request.input('stampStatus', 'pending').input('name', name).input('designation', designation)
      .input('noNric', sql.Bit, noNric).input('nricLast4', noNric ? null : nric.last4)
      .input('idNote', noNric ? nric.idNote : null)
      .input('signatureUrl', uploadUrl(data.signatureUrl)).input('signatureSha256', data.signatureSha256.toLowerCase())
      .input('signedAtDevice', sql.DateTime2, clampSignedAt(data.signedAtDevice, received));
    return update(signRequest, data.signingId, `${mobileFields}, stamp_status = @stampStatus,
      signer_name = @name, signer_designation = @designation, signer_nric_last4 = @nricLast4,
      signer_no_nric = @noNric, signer_id_note = @idNote, signature_url = @signatureUrl,
      signature_sha256 = @signatureSha256, signed_at_device = @signedAtDevice`);
  });
}

export function recordUnable(pool: Pool, data: UnableInput) {
  return recordMobile(pool, data, data.clientId, 'unable', request => {
    const unableRequest = request.input('reason', data.reason).input('note', data.note ?? null);
    return update(unableRequest, data.signingId, `${mobileFields}, unable_reason = @reason, unable_note = @note`);
  });
}

export function setStampResult(pool: Pool, id: string, result: StampResult) {
  return transaction(pool, async tx => {
    const current = await lockRow(tx, id, 'signed');
    if (current.stampStatus !== 'pending' && current.stampStatus !== 'failed') throw badState();
    const stampStatus = result.ok ? 'done' : 'failed';
    const request = tx.request().input('stampStatus', stampStatus);
    const row = result.ok
      ? await update(request.input('signedPhotoId', result.signedPhotoId)
        .input('signedUrl', uploadUrl(result.signedUrl)).input('signedSha256', result.signedSha256.toLowerCase()), id,
      'stamp_status = @stampStatus, signed_photo_id = @signedPhotoId, signed_url = @signedUrl, signed_sha256 = @signedSha256')
      : await update(request, id, 'stamp_status = @stampStatus');
    await logEvent(tx, id, `stamp_${stampStatus}`, 'system');
    return row;
  });
}

/** Records the customer copy: first recipient as the customer email, all recipients, when. */
export function recordSent(pool: Pool, id: string, to: readonly string[], actor: string) {
  return transaction(pool, async tx => {
    const request = tx.request()
      .input('email', sql.NVarChar(255), (to[0] ?? '').slice(0, 255))
      .input('sentTo', sql.NVarChar(800), to.join(', ').slice(0, 800));
    const row = await update(request, id, 'customer_email = @email, sent_to = @sentTo, sent_at = GETDATE()');
    await logEvent(tx, id, 'sent', actor, { to });
    return row;
  });
}
