import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    // Open to every logged-in user pre-v2, so no legacyRoles.
    await requireModuleView(request, 'customers');

    const { code } = await params;
    const pool = await getReadPool();
    const result = await pool.request()
      .input('code', sql.VarChar(50), code)
      .query(`
        SELECT a.agreement, a.status, a.startdate, a.enddate, a.salesman, a.asset_num,
               a.bill_cycle, a.period_of_hire, a.unit_rate, a.rental_amount, a.deposit_amount,
               a.advance_bill_count, a.last_bill_date, a.transport_charges, a.liquidated_damage,
               a.delivery_order_no, a.customer_po_no, a.credit_note,
               a.third_party_damage, a.third_party_excess, a.own_damage_excess,
               a.malaysia_excess, a.windscreen_excess, a.asset_registration_no,
               a.airside_insurance, a.collision_damage, a.personal_accident_insurance, a.gst_rate,
               v.model        AS vehicle_model,
               v.vehicle_type AS vehicle_type,
               v.vehicle_class AS vehicle_class,
               v.location     AS vehicle_location
        FROM fc_agreements a
        LEFT JOIN vehicles v ON v.vehicle_number = a.asset_num
        WHERE a.customer_code = @code
        ORDER BY a.agreement
      `);

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      agreement: r.agreement,
      status: r.status,
      startDate: r.startdate,
      endDate: r.enddate,
      salesman: r.salesman,
      assetNum: r.asset_num,
      billCycle: r.bill_cycle,
      periodOfHire: r.period_of_hire,
      unitRate: r.unit_rate,
      rentalAmount: r.rental_amount,
      depositAmount: r.deposit_amount,
      advanceBillCount: r.advance_bill_count,
      lastBillDate: r.last_bill_date,
      transportCharges: r.transport_charges,
      liquidatedDamage: r.liquidated_damage,
      deliveryOrderNo: r.delivery_order_no,
      customerPoNo: r.customer_po_no,
      creditNote: r.credit_note,
      thirdPartyDamage: r.third_party_damage,
      thirdPartyExcess: r.third_party_excess,
      ownDamageExcess: r.own_damage_excess,
      malaysiaExcess: r.malaysia_excess,
      windscreenExcess: r.windscreen_excess,
      assetRegistrationNo: r.asset_registration_no,
      airsideInsurance: r.airside_insurance,
      collisionDamage: r.collision_damage,
      personalAccidentInsurance: r.personal_accident_insurance,
      gstRate: r.gst_rate,
      vehicleModel: r.vehicle_model,
      vehicleType: r.vehicle_type,
      vehicleClass: r.vehicle_class,
      vehicleLocation: r.vehicle_location,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
