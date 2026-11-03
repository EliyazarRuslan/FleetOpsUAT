// Vendor quotation lifecycle (spec §4, §6, §15; plan Task 2.9): draft, submit,
// amend, withdraw, supplementary.
//
// Serialisation: every vendor mutation of a quotation runs under an exclusive
// app lock `vendor-quote:<id>` held for the WHOLE sequence (idempotency +
// revision pre-checks → engine cancel → data transaction → routing), so two
// requests on the same quote can never interleave. A SUPPLEMENTARY quote also
// takes `vendor-quote-job:<jobId>` first (the lock supplementary creation
// uses). Global lock order: see lifecycle.lock.ts.
// Race defence (spec §15 "Race"): amend/withdraw cancel the open approval
// BEFORE touching lines, then one transaction UPDLOCKs the quotation row,
// re-checks state + revision, and writes workshop_jobs last, so an approver can
// never approve lines they did not see. If the change then fails while the
// quote is still PENDING, its approval is restarted best-effort; a crash
// leaves PENDING without an instance for the reconciler (Task 2.12).
// Double submit (spec §15): the Idempotency-Key is stored on the revision row
// (unique per quotation); a replay of the same action returns the current
// state without writing, a key reused for another action is a 409.
// Drafts do not bump the revision, so two tabs saving drafts is last-write-wins
// (acceptable: a draft is private scratch; submit is revision-guarded).
import type { sql } from '@/lib/db';
import type { VendorQuotationDto } from '@/lib/vendorPortal/dto';
import { canVendor } from '@/lib/vendorPortal/quotationState';
import type { QuoteTotals } from '@/lib/vendorPortal/totals';
import { lockQuotationForVendor, type LockedQuotation } from './repository';
import {
  IdempotentReplay, findReplayForQuotation, insertRevision, markSubmitted, markWithdrawn, readExec,
  readQuoteState, readVendorJob, readVendorQuotation, replaceItems, resetJobFromAdditionalQuote, saveDraftJson,
  setJobAdditionalQuote, setJobQuotationPending, txExec, withQuoteLock, type QuoteState,
} from './lifecycle.sql';
import {
  assertSameAction, audit, cancelOpenApproval, currentDto, ensureSchema, restartIfPending, routeForApproval,
  snapshotOf, withTx,
} from './lifecycle.core';
import {
  CLOSED_JOB_STATUSES, MSG, VendorQuoteError, assertQuotationId, draftJson, parseKey, parseLines, parseNote, parseRevision,
  type VendorActor,
} from './lifecycle.input';

export { VendorQuoteError, type VendorActor } from './lifecycle.input';
export { addSupplementary } from './lifecycle.supplementary';

type QuoteAction = 'SUBMIT' | 'AMEND' | 'WITHDRAW';

function guardState(quote: LockedQuotation, action: QuoteAction | 'SAVE_DRAFT', expected: number): void {
  if (!canVendor(action, quote.status.toUpperCase())) throw new VendorQuoteError(MSG.cantChange, 409);
  if (quote.revision !== expected) throw new VendorQuoteError(MSG.changed, 409);
}

/** Under the app lock, before any cancel: replay, ownership, revision and state. */
async function preflight(
  actor: VendorActor, quotationId: number, key: string, action: QuoteAction, expected: number,
): Promise<{ replay: VendorQuotationDto } | { state: QuoteState }> {
  const exec = await readExec();
  const prior = await findReplayForQuotation(exec, actor.vendorId, quotationId, key);
  if (prior) {
    assertSameAction(prior, action);
    return { replay: await currentDto(actor.vendorId, quotationId) };
  }
  const state = await readQuoteState(exec, actor.vendorId, quotationId);
  if (!state) throw new VendorQuoteError(MSG.notFound, 404);
  if (state.revision !== expected) throw new VendorQuoteError(MSG.changed, 409);
  if (!canVendor(action, state.status)) throw new VendorQuoteError(MSG.cantChange, 409);
  return { state };
}

/** UPDLOCK the target quotation row only (lock order: lifecycle.lock.ts). */
async function lockQuote(tx: sql.Transaction, actor: VendorActor, quotationId: number): Promise<LockedQuotation> {
  const quote = await lockQuotationForVendor(tx, actor.vendorId, quotationId);
  if (!quote) throw new VendorQuoteError(MSG.notFound, 404);
  return quote;
}

/**
 * App locks for one quotation: the job lock first when it is SUPPLEMENTARY.
 * kind and workshop_job_id never change, so the unlocked read is safe.
 */
async function withLocksFor<T>(actor: VendorActor, quotationId: number, fn: () => Promise<T>): Promise<T> {
  const scope = await readQuoteState(await readExec(), actor.vendorId, quotationId);
  if (!scope) throw new VendorQuoteError(MSG.notFound, 404);
  const jobId = scope.kind === 'SUPPLEMENTARY' ? scope.workshopJobId : null;
  return withQuoteLock(quotationId, fn, undefined, jobId);
}

