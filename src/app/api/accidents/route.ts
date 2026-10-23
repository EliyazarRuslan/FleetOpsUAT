import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { z } from 'zod';
import { rolesOf } from '@/types/auth';
import { getUserFromRequest, requireRole, AuthError } from '@/lib/auth';
import { getReadPool, getPool, sql } from '@/lib/db';
import { filterEditableFields, canEditField, canViewModule, canCreateInModule } from '@/server/fieldPermissions';
import {
  ACCIDENT_ACTIONS,
  applyAccidentAction,
  isValidSection,
  registerOfSection,
  remarkImpliedAction,
  REGISTER_SECTIONS,
  REGISTER_TABS,
  sectionMoveActions,
  type AccidentRegister,
} from '@/lib/accidentCases';
import { logPatchAudit } from '@/server/audit';
import { loadCceNormalizer } from '@/server/imports/nameNormalization';
import { requireAccidentActions } from '@/server/accidents/lifecyclePermissions';
import { syncIncidentStatus } from '@/server/accidents/statusSync';
import { staffMay } from '@/server/accidents/web/http';
import { accidentCreateSchema } from './createSchema';
import type { ConnectionPool } from 'mssql';

/**
 * Accident module API — Backlog / Repair Done registers over the EXISTING
 * fc_accident_cases table (shared with the Fleet Accidents tab, Workshop
 * sync and Repair Completed module; `section` is the grouping column).
 *
 * Lifecycle transitions (repair done → pending billing → billed → MX closed)
 * run through the PATCH `action` field so the move logic lives in ONE place
 * (src/lib/accidentCases.ts) instead of hand-moving rows like the workbook.
 * Day counts are computed here (DATEDIFF) — the workbook's formulas were
 * broken, so they are deliberately not imported.
 */

const ROLES = ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce'] as const;

const TAB_DB: Record<string, AccidentRegister> = Object.fromEntries(
  REGISTER_TABS.map((t) => [t.key, t.db]),
) as Record<string, AccidentRegister>;

const querySchema = z.object({
  tab: z.enum(['backlog', 'repair-done']),
  q: z.string().trim().max(120).optional(),
  section: z.string().trim().max(200).optional(),
  cce: z.string().trim().max(100).optional(),
  claimType: z.string().trim().max(20).optional(),
});

interface AccidentStats {
  total: number;
  bySection: Record<string, number>;
  byClaimType: Record<string, number>;
  byCce: Record<string, number>;
  overdue: number;
  inWorkshop: number;
}

/**
 * Standardize a CCE value to the fc_cce_users roster spelling (same helper
 * as the fleet Excel upload), plus a unique-prefix fallback for short forms
 * like "MD" → MDSUHAIMI that sit below the normalizer's 3-char rule. No
 * unique match → keep the typed value verbatim.
 */
async function normalizeCce(pool: ConnectionPool, raw: string | null): Promise<string | null> {
  if (!raw) return raw;
  const rosterRes = await pool.request().query('SELECT cce FROM fc_cce_users WHERE active = 1');
  const roster = (rosterRes.recordset as Array<{ cce: string | null }>).flatMap((r) =>
    r.cce ? [String(r.cce)] : [],
  );
  const normalized = (await loadCceNormalizer(pool))(raw);
  if (normalized && normalized !== raw) return normalized;
  const token = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (token.length >= 2) {
    const hits = roster.filter((r) => r.toUpperCase().replace(/[^A-Z0-9]/g, '').startsWith(token));
    if (hits.length === 1) return hits[0];
  }
  return raw;
}

function mapRow(r: Record<string, unknown>) {
  return {
    id: r.id,
    section: r.section,
    mxAccidentNo: r.mx_accident_no,
    orderId: r.order_id,
    vehicleNo: r.vehicle_number,
    vehicleModel: r.vehicle_type,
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
    estReadyDate: r.est_ready_date,
    dateInWs: r.date_in_workshop,
    dateReturn: r.date_return,
    tpInsurance: r.tp_insurance,
    userDriver: r.driver_user,
    customer: r.current_customer ?? r.customer,
    sale: r.sale,
    mxStatus: r.mx_status,
    repairDoneAt: r.repair_done_at,
    billedAt: r.billed_at,
    mxClosedAt: r.mx_closed_at,
    daysInWs: r.days_in_ws,
    isOverdue: r.is_overdue === 1,
  };
}

/** SQL literal list of a register's section values (constants, not user input). */
function sectionList(register: AccidentRegister): string {
  return REGISTER_SECTIONS[register].map((s) => `'${s.key.replace(/'/g, "''")}'`).join(', ');
}

