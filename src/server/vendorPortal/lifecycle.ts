// Vendor quotation lifecycle (spec §4, §6, §15; plan Task 2.9): draft, submit,
// amend, withdraw, supplementary.
//
// Race defence (spec §15 "Race"): amend/withdraw cancel the open approval
// BEFORE touching lines, then one transaction locks the quotation (UPDLOCK)
// and re-checks state + revision, so an approver can never approve lines they
// did not see. A crash between the steps leaves PENDING without an instance;
// the reconciler (Task 2.12) restarts it.
// Double submit (spec §15): the Idempotency-Key is stored on the revision row
// (unique per quotation) and re-checked under the lock — a replay returns the
// current state without writing.
// Drafts do not bump the revision, so two tabs saving drafts is last-write-wins
// (acceptable: a draft is private scratch; submit is revision-guarded).
import { getPool, sql } from '@/lib/db';
import type { VendorQuotationDto } from '@/lib/vendorPortal/dto';
import { canVendor } from '@/lib/vendorPortal/quotationState';
import { approvalProcessFor } from '@/lib/vendorPortal/routing';
import type { QuoteTotals } from '@/lib/vendorPortal/totals';
import * as engine from '@/server/workflow/engine';
import { auditVendor, type VendorAuditEvent } from './audit';
import { approvedSubtotalOnJob, lockQuotationForVendor, type LockedQuotation } from './repository';
import { hasVendorPortalSchema } from './schema';
import {
  IdempotentReplay, findReplayForJob, findReplayForQuotation, insertRevision, insertSupplementary, jobCreator,
  lockVendorJob, markSubmitted, markWithdrawn, readExec, readQuotationStatus, readVendorQuotation, replaceItems,
  resetJobFromAdditionalQuote, saveDraftJson, txExec,
} from './lifecycle.sql';

import {
  MSG, VendorQuoteError, assertQuotationId, draftJson, parseKey, parseLines, parseNote, parseRevision,
  type VendorActor,
} from './lifecycle.input';

export { VendorQuoteError, type VendorActor } from './lifecycle.input';

async function ensureSchema(): Promise<void> {
  if (!(await hasVendorPortalSchema(await getPool()))) {
    throw new VendorQuoteError('Vendor portal is not available', 503);
  }
}

async function withTx<T>(work: (tx: sql.Transaction) => Promise<T>): Promise<T> {
  const tx = new sql.Transaction(await getPool());
  await tx.begin();
  try {
    const out = await work(tx);
    await tx.commit();
    return out;
  } catch (error) {
    await tx.rollback().catch((e) => console.error('[vendor-portal] lifecycle rollback failed:', e));
    throw error;
  }
}

async function currentDto(vendorId: string, quotationId: number): Promise<VendorQuotationDto> {
  const dto = await readVendorQuotation(await readExec(), vendorId, quotationId);
  if (!dto) throw new VendorQuoteError(MSG.notFound, 404);
  return dto;
}

/** Spec §15: cancel the open approval before any line write. */
async function cancelOpenApproval(actor: VendorActor, quotationId: number, reason: string): Promise<void> {
  const res = await engine.cancelForObject({ objectType: 'QUOTATION', objectId: String(quotationId), reason });
  if (!res.success) throw new VendorQuoteError(MSG.approval, 503);
  if (res.data != null) return;
  // Nothing open: decided just now, or PENDING without an instance (reconciler case).
  const status = await readQuotationStatus(await readExec(), actor.vendorId, quotationId);
  if (status === 'APPROVED' || status === 'REJECTED') throw new VendorQuoteError(MSG.decided, 409);
}

