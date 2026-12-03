// After a Back-To-Back confirm commits: the side effects that must not roll
// the confirm back. Each is best-effort and logs its own failure.
//   1. Trip incentive for R's visit — the same auto-claim the Return press
//      makes, once (the confirm stamped incentiveClaimedAt only on the first
//      Return of the pair) — then the optional major-job claim stamp, with
//      /return's condition and arguments.
//   2. MOBILE_RETURNED progress line on R's job (same as /return).
//   3. Office socket: backToBack:created (Task 6 listens) + detailing:added
//      for B's job (Wait list refresh, like a job create).
//   4. Audit entry carrying the list of writes (for undo and the trail).
import { getPool } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import { autoClaimScopeVisit, stampMajorJobClaim } from '@/server/detailing/autoClaim';
import { recordReturnProgressEvent } from '@/server/detailing/visitReturn';
import { pushBackToBackCreated, pushDetailingAdded } from '@/server/events';
import type { BackToBackConfirmed, ConfirmBackToBackInput } from './confirm';

type Caller = ConfirmBackToBackInput['caller'];

const TAG = '[back-to-back confirm]';

async function attempt(label: string, run: () => Promise<unknown> | unknown): Promise<void> {
  try {
    await run();
  } catch (err) {
    console.error(`${TAG} ${label} failed:`, err);
  }
}

export async function runBackToBackAfterCommit(result: BackToBackConfirmed, caller: Caller): Promise<void> {
  const fx = result.effects;
  if (result.replayed || !fx) return;

  if (fx.claimVisit) {
    await attempt('trip auto-claim', () =>
      autoClaimScopeVisit({
        jobId: fx.sourceJobId,
        mobileUserId: caller.mobileUserId,
        email: caller.email,
        fullName: caller.fullName,
        visitSeq: fx.visitSeq,
      }),
    );
  }

  // Same condition and arguments as the Return press.
  if (fx.majorJobClaim || fx.numberOfDetail) {
    await attempt('major-job claim stamp', () =>
      stampMajorJobClaim({
        jobId: fx.sourceJobId,
        mobileUserId: caller.mobileUserId,
        email: caller.email,
        majorJobClaim: fx.majorJobClaim ?? undefined,
        numberOfDetail: fx.numberOfDetail ?? undefined,
        visitSeq: fx.visitSeq,
      }),
    );
  }

  await attempt('progress event', async () => {
    const returned = fx.returnedScope
      ? `Vehicle returned: ${fx.returnedScope} — ${caller.displayName}`
      : `Vehicle returned by ${caller.displayName}`;
    await recordReturnProgressEvent(await getPool(), {
      jobId: fx.sourceJobId,
      nowIso: fx.nowIso,
      logTag: 'back-to-back confirm',
      remarks: `${returned} · Back-To-Back: ${fx.actualVehicle} collected, replacement ${fx.plannedVehicle} stays with customer`,
    });
  });

  await attempt('backToBack:created push', () =>
    pushBackToBackCreated({
      id: result.id,
      sourceJobId: fx.sourceJobId,
      bJobId: result.bJobId,
      company: fx.company,
      customerVehicle: fx.customerVehicle,
      plannedVehicle: fx.plannedVehicle,
      actualVehicle: fx.actualVehicle,
      reason: fx.reason,
      reasonLine: fx.reasonLine,
    }),
  );

  await attempt('detailing:added push', () =>
    pushDetailingAdded({
      id: result.bJobId,
      vehicleNumber: fx.actualVehicle,
      timeSlot: 'WAITLIST',
      effectiveSlot: 'WAITLIST',
      movedToWaitlist: false,
      addedBy: caller.displayName,
      // Mobile callers have no web user id; 0 never matches a web session, so every office screen gets the toast.
      addedById: 0,
      date: fx.bJobDate,
    }),
  );

  await attempt('audit', () =>
    logActionAudit(
      { userId: 0, email: caller.email, fullName: caller.displayName },
      {
        action: 'CREATE',
        module: 'back-to-back',
        recordTable: 'fc_back_to_back',
        recordId: String(result.id),
        newValue: JSON.stringify(result.writes),
        summary:
          `Back-To-Back by ${caller.displayName} (mobile ${caller.mobileUserId}): ${fx.customerVehicle} handed back, ` +
          `${fx.actualVehicle} collected, ${fx.plannedVehicle} stays with ${fx.company} · ${fx.reasonLine}`,
      },
    ),
  );
}