// A case counts as overdue while its estimated ready date has passed and the
// repair is still open in the Backlog register.
function overdueSql(prefix: string): string {
  return `
  CASE WHEN ${prefix}est_ready_date IS NOT NULL
        AND ${prefix}est_ready_date < CAST(GETDATE() AS DATE)
        AND ${prefix}repair_done_at IS NULL
        AND (${prefix}section IS NULL OR ${prefix}section NOT IN (${sectionList('REPAIR_DONE')}))
       THEN 1 ELSE 0 END`;
}

const orNull = (v?: string) => (v ? v : null);

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    if (!(await canViewModule(rolesOf(user), 'accidents'))) {
      return NextResponse.json({ success: false, error: 'No permission to view accident cases' }, { status: 403 });
    }

    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      tab: url.searchParams.get('tab') ?? undefined,
      q: url.searchParams.get('q') ?? undefined,
      section: url.searchParams.get('section') ?? undefined,
      cce: url.searchParams.get('cce') ?? undefined,
      claimType: url.searchParams.get('claimType') ?? undefined,
    });
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Invalid query: tab must be backlog | repair-done' },
        { status: 400 },
      );
    }
    const { tab, q, section, cce, claimType } = parsed.data;
    const register = TAB_DB[tab];

    // Unknown/legacy sections still belong to the Backlog tab so no case can
    // ever disappear from both registers.
    const registerCondition = (prefix: string) =>
      register === 'REPAIR_DONE'
        ? `${prefix}section IN (${sectionList('REPAIR_DONE')})`
        : `(${prefix}section IS NULL OR ${prefix}section NOT IN (${sectionList('REPAIR_DONE')}))`;

    const pool = await getReadPool();
    const req = pool.request();

    const conditions: string[] = [registerCondition('ac.')];
    if (section) {
      req.input('section', sql.NVarChar(200), section);
      conditions.push('ac.section = @section');
    }
    if (cce) {
      req.input('cce', sql.NVarChar(100), cce);
      conditions.push('ac.cce = @cce');
    }
    if (claimType) {
      req.input('claim', sql.NVarChar(20), claimType);
      conditions.push('ac.claim_type = @claim');
    }
    if (q) {
      req.input('q', sql.NVarChar, `%${q}%`);
      conditions.push(
        '(ac.vehicle_number LIKE @q OR ac.mx_accident_no LIKE @q OR ac.current_customer LIKE @q OR ac.customer LIKE @q OR ac.description LIKE @q OR ac.workshop LIKE @q OR ac.cx_invoice_no LIKE @q)',
      );
    }

    // days_in_ws stops counting once the vehicle is returned.
    const result = await req.query(`
      SELECT ac.*,
        CASE WHEN ac.date_in_workshop IS NOT NULL
             THEN DATEDIFF(day, ac.date_in_workshop, COALESCE(ac.date_return, GETDATE()))
             ELSE NULL END AS days_in_ws,
        ${overdueSql('ac.')} AS is_overdue
      FROM fc_accident_cases ac
      WHERE ${conditions.join(' AND ')}
      ORDER BY ac.section, ac.updated_at DESC, ac.id DESC
    `);

    // Register-wide stats — ignore q/section/cce filters so KPI chips always
    // reflect the whole register.
    const statsResult = await pool.request().query(`
      SELECT section, claim_type, cce, COUNT(*) AS cnt,
        SUM(${overdueSql('')}) AS overdue,
        SUM(CASE WHEN date_in_workshop IS NOT NULL AND date_return IS NULL THEN 1 ELSE 0 END) AS in_ws
      FROM fc_accident_cases
      WHERE ${registerCondition('')}
      GROUP BY section, claim_type, cce
    `);

    const stats: AccidentStats = { total: 0, bySection: {}, byClaimType: {}, byCce: {}, overdue: 0, inWorkshop: 0 };
    for (const row of statsResult.recordset as Array<{
      section: string | null; claim_type: string | null; cce: string | null; cnt: number; overdue: number; in_ws: number;
    }>) {
      stats.total += row.cnt;
      stats.overdue += row.overdue;
      stats.inWorkshop += row.in_ws;
      const sec = row.section ?? 'Active Backlog';
      stats.bySection[sec] = (stats.bySection[sec] ?? 0) + row.cnt;
      if (row.claim_type) stats.byClaimType[row.claim_type] = (stats.byClaimType[row.claim_type] ?? 0) + row.cnt;
      if (row.cce) stats.byCce[row.cce] = (stats.byCce[row.cce] ?? 0) + row.cnt;
    }

    return NextResponse.json({ success: true, data: result.recordset.map(mapRow), stats });
  } catch (err) {
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/**
 * POST /api/accidents — log a new accident case.
 * New cases always start in the Backlog register; section defaults to
 * 'Active Backlog' and must be a Backlog section when supplied.
 * Body contract: ./createSchema.ts (plate format checked there).
 */
export async function POST(request: NextRequest) {
  try {
    const user = await requireRole(request, [...ROLES]);
    // Honors the Settings → Read & Write Access "Create" toggle (default allow).
    if (!(await canCreateInModule(rolesOf(user), 'accidents'))) {
      return NextResponse.json({ success: false, error: 'No permission to create accident cases' }, { status: 403 });
    }

    const parsed = accidentCreateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0].message }, { status: 400 });
    }
    const d = parsed.data;
    if (!isValidSection('BACKLOG', d.section)) {
      return NextResponse.json(
        { success: false, error: `Unknown group "${d.section}" for the Accident Backlog` },
        { status: 400 },
      );
    }

    const pool = await getPool();

    // One case per MX accident number — the workbook keys everything on it.
    if (d.mxAccidentNo) {
      const dupe = await pool.request()
        .input('mx', sql.NVarChar(50), d.mxAccidentNo)
        .query('SELECT TOP 1 id FROM fc_accident_cases WHERE mx_accident_no = @mx');
      if (dupe.recordset.length > 0) {
        return NextResponse.json(
          { success: false, error: `MX accident ${d.mxAccidentNo} already exists in the Accident module` },
          { status: 409 },
        );
      }
    }

    // Same id shape + vehicle_id lookup as POST /api/fleet/accidents.
    const id = `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
    const veh = await pool.request()
      .input('vn', sql.VarChar(50), d.vehicleNo)
      .query('SELECT id FROM vehicles WHERE vehicle_number = @vn');
    const vehicleId = (veh.recordset[0] as { id: string } | undefined)?.id ?? null;
    const cce = await normalizeCce(pool, orNull(d.cce?.toUpperCase()));

    await pool.request()
      .input('id', sql.VarChar(100), id)
      .input('vid', sql.VarChar(100), vehicleId)
      .input('veh', sql.VarChar(50), d.vehicleNo)
      .input('section', sql.NVarChar(200), d.section)
      .input('mx', sql.NVarChar(50), orNull(d.mxAccidentNo))
      .input('order_id', sql.NVarChar(100), orNull(d.orderId))
      .input('doa', sql.NVarChar(100), orNull(d.dateOfAccident))
      .input('rep', sql.NVarChar(100), orNull(d.reportingDate))
      .input('cce', sql.NVarChar(100), cce)
      .input('claim', sql.NVarChar(20), orNull(d.claimType?.toUpperCase()))
      .input('descr', sql.NVarChar(2000), orNull(d.description))
      .input('ws', sql.NVarChar(255), orNull(d.workshop))
      .input('cust', sql.NVarChar(500), orNull(d.customer))
      .input('vtype', sql.NVarChar(50), orNull(d.vehicleModel))
      .input('est', sql.DateTime2, orNull(d.estReadyDate))
      .input('inws', sql.DateTime2, orNull(d.dateInWs))
      .input('remarks', sql.NVarChar(1000), d.remarks ?? 'Repair not done')
      .query(`
        INSERT INTO fc_accident_cases (
          id, vehicle_id, vehicle_number, section, mx_accident_no, order_id,
          date_of_accident, reporting_date, cce, claim_type, description,
          workshop, current_customer, vehicle_type, est_ready_date,
          date_in_workshop, remarks
        ) VALUES (
          @id, @vid, @veh, @section, @mx, @order_id,
          @doa, @rep, @cce, @claim, @descr,
          @ws, @cust, @vtype, @est,
          @inws, @remarks
        )
      `);

    return NextResponse.json({ success: true, data: { id } }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[accidents POST]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}

/**
 * PATCH /api/accidents — inline edits + lifecycle actions.
 *
 * `action` (optional) runs one lifecycle transition (REPAIR_DONE /
 * MARK_BILLED / CLOSE_MX / REOPEN) through the shared state machine.
 * `section` (optional) moves a case between bands within its register.
 * Everything else is whitelisted free-text edits. After any write the
 * fleet-listing accident_repair summary is re-synced (same cascade as
 * /api/fleet/accidents keeps the dual vehicle master consistent).
 */
const EDITABLE_FIELDS: Record<string, { col: string; max: number; date?: boolean }> = {
  mxAccidentNo: { col: 'mx_accident_no', max: 50 },
  orderId: { col: 'order_id', max: 100 },
  vehicleModel: { col: 'vehicle_type', max: 50 },
  dateOfAccident: { col: 'date_of_accident', max: 100 },
  reportingDate: { col: 'reporting_date', max: 100 },
  cce: { col: 'cce', max: 100 },
  claimType: { col: 'claim_type', max: 20 },
  description: { col: 'description', max: 2000 },
  excessAmount: { col: 'excess_amount', max: 200 },
  cxInvoiceNo: { col: 'cx_invoice_no', max: 200 },
  undertakingLetter: { col: 'undertaking_letter', max: 500 },
  repairRemarks: { col: 'repair_remarks', max: 1000 },
  actionFollowUp: { col: 'action_follow_up', max: 500 },
  remarks: { col: 'remarks', max: 1000 },
  workshop: { col: 'workshop', max: 255 },
  estReadyDate: { col: 'est_ready_date', max: 10, date: true },
  dateInWs: { col: 'date_in_workshop', max: 10, date: true },
  dateReturn: { col: 'date_return', max: 10, date: true },
  tpInsurance: { col: 'tp_insurance', max: 500 },
  userDriver: { col: 'driver_user', max: 255 },
  customer: { col: 'current_customer', max: 500 },
  sale: { col: 'sale', max: 100 },
  mxStatus: { col: 'mx_status', max: 50 },
};

const AUDIT_FIELD_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(EDITABLE_FIELDS).map(([k, v]) => [k, v.col]),
);

const patchSchema = z
  .object({
    id: z.string().trim().min(1).max(100),
    action: z.enum(ACCIDENT_ACTIONS).optional(),
    section: z.string().trim().max(200).optional(),
  })
  .catchall(z.string().max(2000));

/** Re-sync fc_fleet_listing.accident_repair from the vehicle's latest case. */
async function syncFleetListingSummary(pool: Awaited<ReturnType<typeof getPool>>, vehicleNo: string): Promise<void> {
  const summary = await pool.request()
    .input('vn', sql.VarChar(50), vehicleNo)
    .query(`
      SELECT TOP 1 COALESCE(NULLIF(action_follow_up,''), NULLIF(remarks,''), 'Accident case') AS summary
      FROM fc_accident_cases
      WHERE vehicle_number = @vn
      ORDER BY updated_at DESC
    `);
  const accidentRepair = (summary.recordset[0] as { summary: string } | undefined)?.summary ?? '';
  await pool.request()
    .input('vn', sql.VarChar(50), vehicleNo)
    .input('val', sql.NVarChar, accidentRepair)
    .query('UPDATE fc_fleet_listing SET accident_repair = @val, updated_at = GETDATE() WHERE vehicle_no = @vn');
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    await requireRole(request, [...ROLES]);

    const parsed = patchSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid body' }, { status: 400 });
    }
    const { id, action, section, ...rawFields } = parsed.data;

    // Field-level RBAC (Settings → Read & Write Access, module 'accidents').
    // Strict: any denied field rejects the whole PATCH — no partial saves.
    const { allowed, denied } = await filterEditableFields(rolesOf(user), 'accidents', rawFields, AUDIT_FIELD_MAP);
    if (denied.length > 0) {
      return NextResponse.json({ success: false, error: `No permission to edit: ${denied.join(', ')}` }, { status: 403 });
    }
    // Group moves are a field edit too — gated on the 'section' grant.
    if (section && !(await canEditField(rolesOf(user), 'accidents', 'section'))) {
      return NextResponse.json({ success: false, error: 'No permission to move accident cases between groups' }, { status: 403 });
    }

    const fields = Object.entries(allowed).filter(([k]) => EDITABLE_FIELDS[k]);
    if (fields.length === 0 && !action && !section) {
      return NextResponse.json({ success: false, error: 'No editable fields' }, { status: 400 });
    }

    const pool = await getPool();

    const current = await pool.request()
      .input('id', sql.VarChar(100), id)
      .query('SELECT section, vehicle_number FROM fc_accident_cases WHERE id = @id');
    const row = current.recordset[0] as { section: string | null; vehicle_number: string } | undefined;
    if (!row) return NextResponse.json({ success: false, error: 'Row not found' }, { status: 404 });
    const currentSection = row.section ?? 'Active Backlog';

    const req = pool.request().input('id', sql.VarChar(100), id);
    const setClauses: string[] = [];
    const audited: Record<string, string> = {};

    // Editing the repair-status remark IS the lifecycle trigger: "Repair
    // done" on a Backlog case completes it (→ Repair Completed) and "Repair
    // not done" on a completed case reopens it. Explicit `action` wins.
    const effectiveAction = action ?? remarkImpliedAction(rawFields.remarks, currentSection) ?? undefined;

    // Lifecycle permissions are enforced HERE — the drawer only disables its
    // buttons. A remark shortcut or a group move that amounts to a transition
    // needs the same catalog action as the button.
    const lifecycle = effectiveAction ? [effectiveAction] : section ? sectionMoveActions(currentSection, section) : [];
    await requireAccidentActions(user, lifecycle);

    // 1. Lifecycle action through the shared state machine.
    if (effectiveAction) {
      const result = applyAccidentAction(effectiveAction, currentSection);
      if (typeof result === 'string') {
        return NextResponse.json({ success: false, error: result }, { status: 400 });
      }
      req.input('t_section', sql.NVarChar(200), result.section);
      setClauses.push('section = @t_section');
      if (result.stamp) setClauses.push(`${result.stamp} = GETDATE()`);
      if (effectiveAction === 'REOPEN') setClauses.push('repair_done_at = NULL', 'billed_at = NULL', 'mx_closed_at = NULL');
      if (result.remarks && !rawFields.remarks) {
        req.input('t_remarks', sql.NVarChar(1000), result.remarks);
        setClauses.push('remarks = @t_remarks');
      }
      audited.action = effectiveAction;
      audited.section = result.section;
    } else if (section) {
      // 2. Manual band move within the current register.
      const register = registerOfSection(currentSection);
      if (!isValidSection(register, section)) {
        return NextResponse.json(
          { success: false, error: `Unknown group "${section}" for ${register === 'BACKLOG' ? 'the Accident Backlog' : 'Accident Repair Done'}` },
          { status: 400 },
        );
      }
      req.input('m_section', sql.NVarChar(200), section);
      setClauses.push('section = @m_section');
      audited.section = section;
    }

    // 3. Whitelisted field edits.
    for (const [key, rawValue] of fields) {
      const def = EDITABLE_FIELDS[key];
      let value = String(rawValue).trim();
      if (key === 'cce' && value) {
        value = (await normalizeCce(pool, value.toUpperCase())) ?? value;
      }
      if (value.length > def.max) {
        return NextResponse.json({ success: false, error: `${key} exceeds ${def.max} characters` }, { status: 400 });
      }
      if (def.date) {
        if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
          return NextResponse.json({ success: false, error: `${key} must be yyyy-mm-dd` }, { status: 400 });
        }
        req.input(key, sql.DateTime2, value || null);
      } else {
        req.input(key, sql.NVarChar(def.max), value || null);
      }
      setClauses.push(`${def.col} = @${key}`);
      audited[key] = value;
    }
    setClauses.push('updated_at = GETDATE()');

    await req.query(`UPDATE fc_accident_cases SET ${setClauses.join(', ')} WHERE id = @id`);

    logPatchAudit(user, 'accidents', 'fc_accident_cases', id, audited, AUDIT_FIELD_MAP)
      .catch((e) => console.error('[accidents PATCH] audit failed:', e));

    // Incident cases (status NOT NULL) follow the section move; legacy rows
    // and a pre-M1 database are left alone. A repaired band takes a case at
    // most to QC; only CLOSE_MX by an accidents:set-status holder closes it.
    // The sync runs before the response; a failure is logged and reported
    // (`statusSync: 'failed'`) — the booking guard then reads the repaired
    // band as QC, so a stale status never releases or strands the vehicle.
    let statusSyncFailed = false;
    if (effectiveAction || section) {
      const note = effectiveAction ? `Register: ${effectiveAction}` : `Register group: ${section}`;
      const allowClose = effectiveAction === 'CLOSE_MX' && (await staffMay(user, 'set-status'));
      await syncIncidentStatus(id, { userId: user.userId }, note, { allowClose }).catch((e) => {
        statusSyncFailed = true;
        console.error('[accidents PATCH] incident status sync failed:', e);
      });
    }

    // Cascade: fleet-listing accident_repair summary — best-effort.
    if (row.vehicle_number) {
      syncFleetListingSummary(pool, String(row.vehicle_number))
        .catch((e) => console.error('[accidents PATCH] fleet-listing sync failed:', e));
    }

    return NextResponse.json({ success: true, ...(statusSyncFailed ? { statusSync: 'failed' } : {}) });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error('[accidents PATCH]', err);
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Failed' }, { status: 500 });
  }
}
