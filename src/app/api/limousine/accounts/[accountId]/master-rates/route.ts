import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError, getUserFromRequest } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { accountMasterRateValuesSchema, masterCreditsSchema } from '@/lib/limousineAccountRates';
import { requireModuleAction } from '@/server/accessControl';
import { isMissingTable, LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { logActionAudit } from '@/server/audit';
import { readAccountMasterRateValues, replaceAccountMasterRateValues } from '@/server/limousineAccountMasterRates';
import { readMasterCreditSummary, setMasterCredits } from '@/server/limousineMasterCredits';

type RouteContext = { params: Promise<{ accountId: string }> };
const accountIdSchema = z.string().uuid();
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const periodSchema = z.object({
  effectiveFrom: dateSchema,
  effectiveTo: dateSchema.nullable().optional(),
  rates: accountMasterRateValuesSchema.optional(),
  credits: masterCreditsSchema.optional(),
}).refine((value) => !value.effectiveTo || value.effectiveTo >= value.effectiveFrom, {
  message: 'Effective until must be on or after effective from',
});

type PeriodRow = {
  id: string;
  effective_from: Date | string;
  effective_to: Date | string | null;
  updated_at: Date | string;
};

const asDate = (value: Date | string | null) => value === null
  ? null
  : value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);

function toWire(row: PeriodRow) {
  return {
    id: row.id,
    effectiveFrom: asDate(row.effective_from),
    effectiveTo: asDate(row.effective_to),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

function unavailable(error: unknown) {
  if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  if (isMissingTable(error)) return NextResponse.json({
    success: false,
    error: 'Master Contracts are not set up yet — run scripts/add-limousine-account-master-rates-table.ts',
  }, { status: 503 });
  console.error('[limousine account master rates]', error);
  return NextResponse.json({ success: false, error: 'Failed to load Master contracts' }, { status: 500 });
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const { accountId } = await params;
    if (!accountIdSchema.safeParse(accountId).success) return NextResponse.json({ success: false, error: 'Invalid account id' }, { status: 400 });
    const date = request.nextUrl.searchParams.get('date');
    const pool = await getReadPool();
    const query = pool.request().input('account_id', sql.UniqueIdentifier, accountId);
    if (date !== null) {
      if (!dateSchema.safeParse(date).success) return NextResponse.json({ success: false, error: 'date must use YYYY-MM-DD format' }, { status: 400 });
      const result = await query.input('service_date', sql.Date, date).query<PeriodRow>(`
        SELECT TOP (1) id, effective_from, effective_to, updated_at
        FROM dbo.fc_limousine_account_master_rates
        WHERE account_id = @account_id AND effective_from <= @service_date
          AND (effective_to IS NULL OR effective_to >= @service_date)
        ORDER BY effective_from DESC
      `);
      const period = result.recordset[0];
      return NextResponse.json({
        success: true,
        data: period ? {
          ...toWire(period),
          ...await readAccountMasterRateValues(pool.request(), period.id),
          ...await readMasterCreditSummary(pool, period.id),
        } : null,
      });
    }
    const result = await query.query<PeriodRow>(`
      SELECT id, effective_from, effective_to, updated_at
      FROM dbo.fc_limousine_account_master_rates
      WHERE account_id = @account_id
      ORDER BY effective_from DESC
    `);
    return NextResponse.json({ success: true, data: result.recordset.map(toWire) });
  } catch (error) {
    return unavailable(error);
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const { accountId } = await params;
    if (!accountIdSchema.safeParse(accountId).success) return NextResponse.json({ success: false, error: 'Invalid account id' }, { status: 400 });
    const parsed = periodSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid effective period' }, { status: 400 });
    const { effectiveFrom, effectiveTo = null, rates, credits = null } = parsed.data;
    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const lock = await new sql.Request(tx)
        .input('account_id', sql.UniqueIdentifier, accountId)
        .query<{ account_exists: boolean }>(`
          DECLARE @lock INT;
          DECLARE @resource NVARCHAR(255) = CONCAT('limousine-account-master-rates:', CONVERT(NVARCHAR(36), @account_id));
          EXEC @lock = sp_getapplock @Resource = @resource,
            @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
          IF @lock < 0 THROW 50001, 'Could not reserve Master contract period', 1;
          SELECT CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.Limousine WHERE id = @account_id) THEN 1 ELSE 0 END AS BIT) AS account_exists;
        `);
      if (!lock.recordset[0]?.account_exists) {
        await tx.rollback();
        return NextResponse.json({ success: false, error: 'Account not found' }, { status: 404 });
      }
      const overlap = await new sql.Request(tx)
        .input('account_id', sql.UniqueIdentifier, accountId)
        .input('effective_from', sql.Date, effectiveFrom)
        .input('effective_to', sql.Date, effectiveTo)
        .query<{ overlaps: boolean }>(`
          SELECT CAST(CASE WHEN EXISTS (
            SELECT 1 FROM dbo.fc_limousine_account_master_rates
            WHERE account_id = @account_id
              AND (@effective_to IS NULL OR effective_from <= @effective_to)
              AND (effective_to IS NULL OR effective_to >= @effective_from)
          ) THEN 1 ELSE 0 END AS BIT) AS overlaps
        `);
      if (overlap.recordset[0]?.overlaps) {
        await tx.rollback();
        return NextResponse.json({ success: false, error: 'This effective period overlaps an existing Master contract period' }, { status: 409 });
      }
      const inserted = await new sql.Request(tx)
        .input('account_id', sql.UniqueIdentifier, accountId)
        .input('effective_from', sql.Date, effectiveFrom)
        .input('effective_to', sql.Date, effectiveTo)
        .input('updated_by', sql.Int, user.userId)
        .query<PeriodRow>(`
          INSERT INTO dbo.fc_limousine_account_master_rates (account_id, effective_from, effective_to, updated_by)
          OUTPUT INSERTED.id, INSERTED.effective_from, INSERTED.effective_to, INSERTED.updated_at
          VALUES (@account_id, @effective_from, @effective_to, @updated_by)
        `);
      if (rates) await replaceAccountMasterRateValues(tx, inserted.recordset[0].id, rates);
      const creditsError = await setMasterCredits(tx, inserted.recordset[0].id, credits);
      if (creditsError) {
        await tx.rollback();
        return NextResponse.json({ success: false, error: creditsError }, { status: 409 });
      }
      await tx.commit();
      const period = toWire(inserted.recordset[0]);
      logActionAudit(user, {
        action: 'CREATE', module: 'limousine', recordTable: 'fc_limousine_account_master_rates', recordId: period.id,
        newValue: rates || credits !== null ? JSON.stringify({ effectiveFrom, effectiveTo, rates, credits }) : undefined,
        summary: `Created a Master contract period for account ${accountId} (${effectiveFrom} to ${effectiveTo ?? 'ongoing'})`,
      }).catch((error) => console.error('[limousine account master rates POST] audit failed:', error));
      return NextResponse.json({ success: true, data: period }, { status: 201 });
    } catch (error) {
      await tx.rollback().catch((rollbackError) => console.error('[limousine account master rates POST] rollback failed:', rollbackError));
      throw error;
    }
  } catch (error) {
    return unavailable(error);
  }
}
