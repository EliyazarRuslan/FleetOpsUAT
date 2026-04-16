import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import { filterEditableFields } from '@/server/fieldPermissions';
import { syncDetailingToWorkshop } from '@/server/sync/detailingToWorkshop';

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const url = new URL(request.url);
    const date = url.searchParams.get('date') || new Date().toISOString().split('T')[0];
    const pic = url.searchParams.get('pic') || '';
    const search = url.searchParams.get('q') || '';

    const pool = await getReadPool();
    const req = pool.request();
    req.input('date', sql.VarChar(10), date);

    const conditions = ['job_date = @date'];
    let pi = 0;
    if (pic) { req.input(`pic${pi}`, sql.VarChar(100), `%${pic}%`); conditions.push(`job_pic LIKE @pic${pi}`); pi++; }
    if (search) { req.input(`q${pi}`, sql.VarChar(100), `%${search}%`); conditions.push(`(vehicle_number LIKE @q${pi} OR company LIKE @q${pi} OR job_scope LIKE @q${pi} OR username LIKE @q${pi})`); }

    const result = await req.query(`
      SELECT * FROM fc_detailing_jobs
      WHERE ${conditions.join(' AND ')}
      ORDER BY
        CASE time_slot WHEN '0930' THEN 1 WHEN '1130' THEN 2 WHEN '1330' THEN 3 WHEN 'RETURNS' THEN 4 WHEN 'WAITLIST' THEN 5 ELSE 6 END,
        slot_order
    `);

    // Group by time_slot
    const slots: Record<string, Record<string, unknown>[]> = { '0930': [], '1130': [], '1330': [], 'RETURNS': [], 'WAITLIST': [] };
    for (const r of result.recordset) {
      const slot = r.time_slot || '0930';
      if (!slots[slot]) slots[slot] = [];
      slots[slot].push({
        id: r.id, sn: r.sn, jobType: r.job_type, pitstopOrderId: r.pitstop_order_id,
        jobPic: r.job_pic, username: r.username, contactNumber: r.contact_number,
        vehicleNumber: r.vehicle_number, vehicleModel: r.vehicle_model,
        replacementVehicle: r.replacement_vehicle, replacementVehicleModel: r.replacement_vehicle_model,
        backToBack: r.back_to_back, company: r.company, address: r.address,
        jobTime: r.job_time, jobScope: r.job_scope, sendToWorkshop: r.send_to_workshop,
        pickUpBy: r.pick_up_by, retBy: r.ret_by, remarks: r.remarks,
        rplVehLocation: r.rpl_veh_location, userEmail: r.user_email,
        detailId: r.detail_id, detailLink: r.detail_link,
        jobTiming: r.job_timing, jobCreationDate: r.job_creation_date,
        dateOfActualDetail: r.date_of_actual_detail, status: r.status,
        taskStatus: r.task_status || '',
      });
    }

    // Get day summary
    const summaryResult = await pool.request()
      .input('date', sql.VarChar(10), date)
      .query(`
        SELECT
          COUNT(*) AS total,
          COUNT(DISTINCT job_pic) AS picCount,
          SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed
        FROM fc_detailing_jobs WHERE job_date = @date
      `);
    const summary = summaryResult.recordset[0] || { total: 0, picCount: 0, completed: 0 };

    // Get PIC list for filter
    const picResult = await pool.request()
      .input('date', sql.VarChar(10), date)
      .query(`SELECT DISTINCT job_pic FROM fc_detailing_jobs WHERE job_date = @date AND job_pic IS NOT NULL ORDER BY job_pic`);
    const pics = picResult.recordset.map((r: Record<string, unknown>) => r.job_pic);

    return NextResponse.json({
      success: true,
      data: { date, slots, summary, pics },
    });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

