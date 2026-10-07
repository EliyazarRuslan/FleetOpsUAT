/**
 * /api/fleet/[id]/servicing — Last Servicing correction on the Fleet row.
 *
 * The generic PATCH /api/fleet is a field-map editor (any granted key, any
 * text). A servicing correction is a different shape — two figures that must
 * move together, a mandatory reason, an odometer sanity check and a derived
 * next-servicing — so it gets its own route gated by the sensitive
 * `fleet-listing::correct-servicing` action rather than a field grant.
 *
 * Writes go to the legacy master (fc_fleet_listing — the Start-sheet floor and
 * the fleet sheet read from here). docs/fleet-cascade-map.md lists no servicing
 * cascade; the typed `vehicle_servicing` table (what the Maintenance dashboard
 * prefers when a routine row exists) is mirrored best-effort — UPDATE only,
 * never INSERT, so a plate without a typed row stays legacy-only.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { getPool, sql } from '@/lib/db';
import { formatKm, parseMileage } from '@/lib/mileage';
import { todaySg } from '@/lib/sgTime';
import { requireModuleAction } from '@/server/accessControl';
import { logRowDiffAudit } from '@/server/audit';
import { deriveNextServicing } from '@/server/fleet/lastServicing';
import type { Role } from '@/types/auth';

const LEGACY_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce', 'manager'];
const MAX_LAST_SERVICING_KM = 999_999;
const MIN_REASON = 10;
const MAX_REASON = 500;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Audit field → column, the two figures a correction moves. */
const AUDIT_FIELDS = { lastServicingMileage: 'last_servicing_mileage', lastServicingDate: 'last_servicing_date' } as const;

const bodySchema = z.object({
  lastServicingMileage: z.number().int().min(0).max(MAX_LAST_SERVICING_KM),
  lastServicingDate: z.string().regex(ISO_DATE, 'Date must be yyyy-mm-dd'),
  reason: z.string().trim().min(MIN_REASON, `Reason must be at least ${MIN_REASON} characters`).max(MAX_REASON),
  acknowledgeAboveOdometer: z.boolean().optional(),
});

interface ListingRow {
  id: string;
  vehicle_no: string | null;
  last_servicing_mileage: string | null;
  last_servicing_date: string | null;
  servicing_interval_km: string | null;
  servicing_interval_months: string | null;
}

interface LatestOdometer {
  latestOdometerKm: number;
  latestOdometerAt: string | null;
}

type Pool = Awaited<ReturnType<typeof getPool>>;

async function loadListing(pool: Pool, id: string): Promise<ListingRow | null> {
  const r = await pool.request().input('id', sql.NVarChar(100), id).query<ListingRow>(`
    SELECT id, vehicle_no, last_servicing_mileage, last_servicing_date,
           servicing_interval_km, servicing_interval_months
    FROM fc_fleet_listing WHERE id = @id
  `);
  return r.recordset[0] ?? null;
}

/** Highest customer-vehicle odometer the CCRs have filed for the plate, any stage. */
async function loadLatestOdometer(pool: Pool, plate: string): Promise<LatestOdometer | null> {
  const r = await pool.request().input('plate', sql.NVarChar(20), plate).query<{ odometer_km: number; captured_at: Date | null }>(`
    SELECT TOP 1 odometer_km, captured_at
    FROM fc_vehicle_readings
    WHERE vehicle_no = @plate AND role = 'USER' AND odometer_km IS NOT NULL
    ORDER BY odometer_km DESC, captured_at DESC
  `);
  const row = r.recordset[0];
  if (!row) return null;
  const at = row.captured_at ? new Date(row.captured_at) : null;
  return { latestOdometerKm: Number(row.odometer_km), latestOdometerAt: at && !Number.isNaN(at.getTime()) ? at.toISOString() : null };
}

