// Supplementary quotation (spec §6.3): a new PENDING quote on a job whose
// ORIGINAL is APPROVED; routed on the job's cumulative approved subtotal.
// Serialised per job by the `vendor-quote-job:<id>` app lock, so the job and
// its quotations are read without row locks; the new quotation is written
// first and the workshop_jobs row last (lock order: lifecycle.lock.ts).
import type { VendorQuotationDto } from '@/lib/vendorPortal/dto';
import { canVendor } from '@/lib/vendorPortal/quotationState';
import {
  IdempotentReplay, findReplayForJob, insertRevision, insertSupplementary, readExec, readVendorJob,
  readVendorQuotation, setJobAdditionalQuote, txExec, withQuoteJobLock, type Exec,
} from './lifecycle.sql';
import { assertSameAction, audit, ensureSchema, routeForApproval, snapshotOf, withTx } from './lifecycle.core';
import { MSG, VendorQuoteError, parseKey, parseLines, parseNote, type VendorActor } from './lifecycle.input';

const CLOSED_JOB = new Set(['COMPLETED', 'CANCELLED']);

/** The quotation a key already created on this job (same action only), or null. */
async function replayOnJob(exec: Exec, vendorId: string, workshopJobId: string, key: string): Promise<VendorQuotationDto | null> {
  const prior = await findReplayForJob(exec, vendorId, workshopJobId, key);
  if (!prior) return null;
  assertSameAction(prior.action, 'SUPPLEMENTARY');
  const dto = await readVendorQuotation(exec, vendorId, prior.quotationId);
  if (!dto) throw new VendorQuoteError(MSG.notFound, 404);
  return dto;
}

type Outcome = { dto: VendorQuotationDto; replay: boolean; initiator: number | null };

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

  return withQuoteJobLock(workshopJobId, async () => {
    let out: Outcome;
    try {
      out = await withTx(async (tx): Promise<Outcome> => {
        const job = await readVendorJob(tx, actor.vendorId, workshopJobId);
        if (!job) throw new VendorQuoteError('Job not found', 404);
        const replay = await replayOnJob(txExec(tx), actor.vendorId, workshopJobId, key);
        if (replay) return { dto: replay, replay: true, initiator: null };
        if (CLOSED_JOB.has(job.status)) throw new VendorQuoteError('This job is already closed', 409);
        const original = job.quotations.find((q) => q.kind === 'ORIGINAL' && canVendor('ADD_SUPPLEMENTARY', q.status));
        if (!original) throw new VendorQuoteError('A supplementary quote needs an approved quote first', 409);
        if (job.quotations.some((q) => q.kind === 'SUPPLEMENTARY' && q.status === 'PENDING')) {
          throw new VendorQuoteError(MSG.suppWaiting, 409);
        }

        const quotationId = await insertSupplementary(tx, {
          job, vendorId: actor.vendorId, releasedBy: original.releasedBy, priced, notes,
        });
        await insertRevision(tx, {
          quotationId, revision: 1, action: 'SUPPLEMENTARY', snapshot: snapshotOf(priced, notes),
          vendorUserId: actor.vendorUserId, key,
        });
        await setJobAdditionalQuote(tx, actor.vendorId, job.id); // job row last
        const dto = await readVendorQuotation(txExec(tx), actor.vendorId, quotationId);
        if (!dto) throw new Error(`quotation ${quotationId} unreadable after SUPPLEMENTARY`);
        return { dto, replay: false, initiator: original.releasedBy ?? job.createdBy };
      });
    } catch (error) {
      if (!(error instanceof IdempotentReplay)) throw error;
      const replay = await replayOnJob(await readExec(), actor.vendorId, workshopJobId, key);
      if (!replay) throw error;
      return replay;
    }

    if (out.replay) return out.dto;
    await routeForApproval({
      vendorId: actor.vendorId, quotationId: out.dto.id, workshopJobId,
      kind: 'SUPPLEMENTARY', subtotal: out.dto.subtotal, initiator: out.initiator,
    });
    audit('VENDOR_QUOTE_SUPPLEMENTARY', actor,
      `Supplementary quotation ${out.dto.id} on job ${workshopJobId} (subtotal ${out.dto.subtotal.toFixed(2)})`);
    return out.dto;
  });
}
