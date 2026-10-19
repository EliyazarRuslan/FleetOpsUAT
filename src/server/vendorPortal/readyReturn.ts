// Vendor "Ready to Return" + estimated ready date (spec §4, §15; plan Task 2.11).
//
// markReadyToReturn runs under the job app lock `vendor-quote-job:<id>` (the
// lock supplementary creation takes, so no supplementary can turn PENDING
// mid-way), then one transaction in the global lock order
// (lifecycle.lock.ts): the APPROVED ORIGINAL quotation row (UPDLOCK) → the
// READY_RETURN revision row → workshop_jobs → fc_detailing_jobs last.
// The planner write mirrors the web PATCH Ready-To-Return path
// (src/app/api/detailing/route.ts): ready_return_at stamp + lane-rank move.
// That path changes no vehicle status (no changeVehicleStatus — see
// docs/fleet-cascade-map.md) and writes no job-history row, so neither does
// this one. Events and audit fire only after commit, best-effort.
import type { sql } from '@/lib/db';
import type { VendorQuotationDto } from '@/lib/vendorPortal/dto';
import { canVendor } from '@/lib/vendorPortal/quotationState';
import { addDaysIso, isIsoDateString, todaySg } from '@/lib/sgTime';
import { pushJobUpdated, pushWorkshopReadyReturn } from '@/server/events';
import { lockQuotationForVendor } from './repository';
import {
  IdempotentReplay, findReplayForJob, insertRevision, readExec, readVendorJob, readVendorQuotation, txExec,
  withQuoteJobLock, withQuoteLock,
} from './lifecycle.sql';
import { assertSameAction, audit, ensureSchema, withTx } from './lifecycle.core';
import { MSG, VendorQuoteError, assertQuotationId, bad, parseKey, parseNote, parseRevision, type VendorActor } from './lifecycle.input';
import { completeWorkshopJob, markDetailingReadyReturn, readReadyReturnScope, writeEstimatedReady } from './readyReturn.sql';

export const READY_MSG = {
  jobNotFound: 'Job not found',
  approvedFirst: 'The quote must be approved first',
  suppWaiting: 'A supplementary quote is still waiting for approval',
  alreadyReady: 'Already marked ready',
  closed: 'This job is already closed',
  readyDate: 'Pick a date from today up to 90 days ahead',
  readyDateQuote: 'Only an approved quote can carry a ready date',
} as const;

const MAX_READY_DAYS = 90;

/** 'yyyy-MM-dd' within today..today+90 (SGT), or null to clear. */
export function parseReadyDate(value: unknown, now: Date = new Date()): string | null {
  if (value == null) return null;
  if (typeof value !== 'string' || !isIsoDateString(value)) throw bad(READY_MSG.readyDate);
  const today = todaySg(now);
  if (value < today || value > addDaysIso(today, MAX_READY_DAYS)) throw bad(READY_MSG.readyDate);
  return value;
}

function assertJobId(workshopJobId: unknown): asserts workshopJobId is string {
  if (typeof workshopJobId !== 'string' || workshopJobId.trim() === '' || workshopJobId.length > 100) {
    throw new VendorQuoteError(READY_MSG.jobNotFound, 404);
  }
}

export interface ReadyReturnResult { status: 'READY_RETURN'; at: string }

type Outcome =
  | { replay: true; at: string }
  | {
    replay: false; at: string; quotationId: number; detailingJobId: string | null;
    detailingMoved: boolean; vehicleNumber: string | null; vendorName: string;
  };

async function replayAt(vendorId: string, workshopJobId: string): Promise<string> {
  const scope = await readReadyReturnScope(await readExec(), vendorId, workshopJobId);
  if (!scope) throw new VendorQuoteError(READY_MSG.jobNotFound, 404);
  return scope.completedAt ?? new Date().toISOString();
}

