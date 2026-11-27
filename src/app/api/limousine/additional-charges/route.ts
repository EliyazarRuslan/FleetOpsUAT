import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { CHARGE_AMOUNT_RE } from '@/lib/limousineCharges';
import { ADDITIONAL_DESCRIPTION_MAX, ADDITIONAL_ITEM_MAX, type AdditionalCharge } from '@/lib/limousineRates';
import { isMissingTable, LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { diffCells, type RateChange, type RateLogField } from '@/lib/limousineRateLog';
import { writeRateChanges } from '@/server/limousineRateLog';

// Limousine → Rates → General rates → Additional charges. Rows with a `code`
// are read by the pricing: editable, not deletable.
const MISSING_TABLE = 'Additional charges are not set up yet — run scripts/add-limousine-additional-charges-table.ts';

type Row = { id: string; code: string | null; item: string; charge: number; description: string | null };
const toWire = (r: Row): AdditionalCharge => ({ id: r.id, code: r.code, item: r.item, charge: Number(r.charge).toFixed(2), description: r.description ?? '' });

const fields = z.object({
  item: z.string().trim().min(1, 'Item is required').max(ADDITIONAL_ITEM_MAX).regex(/^[^\r\n]+$/, 'Item must be one line'),
  charge: z.string().trim().regex(CHARGE_AMOUNT_RE, 'Charge must be SGD with up to 2 decimals'),
  description: z.string().trim().max(ADDITIONAL_DESCRIPTION_MAX).default(''),
});
const idSchema = z.string().uuid();

/** Rate Log: "General Rates - Additional charges - {item} - Charge" (chauffeur rows under their own table). */
const LOG_FIELDS: readonly RateLogField[] = [
  { key: 'item', label: 'Item', kind: 'text' }, { key: 'charge', label: 'Charge', kind: 'money' }, { key: 'description', label: 'Description', kind: 'text' },
];
function chargeChanges(before: AdditionalCharge | null, after: AdditionalCharge | null): RateChange[] {
  const row = (after ?? before)!;
  const table = row.code?.startsWith('CHAUFFEUR_') ? 'Chauffeur additional charges' : 'Additional charges';
  const asRecord = (c: AdditionalCharge | null) => c && { item: c.item, charge: c.charge, description: c.description };
  return diffCells(['General Rates', table, row.item], asRecord(before), asRecord(after), LOG_FIELDS);
}
/** The save is already stored — a Rate Log failure is reported, not returned. */
async function logChanges(pool: sql.ConnectionPool, user: Parameters<typeof writeRateChanges>[1], changes: RateChange[], label: string) {
  await writeRateChanges(pool, user, 'GENERAL', changes).catch((e) => console.error(`[limousine additional-charges ${label}] rate log failed:`, e));
}

function fail(error: unknown, label: string) {
  if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABLE }, { status: 503 });
  console.error(`[limousine additional-charges ${label}]`, error);
  return NextResponse.json({ success: false, error: 'Failed to update additional charges' }, { status: 500 });
}

/** GET — every additional charge, in table order. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const pool = await getReadPool();
    const result = await pool.request().query<Row>('SELECT id, code, item, charge, description FROM dbo.fc_limousine_additional_charges ORDER BY sort_order, item');
    return NextResponse.json({ success: true, data: result.recordset.map(toWire) });
  } catch (error) {
    return fail(error, 'GET');
  }
}

/** POST { item, charge, description } — add a row (at the end). */
export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const parsed = fields.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid charge' }, { status: 400 });
    const { item, charge, description } = parsed.data;
    const pool = await getPool();
    const inserted = await pool.request()
      .input('item', sql.NVarChar(ADDITIONAL_ITEM_MAX), item)
      .input('charge', sql.Decimal(12, 2), Number(charge))
      .input('description', sql.NVarChar(ADDITIONAL_DESCRIPTION_MAX), description || null)
      .input('updated_by', sql.Int, user.userId)
      .query<Row>(`
        INSERT INTO dbo.fc_limousine_additional_charges (item, charge, description, sort_order, updated_by)
        OUTPUT INSERTED.id, INSERTED.code, INSERTED.item, INSERTED.charge, INSERTED.description
        VALUES (@item, @charge, @description, (SELECT ISNULL(MAX(sort_order), 0) + 1 FROM dbo.fc_limousine_additional_charges), @updated_by)
      `);
    const row = inserted.recordset[0];
    await logChanges(pool, user, chargeChanges(null, toWire(row)), 'POST');
    logActionAudit(user, {
      action: 'CREATE', module: 'limousine', recordTable: 'fc_limousine_additional_charges', recordId: row.id,
      summary: `Added additional charge "${item}" (S$${charge})`,
    }).catch((e) => console.error('[limousine additional-charges POST] audit failed:', e));
    return NextResponse.json({ success: true, data: toWire(row) }, { status: 201 });
  } catch (error) {
    return fail(error, 'POST');
  }
}

