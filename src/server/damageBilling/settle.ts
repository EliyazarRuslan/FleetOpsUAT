// M4 settle (spec 2026-10-26 §7 Sign & send, Outcome; §10): sign → PDF,
// email + DRAFT Customer Charge, the customer's outcome. Every write checks the
// client's row_version first and runs its DB changes in one transaction under
// UPDLOCK on the assessment row; every state change is audited.
//
// Send order: email first, then ONE transaction (status SENT, sent_to/at, the
// charge, charge_id). A failed email changes nothing. If the commit fails after
// the email went out, it is logged loudly and answered SEND_NOT_RECORDED (500):
// sending again is safe — the charge is guarded on charge_id and created once.
import { sql } from '@/lib/db';
import { canSign } from '@/lib/damageBilling/adjustments';
import type { OutcomeInput, SendSettlementInput } from '@/lib/damageBilling/assessmentSchemas';
import { CHARGE_DISPUTABLE, CHARGE_WAIVABLE, suggestedVehicleStatus } from '@/lib/damageBilling/settlement';
import { logActionAudit } from '@/server/audit';
import { insertCharge } from '@/server/customerCharges';
import { disputeChargeRow, readChargeStatus, waiveChargeRow } from '@/server/customerChargeStatus';
import { getAssessment, MODULE, readExec, requireSchema, TABLE, type Actor, type AssessmentView, type Pool } from './assessments';
import { readHeader, readLines, type AssessmentHeader } from './assessmentRows';
import { conflict, DamageBillingError } from './errors';
import { renderAndStoreSettlement, readSettlementPdf } from './settlementPdf';
import { sendSettlementEmail } from './settleEmail';
import { vehicleIdOf } from './settleRows';
import { inDamageTransaction, isUniqueViolation, type Exec } from './txn';

export const sameVersion = (a: string, b: string): boolean => a.toUpperCase() === b.toUpperCase();

/** Header by id with the client's row_version checked (outside a transaction). */
export async function currentHeader(pool: Pool, id: string, rowVersion: string): Promise<AssessmentHeader> {
  await requireSchema(pool);
  const header = await readHeader(readExec(pool), id);
  if (!header) throw new DamageBillingError('NOT_FOUND', 'Assessment not found');
  if (!sameVersion(header.rowVersion, rowVersion)) throw conflict();
  return header;
}

const audit = (actor: Actor, id: string, summary: string, fieldName?: string, oldValue?: string, newValue?: string) =>
  logActionAudit(actor, { action: 'UPDATE', module: MODULE, recordTable: TABLE, recordId: id, summary, fieldName, oldValue, newValue });

// ---------------------------------------------------------------- sign

/**
 * READY + signable (every line priced, no raise waiting, stored lines match
 * today's rate card) → render the statement from the STORED lines, keep it in
 * the private bucket, stamp signed_by / signed_at / pdf_url. Status stays
 * READY. Signing again (still READY, not sent) replaces the PDF.
 */
export async function signAssessment(pool: Pool, id: string, rowVersion: string, actor: Actor): Promise<AssessmentView> {
  await currentHeader(pool, id, rowVersion);
  const view = await getAssessment(pool, id);
  if (view.status !== 'READY') throw new DamageBillingError('BAD_STATUS', `Only a ready assessment can be signed (this one is ${view.status})`);
  if (!view.canSign || !canSign(view.status, view.recomputed.lines)) {
    throw new DamageBillingError('PRICE_NEEDED', 'Price every line and clear any raise waiting for a manager first');
  }
  if (view.recomputed.outOfDate) throw new DamageBillingError('BAD_STATUS', 'The rate card changed — save the assessment to reprice it first');
  if (view.lines.length === 0 || view.lines.some((l) => l.amount === null)) {
    throw new DamageBillingError('PRICE_NEEDED', 'Price or remove every "price needed" line first');
  }

  const signedAt = new Date();
  const signerName = actor.fullName?.trim() || actor.email;
  const pdfUrl = await renderAndStoreSettlement(id, {
    ref: view.ref, vehicleNumber: view.vehicleNumber, model: view.inputs.vehicle.model, agreementNo: view.agreementNo,
    customerName: view.customerName, customerCode: view.customerCode,
    checkOutAt: view.inputs.checkOutAt, checkInAt: view.inputs.capturedAt, diagramType: view.inputs.diagramType,
    readings: view.inputs.readings, marks: view.inputs.marks, lines: view.lines,
    subtotal: view.subtotal, gstRate: view.gstRate, gstAmount: view.gstAmount, total: view.total,
    photos: view.inputs.photos, signerName, signedAt: signedAt.toISOString(),
  });

  await inDamageTransaction(pool, async (exec) => {
    const locked = await readHeader(exec, id, true);
    if (!locked || !sameVersion(locked.rowVersion, view.rowVersion)) throw conflict();
    if (locked.status !== 'READY') throw new DamageBillingError('BAD_STATUS', `Only a ready assessment can be signed (this one is ${locked.status})`);
    await exec()
      .input('id', sql.NVarChar(100), id)
      .input('user_id', sql.Int, actor.userId)
      .input('signed_at', sql.DateTime2, signedAt)
      .input('pdf_url', sql.NVarChar(500), pdfUrl)
      .input('suggested', sql.NVarChar(50), view.suggestedStatus)
      .query(`
        UPDATE fc_damage_assessments
        SET signed_by_user_id = @user_id, signed_at = @signed_at, pdf_url = @pdf_url, suggested_status = @suggested, updated_at = GETDATE()
        WHERE id = @id`);
  }, 'sign');
  await audit(actor, id, `Signed settlement ${view.ref} as ${signerName} (total ${view.total.toFixed(2)})`, 'signed_at', '', signedAt.toISOString());
  return getAssessment(pool, id);
}

