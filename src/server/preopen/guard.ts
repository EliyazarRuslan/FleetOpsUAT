// Pre-open delivery guard (spec 2026-11-02 §7, plan Task 4.2). Every handover
// point calls guardPreOpen() / guardMobilePreOpen() after the accident guard,
// then recordPreOpenOverride() BEFORE its first write. An override that cannot
// be audited is a failed booking (503, nothing booked).
//
// Flag off: PREOPEN_CLEAR before any pool, schema probe or settings read; the
// override in the body is ignored and no response key is added. Schema absent
// or no plate: CLEAR. The state read uses the read pool only; the enforcement
// setting is read only once the state is found not clear.
import { NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';
import { preopenQcEnabled } from '@/lib/preopen/flag';
import {
  classifyPreopen, isPreopenClear, preopenHeadline, preopenOverrideSchema,
  type PreopenLatest, type PreopenOverride, type PreopenState,
} from '@/lib/preopen/guard';
import { legacyRolesFor } from '@/lib/preopen/permissions';
import { PREOPEN_MODULE, PREOPEN_REQUIRED_CODE, type CheckStatus, type EnforcementMode } from '@/lib/preopen/types';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { requirePrincipalAction } from '@/server/accessControl';
import { getEnumSetting } from '@/server/appSettings';
import { normalizePlate } from '@/server/vehicleCondition/rows';
import type { AuthUser } from '@/types/auth';
import { recordPreopenEvent, type PreopenActor } from './events';
import { resolveHandoffDetailingJob, verifyHandoverJob, type HandoverAssignee } from './handoverJob';
import { hasPreopenQcSchema } from './schema';
import { inPreopenTransaction, type Exec } from './txn';

const OVERRIDE_ACTION = 'preopen:override' as const;

export type PreOpenGuard =
  | {
    ok: true;
    state: PreopenState | null;
    mode: EnforcementMode | null;
    override: PreopenOverride | null;
    /** The consume ref the route must use: `job:<id>` for a verified job, else null (route builds event: / exchange:). */
    handoverRef: string | null;
  }
  | { ok: false; response: NextResponse };

/** Nothing applies: flag off, schema absent, no plate. */
export const PREOPEN_CLEAR: PreOpenGuard = Object.freeze({
  ok: true, state: null, mode: null, override: null, handoverRef: null,
}) as PreOpenGuard;

export interface PreOpenGuardOptions {
  /** Command Center job id of this handover; honoured only once verified server-side. */
  jobId?: string | null;
  /** Phone caller: the job key is honoured only when they hold a pair on the job. */
  assignee?: HandoverAssignee | null;
  /** Web Open Rentals: a Prisma `jobs.id` (OPEN_RENTAL_HANDOFF), resolved to its Command Center job, then verified. */
  handoffJobId?: string | null;
}

/** Handover events that make a QC pass stale (owner decision Q1: any physical return too). */
const USED_EVENT_TYPES = "'CHECK_OUT','EXCHANGE_OUT','CHECK_IN','EXCHANGE_IN','PICKUP'";
/** Physical returns (owner decision Q1): one after a consumption ends that handover for good. */
const RETURN_EVENT_TYPES = "'CHECK_IN','EXCHANGE_IN','PICKUP'";
/** Hand-out events a verified job may have recorded itself; its returns always count. */
const HANDOUT_EVENT_TYPES = "'CHECK_OUT','EXCHANGE_OUT'";
/** Lower bound on the phone's inspection clock, relative to the server's submitted_at. */
const INSPECTION_CLOCK_FLOOR_DAYS = 2;
const INSPECTED_AT = `
    LEFT JOIN fc_vehicle_conditions vc ON vc.id = p.condition_id
    CROSS APPLY (SELECT CASE
      WHEN vc.captured_at IS NULL OR vc.captured_at >= p.submitted_at THEN p.submitted_at
      WHEN vc.captured_at < DATEADD(DAY, -${INSPECTION_CLOCK_FLOOR_DAYS}, p.submitted_at) THEN DATEADD(DAY, -${INSPECTION_CLOCK_FLOOR_DAYS}, p.submitted_at)
      ELSE vc.captured_at END AS inspected_at) ins`;

// rental_events.asset_id holds the vehicle id on today's writers but the plate
// on older rows, so the plate is matched on either side of the join.
const PLATE_EVENTS = `
        FROM rental_events re
        LEFT JOIN vehicles v ON v.id = re.asset_id
        WHERE UPPER(REPLACE(REPLACE(COALESCE(v.vehicle_number, re.asset_id),' ',''),'-','')) = @plate`;

// Timestamps: rental_events.created_at and consumed_at are SQL GETDATE();
// so is qc_signed_at (qc.ts writePass). submitted_at is NOT the
// inspection: it is the voucher's signed_at, the server GETDATE() when the
// generate ran (finalizeVoucher), which an offline phone may sync hours later.
// The inspection time is the bodywork condition's captured_at (the phone clock
// when the inspector opened the condition card), clamped to never later than
// submitted_at (a fast phone clock) and never more than INSPECTION_CLOCK_FLOOR_DAYS
// before it (a broken one); no condition → submitted_at. All are SGT wall time
// (db.ts useUTC:false), so they compare directly. The condition is a plain
// read-pool read with no lock hint, outside any transaction (HARD RULE 9).
// A pass is stale after any handover or return since the sign-off, and after
// any hand-out since the inspection: a car handed out while its check was
// still in prep or still queued on the phone (warn mode) must not read VALID
// once that check is signed.
// With a verified job: the used-since-pass scan skips only that job's own
// hand-out events (never a return), and returned_since_consume is read so a
// check consumed by the job before the plate came back is not SAME_HANDOVER.
function stateSql(withJob: boolean): string {
  const jobClause = withJob
    ? `\n          AND (re.booking_id IS NULL OR re.booking_id <> @jobId OR re.event_type NOT IN (${HANDOUT_EVENT_TYPES}))`
    : '';
  const returned = withJob
    ? `,
      CASE WHEN p.status = 'CONSUMED' AND p.consumed_at IS NOT NULL AND EXISTS (
        SELECT 1${PLATE_EVENTS}
          AND re.event_type IN (${RETURN_EVENT_TYPES})
          AND re.created_at > p.consumed_at
      ) THEN 1 ELSE 0 END AS returned_since_consume`
    : '';
  return `
    SELECT TOP 1 p.id, p.ref, p.status, p.consumed_at, p.lapsed_at, p.consumed_ref,
      CASE WHEN p.status = 'QC_PASSED' AND p.qc_signed_at IS NOT NULL AND EXISTS (
        SELECT 1${PLATE_EVENTS}
          AND re.event_type IN (${USED_EVENT_TYPES})
          AND (re.created_at > p.qc_signed_at OR (re.event_type IN (${HANDOUT_EVENT_TYPES}) AND re.created_at > ins.inspected_at))${jobClause}
      ) THEN 1 ELSE 0 END AS used_since_pass${returned}
    FROM fc_preopen_checks p${INSPECTED_AT}
    WHERE p.vehicle_number = @plate
    ORDER BY p.submitted_at DESC, p.created_at DESC`;
}

interface StateRow {
  id: string;
  ref: string | null;
  status: CheckStatus;
  consumed_at: Date | null;
  lapsed_at: Date | null;
  consumed_ref: string | null;
  used_since_pass: number | boolean;
  returned_since_consume?: number | boolean;
}

async function readLatest(plate: string, jobId: string | null): Promise<PreopenLatest | null> {
  const req = (await getReadPool()).request().input('plate', sql.NVarChar(50), plate);
  if (jobId) req.input('jobId', sql.NVarChar(100), jobId);
  const r = await req.query<StateRow>(stateSql(jobId != null));
  const row = r.recordset[0];
  if (!row) return null;
  return {
    id: row.id,
    refNo: row.ref,
    status: row.status,
    consumedAt: row.consumed_at,
    lapsedAt: row.lapsed_at,
    consumedRef: row.consumed_ref,
    usedSincePass: Boolean(row.used_since_pass),
    returnedSinceConsume: Boolean(row.returned_since_consume),
  };
}

interface Evaluated {
  state: PreopenState;
  handoverRef: string | null;
}

/** Flag, plate, schema, job, state — in that order. null = CLEAR. */
async function evaluate(rawPlate: string | null, opts: PreOpenGuardOptions): Promise<Evaluated | null> {
  if (!preopenQcEnabled()) return null;
  const plate = normalizePlate(normalizeVehiclePlate(rawPlate ?? ''));
  if (!plate) return null;
  if (!(await hasPreopenQcSchema(await getReadPool()))) return null;
  const candidate = opts.handoffJobId ? await resolveHandoffDetailingJob(opts.handoffJobId, plate) : opts.jobId;
  const jobId = await verifyHandoverJob(candidate, plate, opts.assignee ?? null);
  const handoverRef = jobId ? `job:${jobId}` : null;
  const state = classifyPreopen(plate, await readLatest(plate, jobId), handoverRef);
  return { state, handoverRef };
}

async function mayOverride(user: AuthUser): Promise<boolean> {
  try {
    await requirePrincipalAction(user, PREOPEN_MODULE, OVERRIDE_ACTION, { legacyRoles: legacyRolesFor(OVERRIDE_ACTION) });
    return true;
  } catch (error) {
    if (error instanceof AuthError) return false;
    throw error;
  }
}

const OFFICE_NEXT_STEP = 'Finish the pre-open QC or ask a manager to override.';
const fieldMessage = (plate: string): string =>
  `Ask the office to finish the pre-open QC for ${plate} before handing it over.`;

function blockedResponse(state: PreopenState, canOverride: boolean, error: string): NextResponse {
  const { plate, checkId, ref, status, kind } = state;
  return NextResponse.json(
    { success: false, error, code: PREOPEN_REQUIRED_CODE, plate, checkId, ref, status, kind, canOverride },
    { status: 409 },
  );
}

const failure = (status: number, error: string, code: string): PreOpenGuard => ({
  ok: false, response: NextResponse.json({ success: false, error, code }, { status }),
});

const pass = (e: Evaluated, mode: EnforcementMode | null, override: PreopenOverride | null = null): PreOpenGuard => ({
  ok: true, state: e.state, mode, override, handoverRef: e.handoverRef,
});

async function blockWithOverride(user: AuthUser, e: Evaluated, rawOverride: unknown): Promise<PreOpenGuard> {
  const canOverride = await mayOverride(user);
  if (rawOverride == null) {
    return { ok: false, response: blockedResponse(e.state, canOverride, `${preopenHeadline(e.state)}. ${OFFICE_NEXT_STEP}`) };
  }
  const parsed = preopenOverrideSchema.safeParse(rawOverride);
  if (!parsed.success) return failure(400, parsed.error.issues[0]?.message ?? 'Invalid override', 'INVALID_OVERRIDE');
  if (!canOverride) return failure(403, 'You cannot override the pre-open QC — ask a manager', 'OVERRIDE_DENIED');
  return pass(e, 'block', { reason: parsed.data.reason });
}

/**
 * Office guard for the one own vehicle a handover puts out. Clear → proceed.
 * Not clear: warn → proceed with the state; block → 409 unless `rawOverride`
 * carries a reason and the caller holds pre-open:override.
 */
export async function guardPreOpen(
  user: AuthUser, plate: string | null, rawOverride: unknown, opts: PreOpenGuardOptions = {},
): Promise<PreOpenGuard> {
  const e = await evaluate(plate, opts);
  if (!e) return PREOPEN_CLEAR;
  if (isPreopenClear(e.state.kind)) return pass(e, null);
  const mode = await getEnumSetting('preopen.enforcement');
  if (mode === 'warn') return pass(e, 'warn');
  return blockWithOverride(user, e, rawOverride);
}

/** Field-staff variant (mobile /m): same rules, no override on the phone — a block says "ask the office". */
export async function guardMobilePreOpen(plate: string | null, opts: PreOpenGuardOptions = {}): Promise<PreOpenGuard> {
  const e = await evaluate(plate, opts);
  if (!e) return PREOPEN_CLEAR;
  if (isPreopenClear(e.state.kind)) return pass(e, null);
  const mode = await getEnumSetting('preopen.enforcement');
  if (mode === 'warn') return pass(e, 'warn');
  return { ok: false, response: blockedResponse(e.state, false, fieldMessage(e.state.plate)) };
}

/** The status hint: the plate's state, plus the enforcement mode once it is not clear. */
export type PreOpenStatus = PreopenState & { mode: EnforcementMode | null };

/**
 * UI hint for GET /api/pre-open/status: same evaluation as the guard.
 * `handoffJobId` is the web Open Rentals job the hint is shown on; it is
 * resolved and verified exactly as the check-out does, so a check that this
 * very job already consumed (the CCR tapped Delivered first) reads as the same
 * hand-over instead of "already used". Without it no job key is honoured.
 * null = nothing applies (flag off, schema absent, no plate). The enforcement
 * setting is read only when the state is not clear (mode null otherwise).
 */
export async function preOpenStatus(plate: string, handoffJobId: string | null = null): Promise<PreOpenStatus | null> {
  const e = await evaluate(plate, handoffJobId ? { handoffJobId } : {});
  if (!e) return null;
  const mode = isPreopenClear(e.state.kind) ? null : await getEnumSetting('preopen.enforcement');
  return { ...e.state, mode };
}

/** Extra response fields: `preOpenWarning` only when the guard warned. */
export function preOpenResponseExtra(guard: PreOpenGuard): { preOpenWarning?: PreopenState } {
  return guard.ok && guard.mode === 'warn' && guard.state ? { preOpenWarning: guard.state } : {};
}

export interface PreOpenContext {
  /** Screen / endpoint the handover came through, e.g. "Rental check-out". */
  where: string;
  /** Job id, rental event, exchange ref… */
  ref?: string | null;
}

const contextTo = (ctx: PreOpenContext, plate: string): string => [ctx.where, ctx.ref, plate].filter(Boolean).join(' · ');

/** Lock order (HARD RULE 9): the check row, then the event insert. A plate-only event takes no row lock. */
async function lockCheck(exec: Exec, checkId: string | null): Promise<void> {
  if (!checkId) return;
  await exec().input('id', sql.NVarChar(100), checkId)
    .query('SELECT id FROM fc_preopen_checks WITH (UPDLOCK, HOLDLOCK) WHERE id = @id');
}

async function writeGuardEvent(
  state: PreopenState, kind: 'OVERRIDE' | 'WARN', ctx: PreOpenContext, note: string, actor: PreopenActor, label: string,
): Promise<void> {
  await inPreopenTransaction(async (exec) => {
    await lockCheck(exec, state.checkId);
    await recordPreopenEvent(exec, {
      checkId: state.checkId,
      plate: state.plate,
      kind,
      from: state.status ?? 'MISSING',
      to: contextTo(ctx, state.plate),
      note,
    }, actor);
  }, label);
}

/**
 * Audit an override: one OVERRIDE event. Call it AFTER the guard and BEFORE the
 * booking's first write. null = nothing to record, or recorded; otherwise a 503
 * the caller returns as is — nothing is booked without its audit trail.
 */
export async function recordPreOpenOverride(
  guard: PreOpenGuard, user: AuthUser, ctx: PreOpenContext,
): Promise<NextResponse | null> {
  if (!guard.ok || !guard.override || !guard.state) return null;
  try {
    const note = `${guard.override.reason} (by ${user.email})`;
    await writeGuardEvent(guard.state, 'OVERRIDE', ctx, note, { userId: user.userId }, 'recordPreOpenOverride');
    return null;
  } catch (error) {
    console.error(`[preopen] OVERRIDE audit failed (${ctx.where} ${ctx.ref ?? ''}) — booking refused:`, error);
    return NextResponse.json(
      { success: false, error: 'The override could not be recorded, so nothing was booked. Try again.', code: 'OVERRIDE_AUDIT_FAILED' },
      { status: 503 },
    );
  }
}

/** Best-effort WARN event after a warned handover. Never throws. */
export async function recordPreOpenWarning(guard: PreOpenGuard, actor: PreopenActor, ctx: PreOpenContext): Promise<void> {
  if (!guard.ok || guard.mode !== 'warn' || !guard.state) return;
  try {
    await writeGuardEvent(guard.state, 'WARN', ctx, preopenHeadline(guard.state), actor, 'recordPreOpenWarning');
  } catch (error) {
    console.error(`[preopen] WARN event failed (${ctx.where} ${ctx.ref ?? ''}):`, error);
  }
}