/** Post-commit: start the approval. Never throws — the reconciler retries. */
async function routeForApproval(args: {
  vendorId: string; quotationId: number; workshopJobId: string;
  kind: 'ORIGINAL' | 'SUPPLEMENTARY'; subtotal: number; initiator: number | null;
}): Promise<void> {
  if (args.initiator == null) {
    console.error('[vendor-portal] no initiator for quotation', args.quotationId);
    return;
  }
  try {
    const approved = await approvedSubtotalOnJob(args.vendorId, args.workshopJobId);
    const processKey = approvalProcessFor({ subtotal: args.subtotal, approvedSubtotalOnJob: approved, kind: args.kind });
    const res = await engine.startInstance({
      objectType: 'QUOTATION', objectId: String(args.quotationId), processKey, initiatedBy: args.initiator,
    });
    if (!res.success) console.error('[vendor-portal] approval start failed for quotation', args.quotationId, res.error);
  } catch (error) {
    console.error('[vendor-portal] approval start failed for quotation', args.quotationId, error);
  }
}

function audit(event: VendorAuditEvent, actor: VendorActor, summary: string): void {
  auditVendor(event, { id: actor.vendorUserId, username: actor.displayName, displayName: actor.displayName }, summary)
    .catch((e) => console.error('[vendor-portal] audit failed:', e));
}

const snapshotOf = (priced: QuoteTotals, notes: string | null) => ({
  lines: priced.lines.map(({ itemType, description, quantity, unitPrice, totalPrice }) => ({
    itemType, description, quantity, unitPrice, totalPrice,
  })),
  subtotal: priced.subtotal,
  taxAmount: priced.taxAmount,
  totalAmount: priced.totalAmount,
  notes,
});

type TxResult = { dto: VendorQuotationDto; quote: LockedQuotation; initiator: number | null; replay: boolean };

async function lockGuarded(
  tx: sql.Transaction, actor: VendorActor, quotationId: number, key: string | null,
): Promise<{ quote: LockedQuotation; replay: VendorQuotationDto | null }> {
  const quote = await lockQuotationForVendor(tx, actor.vendorId, quotationId);
  if (!quote) throw new VendorQuoteError(MSG.notFound, 404);
  // Re-check under the lock: a concurrent duplicate that won the race is visible now.
  if (key && (await findReplayForQuotation(txExec(tx), actor.vendorId, quotationId, key))) {
    return { quote, replay: await readVendorQuotation(txExec(tx), actor.vendorId, quotationId) };
  }
  return { quote, replay: null };
}

function guardState(quote: LockedQuotation, action: 'SUBMIT' | 'AMEND' | 'WITHDRAW' | 'SAVE_DRAFT', expected: number): void {
  if (!canVendor(action, quote.status.toUpperCase())) throw new VendorQuoteError(MSG.cantChange, 409);
  if (quote.revision !== expected) throw new VendorQuoteError(MSG.changed, 409);
}

