import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPool, getReadPool, sql } from '@/lib/db';
import { requireModuleView, requirePrincipalAction } from '@/server/accessControl';
import type { AuthUser } from '@/types/auth';
import { logActionAudit } from '@/server/audit';
import { ensureJobActionsTable, recordJobAction } from '@/server/detailing/jobActions';
import { hasSameTripColumn } from '@/server/sameTrip/schema';
import { linkJobs, loadTrip, SameTripError, unlinkJob } from '@/server/sameTrip/store';
import { assertJobExists, loadTripView, retroZeroFollowers, SAME_TRIP_UNLINK_NOTE, type RetroResult } from '@/server/sameTrip/office';
import { errorResponse, requireSameTripEdit, SAME_TRIP_ROLES, unavailable } from '@/server/sameTrip/http';

const linkSchema = z.object({
  otherJobId: z.string().trim().min(1).max(100),
  reason: z.string().trim().max(300).optional(),
});
const unlinkSchema = z.object({ reason: z.string().trim().max(300).optional() });

const LOCK_TIMEOUT_MS = 5000;
/** Linking is a rare office action: one global lock serialises every link and unlink. */
const LOCK_RESOURCE = 'same-trip';

async function takeLock(tx: sql.Transaction): Promise<boolean> {
  const lock = await tx.request()
    .input('resource', sql.NVarChar(255), LOCK_RESOURCE)
    .query<{ result: number }>(`DECLARE @result int;
        EXEC @result=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=${LOCK_TIMEOUT_MS};
        SELECT @result result;`);
  const result = lock.recordset[0]?.result;
  return result !== undefined && result >= 0;
}

const busy = () =>
  NextResponse.json({ success: false, code: 'BUSY', error: 'Someone is updating this trip. Try again.' }, { status: 409 });

/** Run `work` in one write transaction under the global same-trip applock (taken first). */
async function inLockedTx<T>(work: (tx: sql.Transaction) => Promise<T>): Promise<T | 'BUSY'> {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    if (!(await takeLock(tx))) {
      await tx.rollback();
      return 'BUSY';
    }
    const out = await work(tx);
    await tx.commit();
    return out;
  } catch (err) {
    await tx.rollback().catch((e) => console.error('[same trip] rollback failed:', e));
    throw err;
  }
}

async function canEditNow(user: AuthUser): Promise<boolean> {
  try {
    await requirePrincipalAction(user, 'incentives', 'ccr-amend', { legacyRoles: SAME_TRIP_ROLES });
    return true;
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireModuleView(request, 'detailing');
    const { id } = await params;
    const pool = await getReadPool();
    if (!(await hasSameTripColumn(pool))) return unavailable();
    const canEdit = await canEditNow(user);
    return NextResponse.json({ success: true, data: await loadTripView(pool, id, canEdit) });
  } catch (err) {
    const handled = errorResponse(err);
    if (handled) return handled;
    console.error('[same trip] load failed:', err);
    return NextResponse.json({ success: false, error: 'Failed to load the trip' }, { status: 500 });
  }
}

const platesOf = (jobs: ReadonlyArray<{ vehicleNumber: string | null }>) =>
  jobs.map((j) => j.vehicleNumber ?? '?').join(', ');

async function recordHistory(
  action: 'SAME_TRIP_LINKED' | 'SAME_TRIP_UNLINKED',
  jobs: ReadonlyArray<{ id: string; vehicleNumber: string | null }>,
  targetIds: ReadonlySet<string>,
  actor: { email: string; name: string },
  reason: string | undefined,
): Promise<void> {
  await ensureJobActionsTable().catch((e) => console.error('[same trip] history table failed:', e));
  for (const job of jobs.filter((j) => targetIds.has(j.id))) {
    const others = jobs.filter((j) => j.id !== job.id);
    const verb = action === 'SAME_TRIP_LINKED' ? 'Linked as one trip with' : 'Unlinked from trip with';
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- at most four history rows
    await recordJobAction({
      jobId: job.id,
      action,
      reason: `${verb} ${platesOf(others) || 'other jobs'}${reason ? ` — ${reason}` : ''}`.slice(0, 500),
      actorEmail: actor.email,
      actorName: actor.name,
    }).catch((e) => console.error('[same trip] history row failed:', e));
  }
}

