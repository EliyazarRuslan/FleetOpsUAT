/**
 * Overdue-instance escalation sweep (SLA-02, NOTIF-02).
 *
 * Invoked periodically by the socket-process cron (server.ts, wired in
 * 02-04). Safe to run repeatedly: `repo.listEscalationCandidates()` filters
 * `escalated_at IS NULL`, and `escalateOne` stamps `escalated_at` in the same
 * transaction as the ESCALATE audit row, so a second immediate sweep
 * escalates nothing (idempotent).
 *
 * Mirrors `engine.ts`'s `reassign()` transactional shape (per-instance
 * transaction: pre-check → tx.begin → mutations on `new sql.Request(tx)` →
 * commit → re-read), so a crash mid-escalation always leaves an instance
 * either fully escalated or fully untouched — never half-done.
 */
import { getPool, sql } from '@/lib/db';
import { resolveStepActors } from './assignment';
import { notifyWorkflow } from './notify';
import * as repo from './repository';

export interface EscalationSweepResult {
  escalated: number;
  errors: string[];
}

/**
 * Escalate every overdue, non-escalated pending instance whose current step
 * declares an escalation target. One instance's failure is caught and
 * recorded in `errors` without aborting the rest of the sweep.
 */
export async function runEscalationSweep(): Promise<EscalationSweepResult> {
  const candidates = await repo.listEscalationCandidates();
  let escalated = 0;
  const errors: string[] = [];

  for (const { id } of candidates) {
    try {
      // react-doctor-disable-next-line react-doctor/async-await-in-loop -- cron sweep escalates one instance per transaction with per-item error isolation; parallel escalations would contend on the same workflow tables
      const didEscalate = await escalateOne(id);
      if (didEscalate) escalated += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`instance ${id}: ${message}`);
    }
  }

  return { escalated, errors };
}

/**
 * Escalate a single instance in one transaction.
 *
 * Returns `true` if the instance was escalated, `false` if it was skipped
 * (instance/step not found, no longer overdue/pending/unescalated under the
 * lock, an unparseable PERSON target, or the step has no escalation target —
 * nothing is mutated in any skip case). PERSON targets pin `assignedUserId` to the
 * target user; ROLE/GROUP targets clear the pin so the escalation-aware
 * `canActOnInstance`/`resolveStepActors` (assignment.ts) resolve the new
 * effective assignee declaratively from the step. The ESCALATE audit row is
 * insert-only and immutable, with a NULL actor (system action, D-02).
 * `notifyWorkflow` fires only after `tx.commit()` — never for a mutation
 * that didn't commit.
 */
async function escalateOne(id: number): Promise<boolean> {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    // Re-verify the full overdue predicate on the UPDLOCKed read (WR-01):
    // the candidate list was computed outside this transaction, so by now an
    // approve may have advanced the instance (fresh due_at on a new step) or
    // an overlapping sweep may have already escalated it. Stale candidates
    // are skipped, never escalated or errored.
    const instance = await repo.getInstanceById(id, new sql.Request(tx), true);
    if (
      !instance ||
      instance.status !== 'pending' ||
      !instance.currentStepKey ||
      instance.escalatedAt != null ||
      !instance.dueAt ||
      Date.parse(instance.dueAt) > Date.now()
    ) {
      await tx.rollback().catch(() => {});
      return false;
    }

    const step = await repo.getStep(instance.processId, instance.currentStepKey);
    if (!step || !step.escalateToType || !step.escalateToRef) {
      await tx.rollback().catch(() => {});
      return false;
    }

    // Guard PERSON refs against non-numeric values (WR-02): NaN would be
    // rejected by the mssql driver, roll back, and — with escalated_at never
    // stamped — fail again on every sweep, indefinitely. Skip and log instead.
    let pinnedUserId: number | null = null;
    if (step.escalateToType === 'PERSON') {
      const parsed = Number(step.escalateToRef);
      if (!Number.isFinite(parsed)) {
        console.error(
          `escalateOne: step "${step.stepKey}" (process ${step.processId}) has non-numeric PERSON escalate_to_ref "${step.escalateToRef}" — skipping instance ${id}`,
        );
        await tx.rollback().catch(() => {});
        return false;
      }
      pinnedUserId = parsed;
    }
    await repo.updateInstanceAssignee(id, pinnedUserId, new sql.Request(tx));
    await repo.updateInstanceEscalatedAt(id, new sql.Request(tx));
    await repo.insertAction(
      {
        instanceId: id,
        fromStepKey: instance.currentStepKey,
        toStepKey: instance.currentStepKey,
        action: 'ESCALATE',
        actorUserId: null,
        comment: null,
      },
      new sql.Request(tx),
    );

    await tx.commit();

    // Post-commit notify prep (re-read + actor resolution) must never fail
    // the committed escalation — it is durable at this point, and throwing
    // here would misreport it as a sweep error (CR-01).
    try {
      const updated = await repo.getInstanceById(id);
      if (updated) {
        const targetUserIds = await resolveStepActors(step, updated);
        notifyWorkflow('workflow:escalated', {
          instanceId: id,
          objectType: updated.objectType,
          objectId: updated.objectId,
          targetUserIds,
        });
      }
    } catch (notifyError) {
      console.error(
        `escalateOne: post-commit notify prep failed (instance ${id} escalated):`,
        notifyError,
      );
    }

    return true;
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}