/** PUT { id, item, charge, description } — edit a row. */
export async function PUT(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const parsed = fields.extend({ id: idSchema }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid charge' }, { status: 400 });
    const { id, item, charge, description } = parsed.data;
    const pool = await getPool();
    const updated = await pool.request()
      .input('id', sql.UniqueIdentifier, id)
      .input('item', sql.NVarChar(ADDITIONAL_ITEM_MAX), item)
      .input('charge', sql.Decimal(12, 2), Number(charge))
      .input('description', sql.NVarChar(ADDITIONAL_DESCRIPTION_MAX), description || null)
      .input('updated_by', sql.Int, user.userId)
      .query<Row & { old_item: string; old_charge: number; old_description: string | null }>(`
        UPDATE dbo.fc_limousine_additional_charges
        SET item = @item, charge = @charge, description = @description, updated_by = @updated_by, updated_at = GETDATE()
        OUTPUT INSERTED.id, INSERTED.code, INSERTED.item, INSERTED.charge, INSERTED.description,
          DELETED.item AS old_item, DELETED.charge AS old_charge, DELETED.description AS old_description
        WHERE id = @id
      `);
    const row = updated.recordset[0];
    if (!row) return NextResponse.json({ success: false, error: 'Charge not found' }, { status: 404 });
    const old = toWire({ ...row, item: row.old_item, charge: row.old_charge, description: row.old_description });
    await logChanges(pool, user, chargeChanges(old, toWire(row)), 'PUT');
    logActionAudit(user, {
      action: 'UPDATE', module: 'limousine', recordTable: 'fc_limousine_additional_charges', recordId: id,
      newValue: JSON.stringify({ item, charge, description }), summary: `Edited additional charge "${item}" (S$${charge})`,
    }).catch((e) => console.error('[limousine additional-charges PUT] audit failed:', e));
    return NextResponse.json({ success: true, data: toWire(row) });
  } catch (error) {
    return fail(error, 'PUT');
  }
}

/** DELETE ?id= — remove a user-added row (rows the pricing reads cannot be removed). */
export async function DELETE(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const id = idSchema.safeParse(request.nextUrl.searchParams.get('id'));
    if (!id.success) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });
    const pool = await getPool();
    const existing = await pool.request().input('id', sql.UniqueIdentifier, id.data).query<Row>('SELECT id, code, item, charge, description FROM dbo.fc_limousine_additional_charges WHERE id = @id');
    const row = existing.recordset[0];
    if (!row) return NextResponse.json({ success: false, error: 'Charge not found' }, { status: 404 });
    if (row.code) return NextResponse.json({ success: false, error: `"${row.item}" is used in pricing and cannot be removed — edit it instead` }, { status: 409 });
    await pool.request().input('id', sql.UniqueIdentifier, id.data).query('DELETE FROM dbo.fc_limousine_additional_charges WHERE id = @id AND code IS NULL');
    await logChanges(pool, user, chargeChanges(toWire(row), null), 'DELETE');
    logActionAudit(user, {
      action: 'DELETE', module: 'limousine', recordTable: 'fc_limousine_additional_charges', recordId: id.data,
      oldValue: JSON.stringify(toWire(row)), summary: `Removed additional charge "${row.item}"`,
    }).catch((e) => console.error('[limousine additional-charges DELETE] audit failed:', e));
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error, 'DELETE');
  }
}