// ---------------------------------------------------------------- send

interface Recorded { chargeId: string; chargeRef: string | null; created: boolean }

/** Status SENT + the DRAFT charge (once — guarded on charge_id) in the caller's transaction. */
async function recordSent(exec: Exec, header: AssessmentHeader, pdfUrl: string, input: SendSettlementInput, actor: Actor): Promise<Recorded> {
  const locked = await readHeader(exec, header.id, true);
  if (!locked) throw new DamageBillingError('NOT_FOUND', 'Assessment not found');
  // A retry after a lost commit (or a racing send) already finished: nothing to add.
  if (locked.status === 'SENT' && locked.chargeId) return { chargeId: locked.chargeId, chargeRef: null, created: false };
  if (locked.status !== 'READY' || locked.pdfUrl !== pdfUrl) throw conflict();

  let charge: { id: string; chargeRef: string | null } = { id: locked.chargeId ?? '', chargeRef: null };
  if (!locked.chargeId) {
    charge = await insertCharge({
      sourceType: 'DAMAGE',
      customerCode: locked.customerCode ?? '',
      customerName: (locked.customerName ?? locked.customerCode ?? '').slice(0, 255),
      category: 'DAMAGE',
      amount: locked.subtotal,
      taxAmount: locked.gstAmount,
      description: `${locked.ref} damage settlement — ${locked.vehicleNumber}`,
      vehicleId: await vehicleIdOf(exec, locked.vehicleNumber),
    }, actor.userId, { request: () => exec() });
  }
  const lines = await readLines(exec, header.id);
  await exec()
    .input('id', sql.NVarChar(100), header.id)
    .input('sent_to', sql.NVarChar(800), [...input.to, ...input.cc].join(', ').slice(0, 800))
    .input('charge_id', sql.NVarChar(100), charge.id)
    .input('suggested', sql.NVarChar(50), suggestedVehicleStatus(lines))
    .query(`
      UPDATE fc_damage_assessments
      SET status = 'SENT', sent_to = @sent_to, sent_at = GETDATE(), charge_id = @charge_id, suggested_status = @suggested, updated_at = GETDATE()
      WHERE id = @id`);
  return { chargeId: charge.id, chargeRef: charge.chargeRef, created: !locked.chargeId };
}

/** charge_ref is a per-day COUNT+1 (not race-proof): retry the whole transaction on a unique violation. */
async function recordSentWithRetry(pool: Pool, header: AssessmentHeader, pdfUrl: string, input: SendSettlementInput, actor: Actor): Promise<Recorded> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await inDamageTransaction(pool, (exec) => recordSent(exec, header, pdfUrl, input, actor), 'send');
    } catch (error) {
      if (!isUniqueViolation(error) || attempt >= 3) throw error;
    }
  }
}

/**
 * READY + signed → email the stored PDF to `to` / `cc`, then record SENT with
 * a DRAFT Customer Charge (source DAMAGE, amount = subtotal, tax = GST).
 * MailAttachmentTooLarge and mail failures propagate before anything changes.
 */