// PATCH — update any field on a detailing job
const EDITABLE_FIELDS: Record<string, string> = {
  jobType: 'job_type', pitstopOrderId: 'pitstop_order_id', jobPic: 'job_pic',
  username: 'username', contactNumber: 'contact_number', vehicleNumber: 'vehicle_number',
  vehicleModel: 'vehicle_model', replacementVehicle: 'replacement_vehicle',
  replacementVehicleModel: 'replacement_vehicle_model', backToBack: 'back_to_back',
  company: 'company', address: 'address', jobTime: 'job_time', jobScope: 'job_scope',
  sendToWorkshop: 'send_to_workshop', pickUpBy: 'pick_up_by', retBy: 'ret_by',
  remarks: 'remarks', rplVehLocation: 'rpl_veh_location', userEmail: 'user_email',
  detailId: 'detail_id', jobTiming: 'job_timing', status: 'status',
  jobDate: 'job_date', timeSlot: 'time_slot', taskStatus: 'task_status',
};

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    const { id, ...rawFields } = body;
    if (!id) return NextResponse.json({ success: false, error: 'id required' }, { status: 400 });

    // Filter fields by role permissions
    const { allowed: fields, denied } = await filterEditableFields(user.role, 'detailing', rawFields, EDITABLE_FIELDS);
    if (denied.length > 0 && Object.keys(fields).length === 0) {
      return NextResponse.json({ success: false, error: `No permission to edit: ${denied.join(', ')}` }, { status: 403 });
    }

    const pool = await getPool();
    const req = pool.request();
    req.input('id', sql.VarChar(100), id);

    const setClauses: string[] = [];
    let pi = 0;
    for (const [key, value] of Object.entries(fields)) {
      const col = EDITABLE_FIELDS[key];
      if (!col) continue;
      const p = `p${pi++}`;
      setClauses.push(`${col} = @${p}`);
      req.input(p, sql.NVarChar, value == null ? null : String(value));
    }

    if (setClauses.length === 0) return NextResponse.json({ success: false, error: 'No valid fields' }, { status: 400 });
    setClauses.push('updated_at = GETDATE()');

    await req.query(`UPDATE fc_detailing_jobs SET ${setClauses.join(', ')} WHERE id = @id`);

    // Sync to Workshop if sendToWorkshop or vehicleNumber was touched
    if ('sendToWorkshop' in fields || 'vehicleNumber' in fields) {
      try {
        await syncDetailingToWorkshop(id);
      } catch (syncErr) {
        // Non-critical — don't fail the PATCH if workshop sync fails
        console.error('[detailing PATCH] workshop sync failed:', syncErr);
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

// POST — create new detailing job
export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const body = await request.json();
    const { date, timeSlot, ...fields } = body;
    if (!date || !timeSlot) return NextResponse.json({ success: false, error: 'date and timeSlot required' }, { status: 400 });

    const pool = await getPool();

    // Enforce slot limits — auto-redirect to WAITLIST if full
    const SLOT_LIMITS: Record<string, number> = { '0930': 9, '1130': 9, '1330': 7 };
    let effectiveSlot = timeSlot;
    const limit = SLOT_LIMITS[timeSlot];
    if (limit) {
      const countResult = await pool.request()
        .input('d', sql.VarChar(10), date)
        .input('s', sql.VarChar(30), timeSlot)
        .query('SELECT COUNT(*) AS cnt FROM fc_detailing_jobs WHERE job_date = @d AND time_slot = @s');
      const count = countResult.recordset[0]?.cnt || 0;
      if (count >= limit) {
        effectiveSlot = 'WAITLIST';
      }
    }

    // Get next slot_order
    const orderResult = await pool.request()
      .input('date', sql.VarChar(10), date)
      .input('slot', sql.VarChar(30), effectiveSlot)
      .query('SELECT ISNULL(MAX(slot_order), 0) + 1 AS next_order FROM fc_detailing_jobs WHERE job_date = @date AND time_slot = @slot');
    const nextOrder = orderResult.recordset[0]?.next_order || 1;

    const id = `c${Date.now().toString(36)}${require('crypto').randomBytes(8).toString('hex')}`;

    const columns = ['id', 'job_date', 'time_slot', 'slot_order'];
    const values = [`@id`, `@date`, `@slot`, String(nextOrder)];
    const req = pool.request();
    req.input('id', sql.VarChar(100), id);
    req.input('date', sql.VarChar(10), date);
    req.input('slot', sql.VarChar(30), effectiveSlot);

    let pi = 0;
    for (const [key, value] of Object.entries(fields)) {
      const col = EDITABLE_FIELDS[key];
      if (!col || !value) continue;
      const p = `p${pi++}`;
      columns.push(col);
      values.push(`@${p}`);
      req.input(p, sql.NVarChar, String(value));
    }

    await req.query(`INSERT INTO fc_detailing_jobs (${columns.join(', ')}) VALUES (${values.join(', ')})`);

    // Sync to Workshop if sendToWorkshop was provided
    if (fields.sendToWorkshop) {
      try {
        await syncDetailingToWorkshop(id);
      } catch (syncErr) {
        console.error('[detailing POST] workshop sync failed:', syncErr);
      }
    }

    const movedToWaitlist = effectiveSlot !== timeSlot;
    return NextResponse.json({ success: true, data: { id, movedToWaitlist, effectiveSlot } }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