function audit(
  user: { userId: number; email: string; fullName?: string },
  action: 'CREATE' | 'DELETE',
  jobId: string,
  summary: string,
): void {
  logActionAudit(user, {
    action, module: 'detailing', recordTable: 'fc_detailing_jobs', recordId: jobId,
    fieldName: 'same_trip_id', summary,
  }).catch((e) => console.error('[same trip] audit failed:', e));
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireSameTripEdit(request);
    const { id } = await params;
    const parsed = linkSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const { otherJobId, reason } = parsed.data;
    // Before the "already one trip" check: a linked job is in its own trip.
    if (otherJobId === id) throw new SameTripError('SELF');
    const pool = await getPool();
    if (!(await hasSameTripColumn(pool))) return unavailable();

    const linked = await inLockedTx(async (tx) => {
      const own = await loadTrip(tx, id);
      // Already one trip: nothing to change (a double click must not write History twice).
      if (own?.jobs.some((j) => j.id === otherJobId)) return { noop: true as const, tripId: own.tripId };
      return { noop: false as const, ...(await linkJobs(tx, id, otherJobId)) };
    });
    if (linked === 'BUSY') return busy();

    // The link is committed: nothing below may turn it into an error.
    let retro: RetroResult = { amended: 0, needsManualAmend: [] };
    let view: Awaited<ReturnType<typeof loadTripView>> = { tripId: linked.tripId, canEdit: true, members: [] };
    try {
      const trip = await loadTrip(pool, id);
      const jobs = trip?.jobs ?? [];
      // A no-op relink writes no History/audit, but still re-runs the
      // (idempotent) retro — the office's one-click re-sweep of claims paid
      // since the link.
      if (!linked.noop) {
        const actorName = user.fullName || user.email;
        await recordHistory('SAME_TRIP_LINKED', jobs, new Set(jobs.map((j) => j.id)), { email: user.email, name: actorName }, reason);
        audit(user, 'CREATE', id, `Linked jobs as one trip (${platesOf(jobs)})${reason ? `: ${reason}` : ''}`);
      }
      retro = await retroZeroFollowers(pool, jobs.map((j) => ({ jobId: j.id, vehicleNumber: j.vehicleNumber })), user);
      view = await loadTripView(pool, id, true);
    } catch (err) {
      console.error('[same trip] post-link work failed (link is committed):', err);
      retro = { ...retro, error: true };
    }
    return NextResponse.json({ success: true, data: { trip: view, retro } });
  } catch (err) {
    const handled = errorResponse(err);
    if (handled) return handled;
    console.error('[same trip] link failed:', err);
    return NextResponse.json({ success: false, error: 'Linking failed' }, { status: 500 });
  }
}

/** Check, read the members, then unlink — serial on purpose: one transaction connection. */
function unlinkWithMembers(tx: Parameters<typeof assertJobExists>[0], id: string) {
  return assertJobExists(tx, id)
    .then(() => loadTrip(tx, id))
    .then((trip) => unlinkJob(tx, id).then(({ cleared }) => ({ before: trip?.jobs ?? [], cleared })));
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireSameTripEdit(request);
    const { id } = await params;
    const text = await request.text().catch(() => '');
    let raw: unknown = {};
    if (text.trim()) {
      try { raw = JSON.parse(text); } catch { raw = null; }
    }
    const parsed = unlinkSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const { reason } = parsed.data;
    const pool = await getPool();
    if (!(await hasSameTripColumn(pool))) return unavailable();

    const done = await inLockedTx(async (tx) => {
      // Members read inside the lock, so History names the real trip.
      return unlinkWithMembers(tx, id);
    });
    if (done === 'BUSY') return busy();

    const clearedIds = new Set(done.cleared);
    const touched = done.before.filter((j) => clearedIds.has(j.id));
    const actorName = user.fullName || user.email;
    await recordHistory('SAME_TRIP_UNLINKED', done.before, new Set(done.cleared), { email: user.email, name: actorName }, reason)
      .catch((e) => console.error('[same trip] history failed:', e));
    if (done.cleared.length > 0) {
      audit(user, 'DELETE', id, `Unlinked job from its trip (${platesOf(touched)})${reason ? `: ${reason}` : ''}`);
    }
    return NextResponse.json({
      success: true,
      data: { unlinked: done.cleared, note: SAME_TRIP_UNLINK_NOTE },
    });
  } catch (err) {
    const handled = errorResponse(err);
    if (handled) return handled;
    console.error('[same trip] unlink failed:', err);
    return NextResponse.json({ success: false, error: 'Unlinking failed' }, { status: 500 });
  }
}
