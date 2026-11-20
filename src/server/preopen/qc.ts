// QC sign-off and fail (spec 2026-11-02 §6, plan Task 3.11), copied from
// damage billing's signAssessment:
//   PASS 1. precheck outside the transaction: schema, the detail view, row
//           version, qcSignState(...).ok (else BAD_STATUS with the reason);
//        2. render + store the QC Log Summary in the private `preopen-qc`
//           bucket OUTSIDE the transaction (a later conflict leaves an orphan
//           PDF, which is acceptable);
//        3. inPreopenTransaction: the check row WITH (UPDLOCK, HOLDLOCK),
//           version + status re-checked, the actions read under the lock
//           (lock order check → actions) and the sign state re-checked, then
//           QC_PASSED + signer + PDF url + suggested 'Available', then the
//           QC_PASS event (note = the typed signature name);
//        4. the fresh view on the caller's (write) pool.
//   FAIL  one transaction: locked check, version + READY_FOR_QC, the QC
//         actions inserted OPEN (source QC), verification cleared on every
//         action, QC_FAILED + qc_note, the QC_FAIL event. The next action
//         write moves the check to IN_PREP (statusAfterActions).
// Owner decision Q5 (separation of duties): verifyAction already refuses the
// doer; PASS re-asserts it on the locked actions (defence in depth), so the
// signed PDF's "verified by someone else" statement always holds.
import { randomUUID } from 'node:crypto';
import { sql } from '@/lib/db';
import { qcFailSchema, qcPassSchema, type QcFailInput, type QcPassInput } from '@/lib/preopen/actionSchemas';
import { qcSignState, type LifecycleAction } from '@/lib/preopen/lifecycle';
import { parse, SELF_VERIFY_MESSAGE, type ActionActor } from './actions';
import { getCheckDetail, type PreopenCheckDetail } from './detail';
import { conflict, PreopenError } from './errors';
import { recordPreopenEvent } from './events';
import { renderAndStoreQc } from './qcPdfStore';
import { readActions, readHeader, sameVersion, type PreopenActionRow, type PreopenCheckHeader } from './rows';
import { hasPreopenQcSchema } from './schema';
import { inPreopenTransaction, type Exec } from './txn';

type Pool = { request: () => sql.Request };

/** The caller as QC Lead: the typed signature is their name (else email). */
export interface QcActor extends ActionActor {
  email: string;
  fullName?: string | null;
}

export const signerNameOf = (actor: QcActor): string => actor.fullName?.trim() || actor.email;

async function requireSchema(pool: Pool): Promise<void> {
  if (!(await hasPreopenQcSchema(pool))) throw new PreopenError('NOT_READY', 'Pre-open QC is not set up on this database yet');
}

type SignableCheck = Pick<PreopenCheckHeader, 'status' | 'rowVersion'>;

/** Version, then the lifecycle sign state (READY_FOR_QC, every done / waived action verified). */
function assertSignable(check: SignableCheck, actions: readonly LifecycleAction[], rowVersion: string): void {
  if (!sameVersion(check.rowVersion, rowVersion)) throw conflict();
  const state = qcSignState(check.status, actions);
  if (!state.ok) throw new PreopenError('BAD_STATUS', state.reason);
}

/** Q5: no action may carry its own doer as verifier. */
function assertSeparateVerifiers(actions: readonly Pick<PreopenActionRow, 'doneBy' | 'verifiedBy'>[]): void {
  if (actions.some((a) => a.doneBy !== null && a.verifiedBy !== null && a.doneBy === a.verifiedBy)) {
    throw new PreopenError('SELF_VERIFY', SELF_VERIFY_MESSAGE);
  }
}

interface Signature { userId: number; name: string; pdfUrl: string }

/**
 * qc_signed_at is the database clock (GETDATE()), like rental_events.created_at
 * and consumed_at that the hand-over guard compares it with — an app server on
 * another time zone or a drifting clock cannot make a pass read used, or a used
 * one read valid. The time printed on the QC Log PDF is the app's, taken just
 * before the render; the two differ by the render time only.
 */