async function submitOrAmend(
  action: 'SUBMIT' | 'AMEND',
  actor: VendorActor,
  quotationId: number,
  input: { lines: unknown; expectedRevision: number; idempotencyKey: string; notes?: string },
): Promise<VendorQuotationDto> {
  const priced = parseLines(input.lines);
  const key = parseKey(input.idempotencyKey);
  const expected = parseRevision(input.expectedRevision);
  const notes = parseNote(input.notes, 'Notes');
  assertQuotationId(quotationId);
  await ensureSchema();

  if (await findReplayForQuotation(await readExec(), actor.vendorId, quotationId, key)) {
    return currentDto(actor.vendorId, quotationId);
  }
  if (action === 'AMEND') await cancelOpenApproval(actor, quotationId, `Amended by vendor ${actor.displayName}`);

  let result: TxResult;
  try {
    result = await withTx(async (tx): Promise<TxResult> => {
      const { quote, replay } = await lockGuarded(tx, actor, quotationId, key);
      const initiator = quote.releasedBy ?? (await jobCreator(txExec(tx), actor.vendorId, quote.workshopJobId));
      if (replay) return { dto: replay, quote, initiator, replay: true };
      guardState(quote, action, expected);

      await replaceItems(tx, quotationId, priced);
      const updated = await markSubmitted(tx, { quotationId, vendorId: actor.vendorId, revision: expected, priced, notes });
      if (updated !== 1) throw new VendorQuoteError(MSG.changed, 409);
      await insertRevision(tx, {
        quotationId, revision: expected + 1, action, snapshot: snapshotOf(priced, notes),
        vendorUserId: actor.vendorUserId, key,
      });
      const dto = await readVendorQuotation(txExec(tx), actor.vendorId, quotationId);
      if (!dto) throw new Error(`quotation ${quotationId} unreadable after ${action}`);
      return { dto, quote, initiator, replay: false };
    });
  } catch (error) {
    if (error instanceof IdempotentReplay) return currentDto(actor.vendorId, quotationId);
    throw error;
  }

  const { dto, quote, initiator, replay } = result;
  // A replayed AMEND may have just cancelled the winner's fresh instance: restart it.
  if (!replay || (action === 'AMEND' && dto.status.toUpperCase() === 'PENDING')) {
    await routeForApproval({
      vendorId: actor.vendorId, quotationId, workshopJobId: quote.workshopJobId,
      kind: quote.kind, subtotal: dto.subtotal, initiator,
    });
  }
  if (!replay) {
    audit(action === 'SUBMIT' ? 'VENDOR_QUOTE_SUBMIT' : 'VENDOR_QUOTE_AMEND', actor,
      `Quotation ${quotationId} ${action === 'SUBMIT' ? 'submitted' : 'amended'} (rev ${dto.revision}, subtotal ${dto.subtotal.toFixed(2)})`);
  }
  return dto;
}

export function submitQuote(
  actor: VendorActor,
  quotationId: number,
  input: { lines: unknown; expectedRevision: number; idempotencyKey: string; notes?: string },
): Promise<VendorQuotationDto> {
  return submitOrAmend('SUBMIT', actor, quotationId, input);
}

export function amendQuote(
  actor: VendorActor,
  quotationId: number,
  input: { lines: unknown; expectedRevision: number; idempotencyKey: string; notes?: string },
): Promise<VendorQuotationDto> {
  return submitOrAmend('AMEND', actor, quotationId, input);
}

export async function withdrawQuote(
  actor: VendorActor,
  quotationId: number,
  input: { expectedRevision: number; idempotencyKey: string; reason?: string },
): Promise<VendorQuotationDto> {
  const key = parseKey(input.idempotencyKey);
  const expected = parseRevision(input.expectedRevision);
  const reason = parseNote(input.reason, 'Reason');
  assertQuotationId(quotationId);
  await ensureSchema();

  if (await findReplayForQuotation(await readExec(), actor.vendorId, quotationId, key)) {
    return currentDto(actor.vendorId, quotationId);
  }
  await cancelOpenApproval(actor, quotationId, `Withdrawn by vendor ${actor.displayName}`);

  let out: { dto: VendorQuotationDto; replay: boolean };
  try {
    out = await withTx(async (tx) => {
      const { quote, replay } = await lockGuarded(tx, actor, quotationId, key);
      if (replay) return { dto: replay, replay: true };
      guardState(quote, 'WITHDRAW', expected);

      const updated = await markWithdrawn(tx, { quotationId, vendorId: actor.vendorId, revision: expected });
      if (updated !== 1) throw new VendorQuoteError(MSG.changed, 409);
      await insertRevision(tx, {
        quotationId, revision: expected + 1, action: 'WITHDRAW', snapshot: { reason },
        vendorUserId: actor.vendorUserId, key,
      });
      if (quote.kind === 'SUPPLEMENTARY') await resetJobFromAdditionalQuote(tx, actor.vendorId, quote.workshopJobId);
      const dto = await readVendorQuotation(txExec(tx), actor.vendorId, quotationId);
      if (!dto) throw new Error(`quotation ${quotationId} unreadable after WITHDRAW`);
      return { dto, replay: false };
    });
  } catch (error) {
    if (error instanceof IdempotentReplay) return currentDto(actor.vendorId, quotationId);
    throw error;
  }
  if (!out.replay) audit('VENDOR_QUOTE_WITHDRAW', actor, `Quotation ${quotationId} withdrawn (rev ${out.dto.revision})`);
  return out.dto;
}

