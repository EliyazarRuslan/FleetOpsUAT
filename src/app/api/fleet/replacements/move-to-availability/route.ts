import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import { getOpenCoversOf, releaseCoverEvents } from '@/server/replacements/chain';
import { canonicalAvailabilityStatus } from '@/lib/availabilityStatus';

/**
 * POST /api/fleet/replacements/move-to-availability
 *
 * Reverse of move-to-pool: create an fc_vehicle_availability row (AVAILABLE
 * tab) from the pool data and remove the fc_replacement_pool row. Refused
 * while the vehicle is actively covering another vehicle (release it first —
 * set status off Replacement or swap it out).
 */

const bodySchema = z.object({
  id: z.string().min(1).max(100),
  /** Which availability tab receives the vehicle (default AVAILABLE). */
  targetTab: z.enum(['CLOSE_RENTAL', 'AVAILABLE', 'LOUST', 'LONG_TERM']).default('AVAILABLE'),
});

/** Date → ISO yyyy-mm-dd text (availability register stores dates as text). */
function toDateText(v: Date | string | null): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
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
    const { id, targetTab } = parsed.data;

    const pool = await getPool();

    const rowResult = await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('SELECT * FROM fc_replacement_pool WHERE id = @id');
    const row = rowResult.recordset[0] as Record<string, unknown> | undefined;
    if (!row) return NextResponse.json({ success: false, error: 'Row not found' }, { status: 404 });

    const vehicleNo = String(row.vehicle ?? '').trim().toUpperCase();
    if (!vehicleNo) {
      return NextResponse.json({ success: false, error: 'Row has no vehicle number' }, { status: 400 });
    }
    // Open events are the truth (a cover may hold several roots); the pool
    // column is the legacy fallback for assignments that predate the table.
    const openRoots = (await getOpenCoversOf(pool, vehicleNo)).map((o) => o.rootVehicle);
    const legacyRoot = row.replacement_for != null ? String(row.replacement_for).trim() : '';
    const covering = openRoots.length > 0 ? openRoots : legacyRoot ? [legacyRoot] : [];
    if (covering.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error: `${vehicleNo} is currently covering ${covering.join(', ')} — release or swap it first`,
        },
        { status: 409 },
      );
    }

    const dupe = await pool.request()
      .input('veh', sql.NVarChar(20), vehicleNo)
      .query('SELECT TOP 1 id FROM fc_vehicle_availability WHERE UPPER(vehicle_no) = @veh');
    if (dupe.recordset.length > 0) {
      return NextResponse.json(
        { success: false, error: `${vehicleNo} is already in the Vehicle Availability register` },
        { status: 409 },
      );
    }

    // Pool status carries over when it exists in the availability legend.
    const status = canonicalAvailabilityStatus(String(row.status ?? '')) ?? 'Available';

    await pool.request()
      .input('veh', sql.NVarChar(20), vehicleNo)
      .input('obu', sql.NVarChar(50), row.obu_unit ? String(row.obu_unit).slice(0, 50) : null)
      .input('mm', sql.NVarChar(255), row.make_model ? String(row.make_model).slice(0, 255) : null)
      .input('colour', sql.NVarChar(50), row.colour ? String(row.colour).slice(0, 50) : null)
      .input('ord', sql.NVarChar(20), toDateText(row.ord as Date | null))
      .input('status', sql.NVarChar(60), status)
      .input('mileage', sql.NVarChar(120), row.mileage != null ? String(row.mileage) : null)
      .input('dateOut', sql.NVarChar(20), toDateText(row.date_out as Date | null))
      .input('ready', sql.NVarChar(30), toDateText(row.date_ready_to_return as Date | null))
      .input('remarks', sql.NVarChar(sql.MAX), row.remarks ? String(row.remarks) : null)
      .input('cpl', sql.NVarChar(120), row.car_park_location ? String(row.car_park_location).slice(0, 120) : null)
      .input('camera', sql.NVarChar(60), row.in_car_camera ? String(row.in_car_camera).slice(0, 60) : null)
      .input('own', sql.NVarChar(120), row.ownership ? String(row.ownership).slice(0, 120) : null)
      .input('loc', sql.NVarChar(120), row.location ? String(row.location).slice(0, 120) : null)
      .input('le', sql.NVarChar(60), row.le ? String(row.le).slice(0, 60) : null)
      .input('cust', sql.NVarChar(255), row.customer ? String(row.customer).slice(0, 255) : null)
      .input('vep', sql.NVarChar(60), row.vep_install ? String(row.vep_install).slice(0, 60) : null)
      .input('tab', sql.NVarChar(20), targetTab)
      // Grouping bands are tab-specific; only the AVAILABLE tab gets a default category.
      .input('category', sql.NVarChar(60), targetTab === 'AVAILABLE' ? 'Available' : null)
      .query(`
        INSERT INTO fc_vehicle_availability (
          source_tab, category, vehicle_no, obu_unit, make_model, colour,
          ord_date, status, mileage, date_out, date_ready_to_return, remarks,
          car_park_location, in_car_camera, ownership, location, le, customer,
          vep_install
        ) VALUES (
          @tab, @category, @veh, @obu, @mm, @colour,
          @ord, @status, @mileage, @dateOut, @ready, @remarks,
          @cpl, @camera, @own, @loc, @le, @cust,
          @vep
        )
      `);

    await pool.request()
      .input('id', sql.NVarChar(100), id)
      .query('DELETE FROM fc_replacement_pool WHERE id = @id');

    // Defensive: close any stray open chain events for this plate.
    await releaseCoverEvents(pool, vehicleNo, user.email, status);

    // Audit — best-effort, non-blocking.
    logPatchAudit(
      user,
      'vehicle-availability',
      'fc_vehicle_availability',
      vehicleNo,
      { vehicle: vehicleNo, movedFrom: 'replacement-pool' },
      { vehicle: 'vehicle_no', movedFrom: 'moved_from' },
    ).catch((e) => console.error('[move-to-availability] audit failed:', e));

    return NextResponse.json({ success: true, data: { vehicle: vehicleNo } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[move-to-availability]', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed' },
      { status: 500 },
    );
  }
}