async function writeSubmission(
  tx: sql.Transaction,
  args: {
    actor: VendorActor; quotationId: number; action: 'SUBMIT' | 'AMEND';
    expected: number; priced: QuoteTotals; notes: string | null; key: string;
  },
): Promise<{ dto: VendorQuotationDto; quote: LockedQuotation }> {
  const { actor, quotationId, action, expected, priced, notes, key } = args;
  const quote = await lockQuote(tx, actor, quotationId);
  guardState(quote, action, expected);
  const supplementary = quote.kind === 'SUPPLEMENTARY';
  if (supplementary) {
    // Plain read: the job app lock serialises vendor writers (lifecycle.lock.ts).
    const job = await readVendorJob(tx, actor.vendorId, quote.workshopJobId);
    if (!job) throw new VendorQuoteError(MSG.notFound, 404);
    if (CLOSED_JOB_STATUSES.has(job.status)) throw new VendorQuoteError(MSG.jobClosed, 409);
    if (job.quotations.some((q) => q.kind === 'SUPPLEMENTARY' && q.status === 'PENDING' && q.id !== quotationId)) {
      throw new VendorQuoteError(MSG.suppWaiting, 409);
    }
  }

  await replaceItems(tx, quotationId, priced);
  const updated = await markSubmitted(tx, { quotationId, vendorId: actor.vendorId, revision: expected, priced, notes });
  if (updated !== 1) throw new VendorQuoteError(MSG.changed, 409);
  await insertRevision(tx, {
    quotationId, revision: expected + 1, action, snapshot: snapshotOf(priced, notes),
    vendorUserId: actor.vendorUserId, key,
  });
  // Job row last (lifecycle.lock.ts). A supplementary leaves quotation_status alone.
  if (supplementary) await setJobAdditionalQuote(tx, actor.vendorId, quote.workshopJobId);
  else await setJobQuotationPending(tx, actor.vendorId, quote.workshopJobId);
  const dto = await readVendorQuotation(txExec(tx), actor.vendorId, quotationId);
  if (!dto) throw new Error(`quotation ${quotationId} unreadable after ${action}`);
  return { dto, quote };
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

  return withLocksFor(actor, quotationId, async () => {
    const pre = await preflight(actor, quotationId, key, action, expected);
    if ('replay' in pre) return pre.replay;
    const { state } = pre;
    if (action === 'AMEND') await cancelOpenApproval(actor, quotationId, `Amended by vendor ${actor.displayName}`);

    let result: { dto: VendorQuotationDto; quote: LockedQuotation };
    try {
      result = await withTx((tx) => writeSubmission(tx, { actor, quotationId, action, expected, priced, notes, key }));
    } catch (error) {
      if (action === 'AMEND') await restartIfPending(actor.vendorId, quotationId);
      if (error instanceof IdempotentReplay) return currentDto(actor.vendorId, quotationId);
      throw error;
    }

    const { dto, quote } = result;
    await routeForApproval({
      vendorId: actor.vendorId, quotationId, workshopJobId: quote.workshopJobId,
      kind: quote.kind, subtotal: dto.subtotal, initiator: state.initiator,
    });
    audit(action === 'SUBMIT' ? 'VENDOR_QUOTE_SUBMIT' : 'VENDOR_QUOTE_AMEND', actor,
      `Quotation ${quotationId} ${action === 'SUBMIT' ? 'submitted' : 'amended'} (rev ${dto.revision}, subtotal ${dto.subtotal.toFixed(2)})`);
    return dto;
  });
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

  return withLocksFor(actor, quotationId, async () => {
    const pre = await preflight(actor, quotationId, key, 'WITHDRAW', expected);
    if ('replay' in pre) return pre.replay;
    await cancelOpenApproval(actor, quotationId, `Withdrawn by vendor ${actor.displayName}`);

    let dto: VendorQuotationDto;
    try {
      dto = await withTx(async (tx) => {
        const quote = await lockQuote(tx, actor, quotationId);
        guardState(quote, 'WITHDRAW', expected);
        const updated = await markWithdrawn(tx, { quotationId, vendorId: actor.vendorId, revision: expected });
        if (updated !== 1) throw new VendorQuoteError(MSG.changed, 409);
        await insertRevision(tx, {
          quotationId, revision: expected + 1, action: 'WITHDRAW', snapshot: { reason },
          vendorUserId: actor.vendorUserId, key,
        });
        if (quote.kind === 'SUPPLEMENTARY') {
          await resetJobFromAdditionalQuote(tx, actor.vendorId, quote.workshopJobId); // job row last
        }
        const out = await readVendorQuotation(txExec(tx), actor.vendorId, quotationId);
        if (!out) throw new Error(`quotation ${quotationId} unreadable after WITHDRAW`);
        return out;
      });
    } catch (error) {
      await restartIfPending(actor.vendorId, quotationId);
      if (error instanceof IdempotentReplay) return currentDto(actor.vendorId, quotationId);
      throw error;
    }
    audit('VENDOR_QUOTE_WITHDRAW', actor, `Quotation ${quotationId} withdrawn (rev ${dto.revision})`);
    return dto;
  });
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

  return withQuoteLock(quotationId, () =>
    withTx(async (tx) => {
      const quote = await lockQuote(tx, actor, quotationId);
      guardState(quote, 'SAVE_DRAFT', expected);
      const updated = await saveDraftJson(tx, { quotationId, vendorId: actor.vendorId, revision: expected, json });
      if (updated !== 1) throw new VendorQuoteError(MSG.changed, 409);
      return { revision: quote.revision, savedAt: new Date().toISOString() };
    }),
  );
}
