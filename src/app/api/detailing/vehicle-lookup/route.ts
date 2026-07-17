import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

/** Trim-or-null a raw DB value. */
const s = (v: unknown): string | null => (v == null || String(v).trim() === '' ? null : String(v).trim());

/**
 * GET /api/detailing/vehicle-lookup?plate=SNU8247B
 * Fleet-listing autofill for the Add New Job modal: model + company (and PIC
 * contract holder) for a plate, so typing the vehicle number populates the
 * rest of the form.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const plate = (request.nextUrl.searchParams.get('plate') ?? '').trim().toUpperCase().slice(0, 20);
    if (!plate) return NextResponse.json({ success: false, error: 'plate required' }, { status: 400 });

    const pool = await getReadPool();
    const result = await pool.request()
      .input('p', sql.NVarChar(50), plate)
      .query(`
        SELECT TOP 1 vehicle_no, model, customer_name, pic_contract, cce_customer,
               servicing_interval_months, servicing_interval_km, next_servicing_date,
               servicing_due_month, servicing_due_year, lta_open_date, lta_due_date,
               vep_install, obu_number
        FROM fc_fleet_listing
        WHERE UPPER(LTRIM(RTRIM(vehicle_no))) = @p
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;

    if (!row) return NextResponse.json({ success: true, data: null });

    const customerName = s(row.customer_name);
    const company = customerName && customerName.toUpperCase() !== 'IDLE' ? customerName : null;
    return NextResponse.json({
      success: true,
      data: {
        vehicleNumber: s(row.vehicle_no),
        vehicleModel: s(row.model),
        company,
        picContract: s(row.pic_contract),
        cce: s(row.cce_customer),
        // Servicing & compliance snapshot for the Add Job side panel.
        intervalMonths: s(row.servicing_interval_months),
        intervalKm: s(row.servicing_interval_km),
        nextServicingDate: s(row.next_servicing_date),
        dueMonth: s(row.servicing_due_month),
        dueYear: s(row.servicing_due_year),
        ltaOpenDate: s(row.lta_open_date),
        ltaDueDate: s(row.lta_due_date),
        vepInstall: s(row.vep_install),
        obuNumber: s(row.obu_number),
      },
    });
  } catch (error) {
    console.error('[detailing vehicle-lookup] failed:', error);
    return NextResponse.json({ success: false, error: 'Lookup failed' }, { status: 500 });
  }
}
