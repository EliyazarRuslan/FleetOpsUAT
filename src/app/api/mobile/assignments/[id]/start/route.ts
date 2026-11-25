import { NextRequest, NextResponse } from 'next/server';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { pushRunnerUpdate } from '@/server/events';
import { normalizeWorkshopScopes } from '@/app/(dashboard)/command-center/_lib/workshopScopes';
import { isOpenCloseRentalScopePair, isOpenRentalScopePair } from '@/lib/openRental';
import { callerMayStartRecoveryJob, pairIsMine } from '@/server/recoveries/recoveryStartGate';
import { parseMileage, formatKm } from '@/lib/mileage';
import { readingInputSchema, type ReadingInput, type ReadingRole } from '@/lib/vehicleReadings';
import { markLateOnStart } from '@/server/claims/earlyJobStart';
import { saveReading } from '@/server/vehicleReadings/store';

/**
 * POST /api/mobile/assignments/[id]/start
 *
 * The CCR/SRT taps Start inside the mobile job form. Stamps the attender's
 * name + time onto fc_detailing_jobs (attended_by / attended_at) so the
 * Command Center planner shows who attended the job beside its hour.
 * Re-pressing Start (or a different runner starting) overwrites with the
 * latest attender.
 *
 * Per-visit clock: the caller's first outstanding workshop pair without a
 * startedAt gets stamped (startedAt/startedBy in the workshop_scopes JSON) —
 * each visit (-01, -02, …) records its own Start, surfaced to the CCE in the
 * CCR/SRT Progress timeline via a MOBILE_STARTED runner event.
 *
 * Also starts the job clock: date_of_actual_detail (Detail Date) and
 * job_time (Start Time) are stamped with the SGT wall clock — the mobile
 * form shows both read-only, driven by this stamp. Only BLANK values are
 * stamped: a job already clocked (e.g. started days ago, or mid-flight when
 * the Start gate shipped) keeps its original date/time on a re-press.
 *
 * Current mileage: body `{ currentMileage }` — the odometer reading the CCR
 * keys in on the Start sheet (every visit; a recovery-lane Start reads only a
 * replacement the SRT drives out — the broken-down car is read at Collected).
 * Rejected below the vehicle's fleet-master last servicing mileage. Stored
 * as the job's latest reading (current_mileage / _at / _by). A body without
 * the key comes from a pre-mileage client (cached app shell, or a Start
 * queued offline before this shipped) — accepted, so those runners are not
 * stranded; the mobile form is the gate that requires it.
 *
 * Which vehicle: body `readingRole` — `USER` (default; the customer vehicle)
 * or `REPLACEMENT` when the CCR is with the replacement at Start. A
 * REPLACEMENT reading is floored at the replacement's last servicing mileage,
 * stored as its own START checkpoint against the replacement plate, and does
 * NOT touch the job's current_mileage (that column is the customer vehicle's).
 * The role only means something with a `reading`; on its own it is ignored.
 * If the plate was cleared between an offline Start and its replay, the start
 * still goes through without the reading (logged) — a queued start must never
 * get stuck behind a reading, same stance as the mileage gate.
 * Spec: docs/superpowers/specs/2026-10-01-start-vehicle-choice-design.md
 */

