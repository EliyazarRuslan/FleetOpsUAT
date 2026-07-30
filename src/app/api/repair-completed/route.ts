import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleView } from '@/server/accessControl';
import { getReadPool, sql } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, 'repair-completed');

    const url = new URL(request.url);
    const search = url.searchParams.get('q')?.trim() ?? '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') ?? '1'));
    const limit = Math.min(200, Math.max(10, parseInt(url.searchParams.get('limit') ?? '100')));
    const offset = (page - 1) * limit;

    const pool = await getReadPool();
    const req = pool.request();

    let where = "WHERE section = 'Repair Completed'";
    if (search) {
      req.input('q', sql.VarChar(200), `%${search}%`);
      where += ' AND (vehicle_number LIKE @q OR mx_accident_no LIKE @q OR current_customer LIKE @q OR workshop LIKE @q)';
    }

    // Count + data in parallel
    const countReq = pool.request();
    if (search) countReq.input('q', sql.VarChar(200), `%${search}%`);

    const [result, countResult] = await Promise.all([
      req.query(`
        SELECT *
        FROM fc_accident_cases
        ${where}
        ORDER BY updated_at DESC, date_of_accident DESC
        OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY
      `),
      countReq.query(`SELECT COUNT(*) AS total FROM fc_accident_cases ${where}`),
    ]);

    const total = countResult.recordset[0]?.total || 0;

    const data = result.recordset.map((r: Record<string, unknown>) => ({
      id: r.id,
      vehicleNumber: r.vehicle_number,
      section: r.section,
      sn: r.sn,
      accidentNo: r.mx_accident_no,
      orderId: r.order_id,
      dateOfAccident: r.date_of_accident,
      reportingDate: r.reporting_date,
      cce: r.cce,
      claimType: r.claim_type,
      description: r.description,
      excessAmount: r.excess_amount,
      cxInvoiceNo: r.cx_invoice_no,
      undertakingLetter: r.undertaking_letter,
      repairRemarks: r.repair_remarks,
      actionFollowUp: r.action_follow_up,
      remarks: r.remarks,
      workshop: r.workshop,
      estReady: r.est_ready_date,
      estNoDays: r.est_no_of_days,
      dateInWs: r.date_in_ws_raw,
      daysInWs: r.days_in_workshop,
      dateReturn: r.date_return_raw,
      noRplDays: r.no_of_rpl_days,
      reasonLongRepair: r.reason_long_repair,
      tpInsurance: r.tp_insurance,
      surveyorGivenDay: r.surveyor_given_day,
      towingClaimTp: r.towing_claim_tp,
      driverUser: r.driver_user,
      customer: r.customer,
      currentCustomer: r.current_customer,
      sale: r.sale,
      saleCode: r.sale_code,
      nextSvcDate: r.next_svc_date,
      servicingDaysToDue: r.servicing_days_to_due,
      vehicleType: r.vehicle_type,
      tmExcess: r.tm_excess,
      customerOdExcess: r.customer_od_excess,
      customerTpExcess: r.customer_tp_excess,
      mxStatus: r.mx_status,
      mxAccExcessCustomer: r.mx_acc_excess_customer,
      mxOdExcess: r.mx_od_excess,
      mxTpExcess: r.mx_tp_excess,
      malaysiaExcess: r.malaysia_excess,
      windscreenExcess: r.windscreen_excess,
    }));

    return NextResponse.json({ success: true, data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