export async function sendSettlement(pool: Pool, id: string, input: SendSettlementInput, actor: Actor): Promise<AssessmentView> {
  const header = await currentHeader(pool, id, input.rowVersion);
  if (header.status !== 'READY') throw new DamageBillingError('BAD_STATUS', `Only a ready, signed assessment can be sent (this one is ${header.status})`);
  if (!header.signedAt || !header.pdfUrl) throw new DamageBillingError('NOT_SIGNED', 'Sign the settlement before sending it');
  if (!header.customerCode) throw new DamageBillingError('NO_CUSTOMER', 'No customer is linked to this agreement, so no charge can be raised');
  const pdf = await readSettlementPdf(id, header.pdfUrl);
  if (!pdf) throw new DamageBillingError('PDF_MISSING', 'The signed PDF is missing — sign the settlement again');

  await sendSettlementEmail({ ref: header.ref, vehicleNumber: header.vehicleNumber, total: header.total }, pdf, input, actor);
  await audit(actor, id, `Emailed settlement ${header.ref} to ${[...input.to, ...input.cc].join(', ')}`, 'SETTLEMENT_SENT', '',
    JSON.stringify({ to: input.to, cc: input.cc }));

  let recorded: Recorded;
  try {
    recorded = await recordSentWithRetry(pool, header, header.pdfUrl, input, actor);
  } catch (error) {
    console.error(`[damage-billing] SETTLEMENT ${header.ref} (${id}) WAS EMAILED BUT NOT RECORDED — status and charge unchanged; send again to record it:`, error);
    throw new DamageBillingError('SEND_NOT_RECORDED', 'The email went out but the charge was not recorded — send it again to finish (the charge is created once)');
  }
  await audit(actor, id, `Sent ${header.ref}: status READY → SENT, charge ${recorded.chargeRef ?? recorded.chargeId}`, 'status', 'READY', 'SENT');
  if (recorded.created) {
    await logActionAudit(actor, {
      action: 'CREATE', module: 'customer-charges', recordTable: 'fc_customer_charges', recordId: recorded.chargeId,
      summary: `Created DAMAGE charge ${recorded.chargeRef ?? recorded.chargeId} for ${header.customerName ?? header.customerCode} — SGD ${header.subtotal.toFixed(2)} + GST ${header.gstAmount.toFixed(2)} (${header.ref})`,
    });
  }
  return getAssessment(pool, id);
}

// ---------------------------------------------------------------- outcome

type ChargeChange = { from: string; to: string } | null;

/** WAIVED waives an open charge; DISPUTED disputes it only when SENT (else the note is enough). */
async function linkCharge(exec: Exec, chargeId: string | null, input: OutcomeInput, actor: Actor, ref: string): Promise<ChargeChange> {
  if (!chargeId || input.outcome === 'ACCEPTED') return null;
  const tx = { request: () => exec() };
  const row = await readChargeStatus(tx, chargeId, true);
  if (!row) return null;
  const reason = `${input.note} (${ref})`.slice(0, 500);
  if (input.outcome === 'WAIVED' && CHARGE_WAIVABLE.includes(row.status)) {
    await waiveChargeRow(tx, chargeId, row, reason, actor.userId);
    return { from: row.status, to: 'WAIVED' };
  }
  if (input.outcome === 'DISPUTED' && CHARGE_DISPUTABLE.includes(row.status)) {
    await disputeChargeRow(tx, chargeId, row, reason);
    return { from: row.status, to: 'DISPUTED' };
  }
  return null;
}

/** SENT → ACCEPTED | DISPUTED (note) | WAIVED (note), with the linked charge kept in step. */
export async function recordOutcome(pool: Pool, id: string, input: OutcomeInput, actor: Actor): Promise<AssessmentView> {
  await requireSchema(pool);
  const done = await inDamageTransaction(pool, async (exec) => {
    const header = await readHeader(exec, id, true);
    if (!header) throw new DamageBillingError('NOT_FOUND', 'Assessment not found');
    if (!sameVersion(header.rowVersion, input.rowVersion)) throw conflict();
    if (header.status !== 'SENT') throw new DamageBillingError('BAD_STATUS', `Record the outcome of a sent settlement only (this one is ${header.status})`);
    const charge = await linkCharge(exec, header.chargeId, input, actor, header.ref);
    await exec()
      .input('id', sql.NVarChar(100), id)
      .input('status', sql.VarChar(16), input.outcome)
      .input('note', sql.NVarChar(1000), input.note || null)
      .query(`UPDATE fc_damage_assessments SET status = @status, outcome_note = @note, updated_at = GETDATE() WHERE id = @id`);
    return { header, charge };
  }, 'outcome');
  const { header, charge } = done;
  await audit(actor, id, `${header.ref}: customer outcome ${input.outcome}${input.note ? ` — ${input.note}` : ''}`, 'status', 'SENT', input.outcome);
  if (charge && header.chargeId) {
    await logActionAudit(actor, {
      action: 'UPDATE', module: 'customer-charges', recordTable: 'fc_customer_charges', recordId: header.chargeId,
      fieldName: 'status', oldValue: charge.from, newValue: charge.to,
      summary: `${charge.to === 'WAIVED' ? 'Waived' : 'Disputed'} charge ${header.chargeId} for ${header.customerCode ?? ''} — SGD ${header.subtotal.toFixed(2)} (${header.ref}: ${input.note})`,
    });
  }
  return getAssessment(pool, id);
}
