import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';

/**
 * POST /api/vehicle-availability/move-to-pool
 *
 * Move a vehicle from the Vehicle Availability register into the Replacement
 * Pool: creates an fc_replacement_pool row from the availability data (status
 * 'Available', plate-deduplicated) and removes the fc_vehicle_availability
 * row. Note: the availability register is full-replace on Excel import, so a
 * subsequent workbook upload that still lists the vehicle will re-add it
 * there — the pool row is unaffected either way (upload upserts by plate).
 */

const bodySchema = z.object({
  id: z.number().int().positive(),
  /** Target pool category (allocation band); omitted = Unallocated. */
  category: z.string().trim().max(60).optional(),
});

/** Parse "yyyy-mm-dd..." date-ish text to a Date, else null (register stores dates as text). */
function toDate(v: string | null): Date | null {
  if (!v) return null;
  const m = v.trim().match(/^\d{4}-\d{2}-\d{2}/);
  if (!m) return null;
  const d = new Date(m[0]);
  return isNaN(d.getTime()) ? null : d;
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'vehicle-availability', 'move', {
      legacyRoles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce', 'traffic_controller'],
    });

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid body' }, { status: 400 });
    }
    const { id, category } = parsed.data;

    const pool = await getPool();

    const rowResult = await pool.request()
      .input('id', sql.Int, id)
      .query('SELECT * FROM fc_vehicle_availability WHERE id = @id');
    const row = rowResult.recordset[0] as Record<string, string | null> | undefined;
    if (!row) return NextResponse.json({ success: false, error: 'Row not found' }, { status: 404 });
    const vehicleNo = String(row.vehicle_no ?? '').trim().toUpperCase();
    if (!vehicleNo) {
      return NextResponse.json({ success: false, error: 'Row has no vehicle number' }, { status: 400 });
    }

    const dupe = await pool.request()
      .input('veh', sql.NVarChar(50), vehicleNo)
      .query('SELECT TOP 1 id FROM fc_replacement_pool WHERE UPPER(vehicle) = @veh');
    if (dupe.recordset.length > 0) {
      return NextResponse.json(
        { success: false, error: `${vehicleNo} is already in the Replacement Pool` },
        { status: 409 },
      );
    }

    const poolId = `rp_${randomBytes(12).toString('hex')}`;
    const mileageNum = Number(String(row.mileage ?? '').replace(/,/g, ''));
    await pool.request()
      .input('id', sql.NVarChar(100), poolId)
      .input('vehicle', sql.NVarChar(50), vehicleNo)
      .input('obu', sql.NVarChar(100), row.obu_unit)
      .input('mm', sql.NVarChar(255), row.make_model)
      .input('colour', sql.NVarChar(50), row.colour)
      .input('ord', sql.Date, toDate(row.ord_date))
      .input('mileage', sql.Int, Number.isFinite(mileageNum) && row.mileage ? Math.round(mileageNum) : null)
      .input('location', sql.NVarChar(100), row.location ? String(row.location).slice(0, 100) : null)
      .input('cpl', sql.NVarChar(100), row.car_park_location ? String(row.car_park_location).slice(0, 100) : null)
      .input('remarks', sql.NVarChar(1000), row.remarks ? String(row.remarks).slice(0, 1000) : null)
      .input('vep', sql.NVarChar(50), row.vep_install ? String(row.vep_install).slice(0, 50) : null)
      .input('camera', sql.NVarChar(50), row.in_car_camera ? String(row.in_car_camera).slice(0, 50) : null)
      .input('own', sql.NVarChar(100), row.ownership ? String(row.ownership).slice(0, 100) : null)
      .input('le', sql.NVarChar(100), row.le ? String(row.le).slice(0, 100) : null)
      .input('category', sql.NVarChar(60), category ?? null)
      .query(`
        INSERT INTO fc_replacement_pool (
          id, vehicle, obu_unit, make_model, colour, ord, status, mileage,
          location, car_park_location, remarks, vep_install, in_car_camera,
          ownership, le, category, created_at, updated_at
        ) VALUES (
          @id, @vehicle, @obu, @mm, @colour, @ord, 'Available', @mileage,
          @location, @cpl, @remarks, @vep, @camera, @own, @le, @category, GETDATE(), GETDATE()
        )
      `);

    await pool.request()
      .input('id', sql.Int, id)
      .query('DELETE FROM fc_vehicle_availability WHERE id = @id');

    // Audit — best-effort, non-blocking.
    logPatchAudit(
      user,
      'replacements',
      'fc_replacement_pool',
      poolId,
      { vehicle: vehicleNo, movedFrom: 'vehicle-availability' },
      { vehicle: 'vehicle', movedFrom: 'moved_from' },
    ).catch((e) => console.error('[move-to-pool] audit failed:', e));

    return NextResponse.json({ success: true, data: { poolId, vehicle: vehicleNo } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[move-to-pool]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