async function writeReadyReturn(
  tx: sql.Transaction,
  actor: VendorActor,
  workshopJobId: string,
  input: { key: string; note: string | null; readyDate: string | null },
): Promise<Outcome> {
  const job = await readVendorJob(tx, actor.vendorId, workshopJobId);
  if (!job) throw new VendorQuoteError(READY_MSG.jobNotFound, 404);
  const prior = await findReplayForJob(txExec(tx), actor.vendorId, workshopJobId, input.key);
  if (prior) {
    assertSameAction(prior.action, 'READY_RETURN');
    return { replay: true, at: await replayAt(actor.vendorId, workshopJobId) };
  }
  if (job.status === 'COMPLETED') throw new VendorQuoteError(READY_MSG.alreadyReady, 409);
  if (job.status === 'CANCELLED') throw new VendorQuoteError(READY_MSG.closed, 409);
  const original = job.quotations.find((q) => q.kind === 'ORIGINAL' && canVendor('READY_RETURN', q.status));
  if (!original) throw new VendorQuoteError(READY_MSG.approvedFirst, 409);
  if (job.quotations.some((q) => q.kind === 'SUPPLEMENTARY' && q.status === 'PENDING')) {
    throw new VendorQuoteError(READY_MSG.suppWaiting, 409);
  }

  // 1. quotation row
  const quote = await lockQuotationForVendor(tx, actor.vendorId, original.id);
  if (!quote || !canVendor('READY_RETURN', quote.status.toUpperCase())) {
    throw new VendorQuoteError(READY_MSG.approvedFirst, 409);
  }
  await insertRevision(tx, {
    quotationId: quote.id, revision: quote.revision, action: 'READY_RETURN', snapshot: { note: input.note },
    vendorUserId: actor.vendorUserId, key: input.key,
  });
  if (input.readyDate) {
    await writeEstimatedReady(tx, { quotationId: quote.id, vendorId: actor.vendorId, revision: null, date: input.readyDate });
  }
  const scope = await readReadyReturnScope(txExec(tx), actor.vendorId, workshopJobId);
  if (!scope) throw new VendorQuoteError(READY_MSG.jobNotFound, 404);

  // 2. workshop_jobs row
  const at = await completeWorkshopJob(tx, actor.vendorId, workshopJobId);
  if (!at) throw new VendorQuoteError(READY_MSG.alreadyReady, 409);

  // 3. fc_detailing_jobs last
  const moved = scope.detailingJobId ? await markDetailingReadyReturn(tx, scope.detailingJobId) : null;
  if (scope.detailingJobId && !moved) {
    console.error(`[vendor-portal] ready-return: planner job ${scope.detailingJobId} not in WORKSHOP — left unchanged (workshop job ${workshopJobId} completed)`);
  }
  return {
    replay: false, at, quotationId: quote.id, detailingJobId: scope.detailingJobId, detailingMoved: moved != null,
    vehicleNumber: moved?.vehicleNumber ?? job.vehicleNumber, vendorName: scope.vendorName || actor.displayName,
  };
}

/** Post-commit side effects. Never throws. */
function announce(actor: VendorActor, workshopJobId: string, out: Extract<Outcome, { replay: false }>): void {
  try {
    if (out.detailingJobId && out.detailingMoved) pushJobUpdated({ id: out.detailingJobId });
    pushWorkshopReadyReturn({ detailingJobId: out.detailingJobId, vehicleNumber: out.vehicleNumber, vendorName: out.vendorName });
  } catch (error) {
    console.error('[vendor-portal] ready-return events failed:', error);
  }
  audit('VENDOR_READY_RETURN', actor,
    `Workshop job ${workshopJobId} marked ready to return (quotation ${out.quotationId}${out.detailingMoved ? '' : ', planner job unchanged'})`);
}

export async function markReadyToReturn(
  actor: VendorActor,
  workshopJobId: string,
  input: { idempotencyKey: string; note?: string; estimatedReadyAt?: string | null },
): Promise<ReadyReturnResult> {
  assertJobId(workshopJobId);
  const key = parseKey(input.idempotencyKey);
  const note = parseNote(input.note, 'Note');
  const readyDate = parseReadyDate(input.estimatedReadyAt);
  await ensureSchema();

  return withQuoteJobLock(workshopJobId, async () => {
    let out: Outcome;
    try {
      out = await withTx((tx) => writeReadyReturn(tx, actor, workshopJobId, { key, note, readyDate }));
    } catch (error) {
      if (!(error instanceof IdempotentReplay)) throw error;
      return { status: 'READY_RETURN', at: await replayAt(actor.vendorId, workshopJobId) };
    }
    if (!out.replay) announce(actor, workshopJobId, out);
    return { status: 'READY_RETURN', at: out.at };
  });
}

/** Vendor's estimated ready date on an APPROVED ORIGINAL; revision-guarded, no revision bump. */
export async function setEstimatedReadyAt(
  actor: VendorActor,
  quotationId: number,
  input: { estimatedReadyAt: string | null; expectedRevision: number },
): Promise<VendorQuotationDto> {
  assertQuotationId(quotationId);
  const expected = parseRevision(input.expectedRevision);
  const date = parseReadyDate(input.estimatedReadyAt);
  await ensureSchema();

  // ORIGINAL only, so the quote lock alone is the right scope (lifecycle.lock.ts).
  const dto = await withQuoteLock(quotationId, () =>
    withTx(async (tx) => {
      const quote = await lockQuotationForVendor(tx, actor.vendorId, quotationId);
      if (!quote) throw new VendorQuoteError(MSG.notFound, 404);
      if (quote.kind !== 'ORIGINAL' || quote.status.toUpperCase() !== 'APPROVED') {
        throw new VendorQuoteError(READY_MSG.readyDateQuote, 409);
      }
      if (quote.revision !== expected) throw new VendorQuoteError(MSG.changed, 409);
      const updated = await writeEstimatedReady(tx, { quotationId, vendorId: actor.vendorId, revision: expected, date });
      if (updated !== 1) throw new VendorQuoteError(MSG.changed, 409);
      const out = await readVendorQuotation(txExec(tx), actor.vendorId, quotationId);
      if (!out) throw new Error(`quotation ${quotationId} unreadable after estimated-ready update`);
      return out;
    }),
  );
  audit('VENDOR_ESTIMATED_READY', actor, `Quotation ${quotationId} estimated ready ${date ?? 'cleared'}`);
  return dto;
}
