import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getReadPool, getPool, sql } from '@/lib/db';

/**
 * Standby Vehicle list — fc_standby_vehicles.
 *
 * A shared daily scratch list (workbook: "Daily Standby for Breakdown").
 * Entries are POINTERS ONLY: the vehicle stays in its own register (pool or
 * an availability tab); GET joins the live registers so the view always
 * shows current status. "Clear" (DELETE) empties the whole list.
 */

// cce + traffic_controller included: they run the day board and stage
// standby vehicles too (Lucia's report, 2026-07-23).
const ROLES = ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce', 'traffic_controller'] as const;

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const pool = await getReadPool();
    // Live lookup: pool row wins for pool-sourced entries, availability row
    // for register-sourced ones. OUTER APPLY + TOP 1 (preferring the entry's
    // own source tab) — a plain JOIN fans out when a plate exists in more
    // than one availability tab, duplicating the standby row.
    const result = await pool.request().query(`
      SELECT sv.id, sv.vehicle_no, sv.source, sv.category, sv.added_by, sv.created_at,
        COALESCE(rp.make_model, va.make_model) AS make_model,
        COALESCE(rp.colour, va.colour) AS colour,
        COALESCE(rp.status, va.status) AS status,
        COALESCE(rp.location, rp.car_park_location, va.location, va.car_park_location) AS location,
        va.source_tab AS availability_tab,
        CASE WHEN rp.id IS NOT NULL THEN 1 ELSE 0 END AS in_pool
      FROM fc_standby_vehicles sv
      OUTER APPLY (
        SELECT TOP 1 p.id, p.make_model, p.colour, p.status, p.location, p.car_park_location
        FROM fc_replacement_pool p
        WHERE UPPER(p.vehicle) = UPPER(sv.vehicle_no)
        ORDER BY p.id
      ) rp
      OUTER APPLY (
        SELECT TOP 1 a.make_model, a.colour, a.status, a.location, a.car_park_location, a.source_tab
        FROM fc_vehicle_availability a
        WHERE UPPER(a.vehicle_no) = UPPER(sv.vehicle_no)
        ORDER BY CASE WHEN a.source_tab = sv.source THEN 0 ELSE 1 END, a.id
      ) va
      ORDER BY sv.created_at DESC
    `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicleNo: r.vehicle_no,
      source: r.source,
      category: r.category,
      addedBy: r.added_by,
      createdAt: r.created_at,
      makeModel: r.make_model,
      colour: r.colour,
      status: r.status,
      location: r.location,
      currentTab: r.in_pool === 1 ? 'pool' : (r.availability_tab ?? null),
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const addSchema = z.object({
  vehicleNo: z
    .string()
    .trim()
    .min(1, 'Vehicle number is required')
    .max(50)
    .transform((v) => v.toUpperCase()),
  source: z.string().trim().max(40).optional(),
  /** Standby group picked at click time (workbook band, free text allowed). */
  category: z.string().trim().max(60).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'vehicle-availability', 'standby', { legacyRoles: [...ROLES] });

    const parsed = addSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const { vehicleNo, source, category } = parsed.data;

    const pool = await getPool();
    const dupe = await pool.request()
      .input('veh', sql.NVarChar(50), vehicleNo)
      .query('SELECT TOP 1 id FROM fc_standby_vehicles WHERE UPPER(vehicle_no) = @veh');
    if (dupe.recordset.length > 0) {
      // Idempotent add — clicking twice is a no-op, not an error.
      return NextResponse.json({ success: true, data: { alreadyListed: true } });
    }

    await pool.request()
      .input('veh', sql.NVarChar(50), vehicleNo)
      .input('source', sql.NVarChar(40), source ?? null)
      .input('category', sql.NVarChar(60), category ?? null)
      .input('by', sql.NVarChar(255), user.email ?? null)
      .query('INSERT INTO fc_standby_vehicles (vehicle_no, source, category, added_by) VALUES (@veh, @source, @category, @by)');

    return NextResponse.json({ success: true, data: { alreadyListed: false } }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[standby-vehicles POST]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

const patchSchema = z.object({
  id: z.number().int().positive(),
  category: z.string().trim().max(60),
});

/** PATCH — regroup a standby entry (inline category select on the tab). */
export async function PATCH(request: NextRequest) {
  try {
    await requireModuleAction(request, 'vehicle-availability', 'standby', { legacyRoles: [...ROLES] });
    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid body' }, { status: 400 });
    }
    const { id, category } = parsed.data;
    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.Int, id)
      .input('category', sql.NVarChar(60), category || null)
      .query('UPDATE fc_standby_vehicles SET category = @category WHERE id = @id; SELECT @@ROWCOUNT AS n;');
    const n = (result.recordset as Array<{ n: number }> | undefined)?.[0]?.n ?? 0;
    if (n === 0) return NextResponse.json({ success: false, error: 'Row not found' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[standby-vehicles PATCH]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/** Clear the whole standby list (the tab's "Clear" button). */
export async function DELETE(request: NextRequest) {
  try {
    await requireModuleAction(request, 'vehicle-availability', 'standby', { legacyRoles: [...ROLES] });
    const pool = await getPool();
    const result = await pool.request().query('DELETE FROM fc_standby_vehicles; SELECT @@ROWCOUNT AS n;');
    const n = (result.recordset as Array<{ n: number }> | undefined)?.[0]?.n ?? 0;
    return NextResponse.json({ success: true, data: { cleared: n } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[standby-vehicles DELETE]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
