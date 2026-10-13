// Traffic's early-start $25 decision. Money moves through the claim-amendment
// chain (a new report revision with the $25 tier added or removed), so the
// timesheet, the claim row, Finance's delta on an approved claim and the CCR's
// Job Statement all follow without a second pay path.
import { getPool, sql } from '@/lib/db';
import { sgDateString } from '@/lib/sgTime';
import { auditAmendment, runAmendment, type AmendInput } from '@/server/detailing/amendReport';
import { recordJobAction } from '@/server/detailing/jobActions';
import {
  EARLY_START_CUTOFF,
  withEarlyStartTier,
  withoutEarlyStartTier,
  type EarlyStartDecision,
} from '@/lib/claims/earlyStart';
import type { ClaimExecutor } from './projectRunnerClaim';
import { ensureEarlyStartTable, insertDecision } from './earlyStartStore';
import { loadEarlyStarts, type EarlyStartItem } from './earlyStartList';

export class EarlyStartError extends Error {
  constructor(message: string, public readonly status: 403 | 404 | 409) {
    super(message);
    this.name = 'EarlyStartError';
  }
}

export interface EarlyStartActor {
  userId: number;
  email: string;
  fullName: string;
}

export interface DecideInput {
  jobId: string;
  visitSeq: number | null;
  mobileUserId: string;
  decision: EarlyStartDecision;
  note: string | null;
  actor: EarlyStartActor;
}

export interface DecideResult {
  item: EarlyStartItem;
  /** False when the visit already had this decision (idempotent repeat). */
  changed: boolean;
}

const sameVisit = (i: EarlyStartItem, input: DecideInput) =>
  i.mobileUserId === input.mobileUserId && i.visitSeq === input.visitSeq;

async function findVisit(executor: ClaimExecutor, input: DecideInput): Promise<EarlyStartItem> {
  const items = await loadEarlyStarts(executor, { jobId: input.jobId });
  const item = items.find((i) => sameVisit(i, input));
  if (!item) {
    throw new EarlyStartError(`This visit is not an early start (CCR visit started before ${EARLY_START_CUTOFF}) or was already paid by the 5th-visit rule`, 409);
  }
  return item;
}

/** Serialise decisions per CCR per day so two authorizations cannot both pass the cap. */
async function lockCcrDay(executor: ClaimExecutor, item: EarlyStartItem, day: string): Promise<void> {
  const r = await executor
    .request()
    .input('resource', sql.NVarChar(255), `early-start:${item.mobileUserId}:${day}`)
    .query<{ rc: number }>(`
      DECLARE @rc INT;
      EXEC @rc = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
      SELECT @rc AS rc;
    `);
  if ((r.recordset[0]?.rc ?? -1) < 0) throw new EarlyStartError('Another decision for this CCR is in progress — try again', 409);
}

/** One early-start $25 per CCR per day. */
async function assertCap(executor: ClaimExecutor, item: EarlyStartItem, day: string): Promise<void> {
  const sameDay = await loadEarlyStarts(executor, { date: day });
  const other = sameDay.find((i) => i.mobileUserId === item.mobileUserId && i.key !== item.key && i.state === 'AUTHORIZED');
  if (other) {
    throw new EarlyStartError(
      `${item.ccrName ?? 'This CCR'} already has the early-start $25 for ${day} (${other.vehicleNumber ?? other.jobRef ?? 'another job'}). Decline that one first to move it.`,
      409,
    );
  }
}

function amendmentFor(item: EarlyStartItem, input: DecideInput): AmendInput {
  const hhmm = new Date(item.startedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore' });
  const authorize = input.decision === 'AUTHORIZED';
  return {
    reportId: item.reportId,
    actor: { kind: 'WEB', userId: input.actor.userId, email: input.actor.email, fullName: input.actor.fullName },
    patch: {
      numberOfDetail: item.numberOfDetail,
      majorJobClaim: authorize ? withEarlyStartTier(item.reportTier) : withoutEarlyStartTier(item.reportTier),
    },
    changeReason: authorize
      ? `Early start ${hhmm} (before ${EARLY_START_CUTOFF}) — $25 authorized by ${input.actor.fullName}`
      : `Early-start $25 withdrawn by ${input.actor.fullName}: ${input.note ?? ''}`.trim(),
  };
}

type Applied = { item: EarlyStartItem; changed: boolean; audit?: () => void };

async function applyDecision(executor: ClaimExecutor, input: DecideInput): Promise<Applied> {
  const item = await findVisit(executor, input);
  if (item.ccrEmail && item.ccrEmail.toLowerCase() === input.actor.email.toLowerCase()) {
    throw new EarlyStartError('You cannot authorize your own visit', 403);
  }
  if (item.state === input.decision) return { item, changed: false };
  const day = sgDateString(new Date(item.startedAt));
  await lockCcrDay(executor, item, day);
  if (input.decision === 'AUTHORIZED') await assertCap(executor, item, day);

  // Money changes only when entering or leaving AUTHORIZED; PENDING → DECLINED is a note.
  const movesMoney = input.decision === 'AUTHORIZED' || item.state === 'AUTHORIZED';
  let reportId = item.reportId;
  let audit: (() => void) | undefined;
  if (movesMoney) {
    const amendment = amendmentFor(item, input);
    const done = await runAmendment(executor, amendment);
    reportId = done.newId;
    audit = () => auditAmendment(amendment, done.target, done.newId);
  }
  await insertDecision(executor, {
    jobId: item.jobId, visitSeq: item.visitSeq, mobileUserId: item.mobileUserId, reportId,
    decision: input.decision, note: input.note, email: input.actor.email, name: input.actor.fullName,
  });
  return { item: { ...item, state: input.decision, reportId, decidedBy: input.actor.fullName, note: input.note }, changed: true, audit };
}

function recordHistory(input: DecideInput, item: EarlyStartItem): void {
  const who = item.ccrName ?? item.ccrEmail ?? 'CCR';
  recordJobAction({
    jobId: item.jobId,
    action: input.decision === 'AUTHORIZED' ? 'CLAIM_EARLY_START_AUTHORIZED' : 'CLAIM_EARLY_START_DECLINED',
    reason: input.decision === 'AUTHORIZED'
      ? `Early-start $25 authorized for ${who}`
      : `Early-start $25 declined for ${who}`,
    detail: input.note,
    actorEmail: input.actor.email,
    actorName: input.actor.fullName,
  }).catch((err) => console.error('[early-start] history write failed:', err));
}

/** Authorize or decline one visit's early-start $25 — all-or-nothing. */
export async function decideEarlyStart(input: DecideInput): Promise<DecideResult> {
  await ensureEarlyStartTable();
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  const executor: ClaimExecutor = { request: () => new sql.Request(tx) };
  let applied: Applied;
  try {
    applied = await applyDecision(executor, input);
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch((e) => console.error('[early-start] rollback failed:', e));
    throw err;
  }
  if (applied.changed) {
    applied.audit?.();
    recordHistory(input, applied.item);
  }
  return { item: applied.item, changed: applied.changed };
}