const READING_ROLES: readonly ReadingRole[] = ['USER', 'REPLACEMENT'];

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }

    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown> | null;
    // Dashboard check (odometer + fuel/EV + photo) — the current client sends
    // it whole; its odometer is the visit's mileage. Incomplete → rejected.
    let reading: ReadingInput | null = null;
    if (body != null && typeof body === 'object' && 'reading' in body) {
      const parsed = readingInputSchema.safeParse(body.reading);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message ?? 'Incomplete dashboard check', code: 'READING_INVALID' },
          { status: 400 },
        );
      }
      reading = parsed.data;
    }
    const rawRole = body != null && typeof body === 'object' && 'readingRole' in body ? body.readingRole : 'USER';
    if (!READING_ROLES.includes(rawRole as ReadingRole)) {
      return NextResponse.json(
        { success: false, error: 'Unknown vehicle for the dashboard check', code: 'READING_ROLE_INVALID' },
        { status: 400 },
      );
    }
    const readingRole = rawRole as ReadingRole;
    let replacementReading = readingRole === 'REPLACEMENT' && reading != null;
    // The job's current mileage is the CUSTOMER vehicle's odometer only — a
    // replacement request never writes it, whatever else the body carries.
    const mileageSent = replacementReading
      ? false
      : reading != null || (body != null && typeof body === 'object' && 'currentMileage' in body);
    const currentMileage = reading && !replacementReading ? reading.odometer : mileageSent ? parseMileage(body?.currentMileage) : null;
    if (mileageSent && currentMileage == null) {
      return NextResponse.json(
        { success: false, error: 'Current mileage must be a whole number of km', code: 'MILEAGE_INVALID' },
        { status: 400 },
      );
    }

    const readPool = await getReadPool();
    const startGate = await callerMayStartRecoveryJob(readPool, id, {
      id: mobileUser.id,
      email: mobileUser.email,
      fullName: mobileUser.fullName,
    });
    if (startGate.isRecoveryLane && !startGate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Only the assigned SRT can start this job — open it to view, or wait for No. 1 to assign you',
        },
        { status: 403 },
      );
    }

    // Gate: the CCE must decide the replacement Yes/No before any CCR can
    // start work on the job.
    const jobCheck = await readPool
      .request()
      .input('id', sql.NVarChar(100), id)
      .query<{
        replacement_decision: string | null;
        replacement_vehicle: string | null;
        workshop_scopes: string | null;
        time_slot: string | null;
        last_servicing_mileage: string | null;
        vehicle_number: string | null;
        replacement_last_servicing_mileage: string | null;
      }>(
        `SELECT j.replacement_decision, j.replacement_vehicle, j.workshop_scopes, j.time_slot,
                j.vehicle_number, fl.last_servicing_mileage,
                rfl.last_servicing_mileage AS replacement_last_servicing_mileage
         FROM fc_detailing_jobs j
         LEFT JOIN fc_fleet_listing fl ON fl.vehicle_no = j.vehicle_number
         LEFT JOIN fc_fleet_listing rfl ON rfl.vehicle_no = j.replacement_vehicle
         WHERE j.id = @id`,
      );
    const jobRow = jobCheck.recordset[0];
    if (!jobRow) {
      return NextResponse.json(
        { success: false, error: 'Job not found' },
        { status: 404 },
      );
    }
    const decision = (jobRow.replacement_decision ?? '').trim();
    // An assigned replacement vehicle IS the decision — the assign flow
    // clears replacement_decision to NULL once a plate is picked.
    const hasReplacementVehicle = (jobRow.replacement_vehicle ?? '').trim() !== '';
    // Rental handover legs are exempt — handing a rental vehicle to the
    // customer has no replacement-decision semantics, and the mobile form
    // auto-starts these visits on open. The combined Open-Close leg needs its
    // own check: its text does not match isOpenRentalScopePair.
    const gateName = (mobileUser.fullName ?? '').trim().toLowerCase();
    const gateEmail = (mobileUser.email ?? '').trim().toLowerCase();
    const currentPairIsOpenRental = normalizeWorkshopScopes(jobRow.workshop_scopes).some(
      (p) =>
        pairIsMine(p, gateName, gateEmail) &&
        p.completed !== true &&
        p.unsuccessful !== true &&
        (isOpenRentalScopePair(p) || isOpenCloseRentalScopePair(p)),
    );
    // Recovery-lane jobs are exempt from the replacement gate — the SRT must
    // move immediately; the replacement is decided in parallel by the CCE.
    const isRecoveryLane = (jobRow.time_slot ?? '').trim() === 'BREAKDOWN';
    if (decision !== 'NEEDED' && decision !== 'NONE' && !hasReplacementVehicle && !currentPairIsOpenRental && !isRecoveryLane) {
      return NextResponse.json(
        {
          success: false,
          error: 'Replacement decision pending — the CCE must set Yes/No before the job can start',
          code: 'REPLACEMENT_DECISION_PENDING',
        },
        { status: 409 },
      );
    }

    const replacementPlate = (jobRow.replacement_vehicle ?? '').trim();
    if (replacementReading && !replacementPlate) {
      // Plate cleared since the CCR read it (offline replay) — start anyway,
      // without the reading, rather than strand the queued visit on a 409.
      console.error(`[mobile start] job ${id}: replacement reading dropped — job has no replacement vehicle`);
      replacementReading = false;
      reading = null;
    }
    const replacementServiceKm = parseMileage(jobRow.replacement_last_servicing_mileage);
    if (replacementReading && reading && replacementServiceKm != null && reading.odometer < replacementServiceKm) {
      return NextResponse.json(
        {
          success: false,
          error: `Replacement mileage cannot be less than its last servicing mileage (${formatKm(replacementServiceKm)} km)`,
          code: 'MILEAGE_BELOW_SERVICE',
        },
        { status: 400 },
      );
    }

    const lastServiceKm = parseMileage(jobRow.last_servicing_mileage);
    if (currentMileage != null && lastServiceKm != null && currentMileage < lastServiceKm) {
      return NextResponse.json(
        {
          success: false,
          error: `Current mileage cannot be less than the last servicing mileage (${formatKm(lastServiceKm)} km)`,
          code: 'MILEAGE_BELOW_SERVICE',
        },
        { status: 400 },
      );
    }
    if (!mileageSent && !replacementReading && !isRecoveryLane) {
      // Expected on a movement in between (the phone asks only on the collecting visit); else a pre-mileage client.
      console.warn(`[mobile start] job ${id} started without a mileage reading`);
    }

    const userResult = await readPool
      .request()
      .input('email', sql.VarChar(256), mobileUser.email.toLowerCase())
      .query<{ full_name: string | null }>(
        `SELECT TOP 1 full_name FROM users WHERE LOWER(email) = @email`,
      );
    const attendedBy =
      userResult.recordset[0]?.full_name || mobileUser.fullName || mobileUser.email;

    // SGT wall clock — the job clock the CCE sees on the planner.
    const now = new Date();
    const detailDate = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Singapore' }); // YYYY-MM-DD
    const startTime = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore' }); // HH:mm

    const pool = await getPool();
    const result = await pool
      .request()
      .input('id', sql.NVarChar(100), id)
      .input('attendedBy', sql.NVarChar(255), attendedBy)
      .input('detailDate', sql.VarChar(10), detailDate)
      .input('startTime', sql.NVarChar(20), startTime)
      .input('currentMileage', sql.Int, currentMileage)
      .query<{ date_of_actual_detail: unknown; job_time: unknown; workshop_scopes: string | null }>(`
        UPDATE fc_detailing_jobs
        SET attended_by = @attendedBy, attended_at = GETDATE(),
            date_of_actual_detail = CASE
              WHEN date_of_actual_detail IS NULL
                OR LTRIM(RTRIM(CAST(date_of_actual_detail AS NVARCHAR(20)))) = ''
              THEN @detailDate ELSE date_of_actual_detail END,
            job_time = CASE
              WHEN job_time IS NULL OR LTRIM(RTRIM(job_time)) = ''
              THEN @startTime ELSE job_time END,
            current_mileage = COALESCE(@currentMileage, current_mileage),
            current_mileage_at = CASE WHEN @currentMileage IS NULL THEN current_mileage_at ELSE GETDATE() END,
            current_mileage_by = CASE WHEN @currentMileage IS NULL THEN current_mileage_by ELSE @attendedBy END,
            updated_at = GETDATE()
        OUTPUT INSERTED.date_of_actual_detail, INSERTED.job_time, INSERTED.workshop_scopes
        WHERE id = @id
      `);

    const row = result.recordset[0];
    if (!row) {
      return NextResponse.json(
        { success: false, error: 'Job not found' },
        { status: 404 },
      );
    }

    // ── Per-visit start stamp ─────────────────────────────────────────────
    // Stamp startedAt/startedBy onto the caller's first outstanding un-started
    // pair. Read-modify-write on the JSON column — same accepted narrow race
    // as scope-completed (single CCR pressing their own Start).
    const meName = (mobileUser.fullName ?? '').trim().toLowerCase();
    const meEmail = (mobileUser.email ?? '').trim().toLowerCase();
    const pairs = normalizeWorkshopScopes(row.workshop_scopes);
    const target = pairs.find(
      (p) =>
        pairIsMine(p, meName, meEmail) &&
        p.completed !== true &&
        p.unsuccessful !== true &&
        !p.startedAt,
    );
    let startedScope: string | null = null;
    if (target) {
      target.startedAt = now.toISOString();
      target.startedBy = attendedBy;
      startedScope = target.scope || target.workshop || null;
      await pool
        .request()
        .input('id', sql.NVarChar(100), id)
        .input('scopes', sql.NVarChar(sql.MAX), JSON.stringify(pairs))
        .query(`UPDATE fc_detailing_jobs SET workshop_scopes = @scopes WHERE id = @id`);
    }

    // Early Job $25: a Start with no Depart on a SCHEDULED job is late (R3).
    if (target) await markLateOnStart(id, { id: String(mobileUser.id), email: mobileUser.email, fullName: attendedBy });

    // ── Dashboard check at this visit's START — customer or replacement ───
    if (reading) {
      await saveReading(pool, {
        jobId: id,
        visitSeq: target?.seq ?? null,
        role: readingRole,
        checkpoint: 'START',
        vehicleNo: replacementReading ? replacementPlate : jobRow.vehicle_number,
        input: reading,
        mobileUserId: mobileUser.id,
        capturedBy: attendedBy,
      });
    }

    // ── CCE progress timeline event (best-effort) ─────────────────────────
    // MOBILE_STARTED on the job's latest live runner token — surfaces in the
    // CCR/SRT Progress panel. Undispatched pool jobs have no token; skip.
    try {
      const tokenResult = await pool
        .request()
        .input('id', sql.VarChar(100), id)
        .query<{ token: string }>(`
          SELECT TOP 1 token
          FROM fc_runner_tokens
          WHERE job_id = @id AND revoked_at IS NULL
          ORDER BY created_at DESC
        `);
      const token = tokenResult.recordset[0]?.token ?? null;
      if (token) {
        await pool
          .request()
          .input('token', sql.VarChar(100), token)
          .input('event_type', sql.VarChar(20), 'MOBILE_STARTED')
          .input(
            'remarks',
            sql.NVarChar(1000),
            `${startedScope ? `Started: ${startedScope} — ${attendedBy}` : `Started by ${attendedBy}`}${
              currentMileage != null ? ` · ${formatKm(currentMileage)} km` : ''
            }${replacementReading && reading ? ` · replacement ${replacementPlate} ${formatKm(reading.odometer)} km` : ''}`,
          )
          .query(`
            INSERT INTO fc_runner_token_events (
              token, event_type, status, remarks, photo_url, ip, user_agent, created_at
            )
            VALUES (
              @token, @event_type, NULL, @remarks, NULL, NULL, NULL, GETDATE()
            )
          `);
        pushRunnerUpdate({
          jobId: id,
          token,
          status: 'IN_PROGRESS',
          createdAt: now.toISOString(),
        });
      }
    } catch (eventErr) {
      console.error('[mobile start] progress event failed:', eventErr);
    }

    // Return the PERSISTED clock (kept values on an already-clocked job) so
    // the mobile form mirrors what the planner shows.
    const persistedDate =
      row.date_of_actual_detail instanceof Date
        ? row.date_of_actual_detail.toISOString().slice(0, 10)
        : String(row.date_of_actual_detail ?? detailDate).slice(0, 10);
    const persistedTime =
      typeof row.job_time === 'string' && row.job_time.trim()
        ? row.job_time.trim()
        : startTime;

    return NextResponse.json({
      success: true,
      data: {
        attendedBy,
        detailDate: persistedDate,
        startTime: persistedTime,
        visitStarted: true,
        ...(currentMileage != null ? { currentMileage } : {}),
      },
    });
  } catch (error) {
    console.error('[mobile start] failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to start job' },
      { status: 500 },
    );
  }
}
