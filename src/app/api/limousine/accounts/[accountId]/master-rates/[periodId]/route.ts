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

type RouteContext = { params: Promise<{ accountId: string; periodId: string }> };
const idSchema = z.string().uuid();
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
type PeriodRow = {
  id: string;
  effective_from: Date | string;
  effective_to: Date | string | null;
  updated_at: Date | string;
};
const updateSchema = z.object({
  effectiveFrom: dateSchema,
  effectiveTo: dateSchema.nullable(),
  rates: accountMasterRateValuesSchema,
  credits: masterCreditsSchema.optional(),
}).refine((value) => !value.effectiveTo || value.effectiveTo >= value.effectiveFrom, {
  message: 'Effective until must be on or after effective from',
});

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

function fail(error: unknown, action: 'load' | 'update' | 'delete') {
  if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  if (isMissingTable(error)) return NextResponse.json({
    success: false,
    error: 'Master Contracts are not set up yet — run scripts/add-limousine-account-master-rates-table.ts',
  }, { status: 503 });
  console.error('[limousine account master rates period]', error);
  return NextResponse.json({ success: false, error: `Failed to ${action} Master contract` }, { status: 500 });
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const { accountId, periodId } = await params;
    if (!idSchema.safeParse(accountId).success || !idSchema.safeParse(periodId).success) {
      return NextResponse.json({ success: false, error: 'Invalid account or period id' }, { status: 400 });
    }
    const pool = await getReadPool();
    const result = await pool.request()
      .input('account_id', sql.UniqueIdentifier, accountId)
      .input('period_id', sql.UniqueIdentifier, periodId)
      .query<PeriodRow>(`
        SELECT id, effective_from, effective_to, updated_at
        FROM dbo.fc_limousine_account_master_rates
        WHERE id = @period_id AND account_id = @account_id
      `);
    const row = result.recordset[0];
    if (!row) return NextResponse.json({ success: false, error: 'Master contract period not found' }, { status: 404 });
    return NextResponse.json({
      success: true,
      data: {
        ...toWire(row),
        ...await readAccountMasterRateValues(pool.request(), periodId),
        ...await readMasterCreditSummary(pool, periodId),
      },
    });
  } catch (error) {
    return fail(error, 'load');
  }
}

export async function PUT(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const { accountId, periodId } = await params;
    if (!idSchema.safeParse(accountId).success || !idSchema.safeParse(periodId).success) {
      return NextResponse.json({ success: false, error: 'Invalid account or period id' }, { status: 400 });
    }
    const parsed = updateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid Master contract rates' }, { status: 400 });
    const { effectiveFrom, effectiveTo, rates, credits } = parsed.data;
    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx)
        .input('account_id', sql.UniqueIdentifier, accountId)
        .query(`
          DECLARE @lock INT;
          DECLARE @resource NVARCHAR(255) = CONCAT('limousine-account-master-rates:', CONVERT(NVARCHAR(36), @account_id));
          EXEC @lock = sp_getapplock @Resource = @resource,
            @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 10000;
          IF @lock < 0 THROW 50001, 'Could not reserve Master contract period', 1;
        `);
      const overlap = await new sql.Request(tx)
        .input('account_id', sql.UniqueIdentifier, accountId)
        .input('period_id', sql.UniqueIdentifier, periodId)
        .input('effective_from', sql.Date, effectiveFrom)
        .input('effective_to', sql.Date, effectiveTo)
        .query<{ overlaps: boolean }>(`
          SELECT CAST(CASE WHEN EXISTS (
            SELECT 1 FROM dbo.fc_limousine_account_master_rates
            WHERE account_id = @account_id AND id <> @period_id
              AND (@effective_to IS NULL OR effective_from <= @effective_to)
              AND (effective_to IS NULL OR effective_to >= @effective_from)
          ) THEN 1 ELSE 0 END AS BIT) AS overlaps
        `);
      if (overlap.recordset[0]?.overlaps) {
        await tx.rollback();
        return NextResponse.json({ success: false, error: 'This effective period overlaps an existing Master contract period' }, { status: 409 });
      }
      const updated = await new sql.Request(tx)
        .input('account_id', sql.UniqueIdentifier, accountId)
        .input('period_id', sql.UniqueIdentifier, periodId)
        .input('effective_from', sql.Date, effectiveFrom)
        .input('effective_to', sql.Date, effectiveTo)
        .input('updated_by', sql.Int, user.userId)
        .query<{ id: string }>(`
          UPDATE dbo.fc_limousine_account_master_rates
          SET effective_from = @effective_from, effective_to = @effective_to,
              updated_by = @updated_by, updated_at = GETDATE()
          OUTPUT INSERTED.id
          WHERE id = @period_id AND account_id = @account_id
        `);
      if (!updated.recordset[0]) {
        await tx.rollback();
        return NextResponse.json({ success: false, error: 'Master contract period not found' }, { status: 404 });
      }
      await replaceAccountMasterRateValues(tx, periodId, rates);
      // Omitted = unchanged (older clients don't send credits).
      if (credits !== undefined) {
        const creditsError = await setMasterCredits(tx, periodId, credits);
        if (creditsError) {
          await tx.rollback();
          return NextResponse.json({ success: false, error: creditsError }, { status: 409 });
        }
      }
      await tx.commit();
      logActionAudit(user, {
        action: 'UPDATE', module: 'limousine', recordTable: 'fc_limousine_account_master_rates', recordId: periodId,
        newValue: JSON.stringify({ effectiveFrom, effectiveTo, rates, credits }),
        summary: `Updated Master contract for account ${accountId} (${effectiveFrom} to ${effectiveTo ?? 'ongoing'})`,
      }).catch((error) => console.error('[limousine account master rates PUT] audit failed:', error));
      return NextResponse.json({ success: true });
    } catch (error) {
      await tx.rollback().catch((rollbackError) => console.error('[limousine account master rates PUT] rollback failed:', rollbackError));
      throw error;
    }
  } catch (error) {
    return fail(error, 'update');
  }
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const { accountId, periodId } = await params;
    if (!idSchema.safeParse(accountId).success || !idSchema.safeParse(periodId).success) {
      return NextResponse.json({ success: false, error: 'Invalid account or period id' }, { status: 400 });
    }
    const pool = await getPool();
    const deleted = await pool.request()
      .input('account_id', sql.UniqueIdentifier, accountId)
      .input('period_id', sql.UniqueIdentifier, periodId)
      .query('DELETE FROM dbo.fc_limousine_account_master_rates OUTPUT DELETED.id WHERE id = @period_id AND account_id = @account_id');
    if (!deleted.recordset[0]) return NextResponse.json({ success: false, error: 'Master contract period not found' }, { status: 404 });
    logActionAudit(user, {
      action: 'DELETE', module: 'limousine', recordTable: 'fc_limousine_account_master_rates', recordId: periodId,
      summary: `Deleted a Master contract period for account ${accountId}`,
    }).catch((error) => console.error('[limousine account master rates DELETE] audit failed:', error));
    return NextResponse.json({ success: true });
  } catch (error) {
    return fail(error, 'delete');
  }
}