export async function saveDraft(
  actor: VendorActor,
  quotationId: number,
  input: { lines: unknown; expectedRevision: number },
): Promise<{ revision: number; savedAt: string }> {
  const expected = parseRevision(input.expectedRevision);
  const json = draftJson(input.lines);
  assertQuotationId(quotationId);
  await ensureSchema();

  return withTx(async (tx) => {
    const { quote } = await lockGuarded(tx, actor, quotationId, null);
    guardState(quote, 'SAVE_DRAFT', expected);
    const updated = await saveDraftJson(tx, { quotationId, vendorId: actor.vendorId, revision: expected, json });
    if (updated !== 1) throw new VendorQuoteError(MSG.changed, 409);
    return { revision: quote.revision, savedAt: new Date().toISOString() };
  });
}

const CLOSED_JOB = new Set(['COMPLETED', 'CANCELLED']);

export async function addSupplementary(
  actor: VendorActor,
  workshopJobId: string,
  input: { lines: unknown; idempotencyKey: string; notes?: string },
): Promise<VendorQuotationDto> {
  const priced = parseLines(input.lines);
  const key = parseKey(input.idempotencyKey);
  const notes = parseNote(input.notes, 'Notes');
  if (typeof workshopJobId !== 'string' || workshopJobId.trim() === '' || workshopJobId.length > 100) {
    throw new VendorQuoteError('Job not found', 404);
  }
  await ensureSchema();

  const out = await withTx(async (tx) => {
    const job = await lockVendorJob(tx, actor.vendorId, workshopJobId);
    if (!job) throw new VendorQuoteError('Job not found', 404);
    // Serialised by the job lock: a retried request finds the first one's revision row.
    const replayId = await findReplayForJob(txExec(tx), actor.vendorId, workshopJobId, key);
    if (replayId != null) {
      const dto = await readVendorQuotation(txExec(tx), actor.vendorId, replayId);
      if (!dto) throw new VendorQuoteError(MSG.notFound, 404);
      return { dto, replay: true, initiator: null };
    }
    if (CLOSED_JOB.has(job.status)) throw new VendorQuoteError('This job is already closed', 409);
    const original = job.quotations.find((q) => q.kind === 'ORIGINAL' && canVendor('ADD_SUPPLEMENTARY', q.status));
    if (!original) throw new VendorQuoteError('A supplementary quote needs an approved quote first', 409);
    if (job.quotations.some((q) => q.kind === 'SUPPLEMENTARY' && q.status === 'PENDING')) {
      throw new VendorQuoteError('A supplementary quote is already waiting', 409);
    }

    const quotationId = await insertSupplementary(tx, {
      job, vendorId: actor.vendorId, releasedBy: original.releasedBy, priced, notes,
    });
    await insertRevision(tx, {
      quotationId, revision: 1, action: 'SUPPLEMENTARY', snapshot: snapshotOf(priced, notes),
      vendorUserId: actor.vendorUserId, key,
    });
    const dto = await readVendorQuotation(txExec(tx), actor.vendorId, quotationId);
    if (!dto) throw new Error(`quotation ${quotationId} unreadable after SUPPLEMENTARY`);
    return { dto, replay: false, initiator: original.releasedBy ?? job.createdBy };
  });

  if (out.replay) return out.dto;
  await routeForApproval({
    vendorId: actor.vendorId, quotationId: out.dto.id, workshopJobId,
    kind: 'SUPPLEMENTARY', subtotal: out.dto.subtotal, initiator: out.initiator,
  });
  audit('VENDOR_QUOTE_SUPPLEMENTARY', actor,
    `Supplementary quotation ${out.dto.id} on job ${workshopJobId} (subtotal ${out.dto.subtotal.toFixed(2)})`);
  return out.dto;
}
