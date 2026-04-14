import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, sql } from '@/lib/db';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { code } = await params;
    const pool = await getReadPool();
    const result = await pool.request()
      .input('code', sql.VarChar(50), code)
      .query(`
        SELECT agreement, status, startdate, enddate, salesman, asset_num,
               bill_cycle, period_of_hire, unit_rate, rental_amount, deposit_amount,
               advance_bill_count, last_bill_date, transport_charges, liquidated_damage,
               delivery_order_no, customer_po_no, credit_note,
               third_party_damage, third_party_excess, own_damage_excess,
               airside_insurance, collision_damage, personal_accident_insurance, gst_rate
        FROM fc_agreements
        WHERE customer_code = @code
        ORDER BY agreement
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
      airsideInsurance: r.airside_insurance,
      collisionDamage: r.collision_damage,
      personalAccidentInsurance: r.personal_accident_insurance,
      gstRate: r.gst_rate,
    }));

    return NextResponse.json({ success: true, data });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