async function writePass(exec: Exec, header: PreopenCheckHeader, sig: Signature): Promise<void> {
  await exec()
    .input('id', sql.NVarChar(100), header.id)
    .input('user_id', sql.Int, sig.userId)
    .input('pdf_url', sql.NVarChar(500), sig.pdfUrl)
    .query(`
      UPDATE fc_preopen_checks
      SET status = 'QC_PASSED', qc_signed_by_user_id = @user_id, qc_signed_at = GETDATE(), qc_pdf_url = @pdf_url,
          suggested_status = 'Available', updated_at = GETDATE()
      WHERE id = @id`);
  await recordPreopenEvent(exec, {
    checkId: header.id, plate: header.vehicleNumber, kind: 'QC_PASS', from: header.status, to: 'QC_PASSED', note: sig.name,
  }, { userId: sig.userId });
}

/** Sign the check off as Ready for Delivery (typed signature, QC Log PDF). */
export async function signQc(pool: Pool, id: string, input: QcPassInput, actor: QcActor): Promise<PreopenCheckDetail> {
  const data = parse(qcPassSchema, input);
  await requireSchema(pool);
  const detail = await getCheckDetail(pool, id);
  assertSignable(detail, detail.actions, data.rowVersion);
  assertSeparateVerifiers(detail.actions);

  const signedAt = new Date();
  const name = signerNameOf(actor);
  const pdfUrl = await renderAndStoreQc(id, { detail, signer: { name, signedAt: signedAt.toISOString() } });

  await inPreopenTransaction(async (exec) => {
    const header = await readHeader(exec, id, true);
    if (!header) throw new PreopenError('NOT_FOUND', 'Pre-open check not found');
    const actions = await readActions(exec, id);
    assertSignable(header, actions, detail.rowVersion);
    assertSeparateVerifiers(actions);
    await writePass(exec, header, { userId: actor.userId, name, pdfUrl });
  }, 'qc-pass');
  return getCheckDetail(pool, id);
}

// ---------------------------------------------------------------- fail

function assertFailable(header: PreopenCheckHeader | null, rowVersion: string): PreopenCheckHeader {
  if (!header) throw new PreopenError('NOT_FOUND', 'Pre-open check not found');
  if (!sameVersion(header.rowVersion, rowVersion)) throw conflict();
  if (header.status !== 'READY_FOR_QC') throw new PreopenError('BAD_STATUS', 'Only a check that is ready for QC can be failed');
  return header;
}

async function insertQcActions(exec: Exec, id: string, existing: readonly PreopenActionRow[], data: QcFailInput, userId: number): Promise<void> {
  const base = existing.length === 0 ? 0 : Math.max(...existing.map((a) => a.sort)) + 1;
  for (const [i, action] of data.actions.entries()) {
    await exec()
      .input('id', sql.NVarChar(100), randomUUID())
      .input('check_id', sql.NVarChar(100), id)
      .input('source', sql.VarChar(10), 'QC')
      .input('category', sql.VarChar(16), action.category)
      .input('label', sql.NVarChar(300), action.label)
      .input('sort', sql.Int, base + i)
      .input('created_by', sql.Int, userId)
      .query(`
        INSERT INTO fc_preopen_actions (id, check_id, source, category, label, status, sort, created_by_user_id)
        VALUES (@id, @check_id, @source, @category, @label, 'OPEN', @sort, @created_by)`);
  }
}

/** QC fails the check: the note plus 1–20 QC actions go back to prep; every verification is cleared. */
export async function failQc(pool: Pool, id: string, input: QcFailInput, actor: QcActor): Promise<PreopenCheckDetail> {
  const data = parse(qcFailSchema, input);
  await requireSchema(pool);
  assertFailable(await readHeader(() => pool.request(), id), data.rowVersion);
  await inPreopenTransaction(async (exec) => {
    const header = assertFailable(await readHeader(exec, id, true), data.rowVersion);
    await insertQcActions(exec, id, await readActions(exec, id), data, actor.userId);
    await exec()
      .input('check_id', sql.NVarChar(100), id)
      .query(`
        UPDATE fc_preopen_actions SET verified_by_user_id = NULL, verified_at = NULL, updated_at = GETDATE()
        WHERE check_id = @check_id`);
    await exec()
      .input('id', sql.NVarChar(100), id)
      .input('note', sql.NVarChar(1000), data.note)
      .query(`UPDATE fc_preopen_checks SET status = 'QC_FAILED', qc_note = @note, updated_at = GETDATE() WHERE id = @id`);
    await recordPreopenEvent(exec, {
      checkId: id, plate: header.vehicleNumber, kind: 'QC_FAIL', from: header.status, to: 'QC_FAILED', note: data.note,
    }, { userId: actor.userId });
  }, 'qc-fail');
  return getCheckDetail(pool, id);
}