/** Best-effort mirror into the typed master; a plate without a routine row is left alone. */
async function mirrorVehicleServicing(
  pool: Pool,
  a: { plate: string; lastKm: number; lastDate: string; nextKm: number | null; nextDate: string | null },
): Promise<void> {
  try {
    await pool.request()
      .input('plate', sql.NVarChar(50), a.plate)
      .input('lastKm', sql.Int, a.lastKm)
      .input('lastDate', sql.DateTime2, new Date(`${a.lastDate}T00:00:00`))
      .input('nextKm', sql.Int, a.nextKm)
      .input('nextDate', sql.DateTime2, a.nextDate ? new Date(`${a.nextDate}T00:00:00`) : null)
      .query(`
        UPDATE s SET last_service_km = @lastKm, last_service_date = @lastDate,
                     next_service_km = COALESCE(@nextKm, s.next_service_km),
                     next_service_date = COALESCE(@nextDate, s.next_service_date),
                     updated_at = GETDATE()
        FROM vehicle_servicing s
        INNER JOIN vehicles v ON v.id = s.vehicle_id
        WHERE UPPER(LTRIM(RTRIM(v.vehicle_number))) = UPPER(@plate)
          AND UPPER(LTRIM(RTRIM(s.servicing_type))) IN ('SERVICING', 'ROUTINE SERVICING', 'ROUTINE_SERVICING')
      `);
  } catch (err) {
    console.error('[fleet servicing PATCH] vehicle_servicing mirror failed:', err);
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireModuleAction(request, 'fleet-listing', 'correct-servicing', { legacyRoles: LEGACY_ROLES });
    const { id } = await params;
    const pool = await getPool();
    const row = await loadListing(pool, id);
    if (!row) return NextResponse.json({ success: false, error: 'Vehicle not found' }, { status: 404 });
    const latest = await loadLatestOdometer(pool, row.vehicle_no ?? row.id);
    return NextResponse.json({ success: true, data: latest ?? { latestOdometerKm: null, latestOdometerAt: null } });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    console.error('[fleet servicing GET]', err);
    return NextResponse.json({ success: false, error: 'Failed to load odometer' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireModuleAction(request, 'fleet-listing', 'correct-servicing', { legacyRoles: LEGACY_ROLES });
    const { id } = await params;

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
    }
    const { lastServicingMileage: lastKm, lastServicingDate: lastDate, reason, acknowledgeAboveOdometer } = parsed.data;
    if (lastDate > todaySg()) {
      return NextResponse.json({ success: false, error: 'Last servicing date cannot be in the future' }, { status: 400 });
    }

    const pool = await getPool();
    const row = await loadListing(pool, id);
    if (!row) return NextResponse.json({ success: false, error: 'Vehicle not found' }, { status: 404 });
    const plate = row.vehicle_no ?? row.id;

    const latest = await loadLatestOdometer(pool, plate);
    if (latest && lastKm > latest.latestOdometerKm && acknowledgeAboveOdometer !== true) {
      return NextResponse.json({
        success: false,
        error: `Mileage is above the latest odometer reading (${formatKm(latest.latestOdometerKm)} km). Confirm to proceed.`,
        latestOdometerKm: latest.latestOdometerKm,
      }, { status: 409 });
    }

    const next = deriveNextServicing({
      lastKm, lastDate, intervalKm: row.servicing_interval_km, intervalMonths: row.servicing_interval_months,
    });
    // AuthUser carries no display name; the email is what every other audit row stamps.
    const editedBy = user.email;
    const req = pool.request()
      .input('id', sql.NVarChar(100), row.id)
      .input('lastKm', sql.NVarChar(50), String(lastKm))
      .input('lastDate', sql.NVarChar(100), lastDate)
      .input('editedBy', sql.NVarChar(255), editedBy)
      .input('reason', sql.NVarChar(500), reason);
    const nextClauses: string[] = [];
    if (next.nextKm != null) {
      req.input('nextKm', sql.NVarChar(50), String(next.nextKm));
      nextClauses.push('next_servicing_mileage = @nextKm');
    }
    if (next.nextDate != null) {
      req.input('nextDate', sql.NVarChar(100), next.nextDate);
      nextClauses.push('next_servicing_date = @nextDate');
    }
    await req.query(`
      UPDATE fc_fleet_listing SET
        last_servicing_mileage = @lastKm, last_servicing_date = @lastDate,
        ${nextClauses.map((c) => `${c},`).join(' ')}
        last_servicing_source = 'MANUAL', last_servicing_edited_at = GETDATE(),
        last_servicing_edited_by = @editedBy, last_servicing_edit_reason = @reason,
        updated_at = GETDATE()
      WHERE id = @id
    `);

    await mirrorVehicleServicing(pool, { plate, lastKm, lastDate, nextKm: next.nextKm, nextDate: next.nextDate });

    const oldKm = parseMileage(row.last_servicing_mileage);
    const summary = `Last servicing corrected ${oldKm == null ? '—' : formatKm(oldKm)} → ${formatKm(lastKm)} km `
      + `(${row.last_servicing_date ?? '—'} → ${lastDate}) — ${reason}`;
    logRowDiffAudit(
      user, 'fleet-listing', 'fc_fleet_listing', row.id,
      { lastServicingMileage: String(lastKm), lastServicingDate: lastDate },
      { lastServicingMileage: row.last_servicing_mileage, lastServicingDate: row.last_servicing_date },
      AUDIT_FIELDS, summary,
    ).catch((e) => console.error('[fleet servicing PATCH] audit failed:', e));

    return NextResponse.json({
      success: true,
      data: {
        id: row.id,
        lastServicingMileage: String(lastKm),
        lastServicingDate: lastDate,
        nextServicingMileage: next.nextKm == null ? undefined : String(next.nextKm),
        nextServicingDate: next.nextDate ?? undefined,
        lastServicingSource: 'MANUAL',
        lastServicingEditedBy: editedBy,
        lastServicingEditReason: reason,
        latestOdometerKm: latest?.latestOdometerKm ?? null,
      },
    });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    console.error('[fleet servicing PATCH]', err);
    return NextResponse.json({ success: false, error: 'Servicing correction failed' }, { status: 500 });
  }
}
