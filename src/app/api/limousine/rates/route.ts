import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { OPTION_NAME_MAX } from '@/lib/limousineTrip';
import { CHARGE_AMOUNT_RE } from '@/lib/limousineCharges';
import { isBlankRate, RATE_FIELDS, RATE_HOURS_RE, RATE_SETS, type RateField, type RateSet, type RateValues } from '@/lib/limousineRates';
import { isMissingTable, LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { diffMatrix, RATE_LOG_PERIOD_LABEL } from '@/lib/limousineRateLog';
import { writeRateChanges } from '@/server/limousineRateLog';

// The standard and Peak Event matrices share one shape. Table names come from
// this constant map only — never from input.
const RATE_TABLES: Record<RateSet, { table: string; label: string; missing: string }> = {
  standard: { table: 'dbo.fc_limousine_rates', label: 'limousine rate matrix', missing: 'Rates are not set up yet — run scripts/add-limousine-rates-table.ts' },
  peak: { table: 'dbo.fc_limousine_peak_rates', label: 'Peak Event rate matrix', missing: 'Peak Event rates are not set up yet — run scripts/add-limousine-peak-rates-table.ts' },
};
const setSchema = z.enum(RATE_SETS).default('standard');
const MAX_ROWS_PER_SAVE = 200;

// Column list comes from the RATE_FIELDS constant only — never from input.
const RATE_COLUMNS = RATE_FIELDS.map((f) => f.column);

type RateRow = { vehicle_type: string; updated_at: Date } & Record<string, number | null>;

/** DB row → wire shape: money as "123.45", hours as "3", '' when not set. */
function toWire(r: RateRow) {
  return {
    vehicleType: r.vehicle_type,
    updatedAt: r.updated_at,
    values: Object.fromEntries(RATE_FIELDS.map((f) => {
      const v = r[f.column];
      if (v === null || v === undefined) return [f.key, ''];
      return [f.key, f.kind === 'hours' ? String(Number(v)) : Number(v).toFixed(2)];
    })) as RateValues,
  };
}

/** GET ?set=standard|peak — a rate matrix (one row per vehicle type that has rates). */
export async function GET(request: NextRequest) {
  const set = setSchema.safeParse(request.nextUrl.searchParams.get('set') ?? undefined);
  if (!set.success) return NextResponse.json({ success: false, error: 'set must be standard or peak' }, { status: 400 });
  const { table, missing } = RATE_TABLES[set.data];
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const pool = await getReadPool();
    const result = await pool.request().query<RateRow>(
      `SELECT vehicle_type, ${RATE_COLUMNS.join(', ')}, updated_at FROM ${table} ORDER BY vehicle_type`,
    );
    return NextResponse.json({ success: true, data: result.recordset.map(toWire) });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: missing }, { status: 503 });
    console.error('[limousine rates GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load rates' }, { status: 500 });
  }
}

const rateCell = (f: RateField) => z.string().trim()
  .refine(
    (v) => v === '' || (f.kind === 'hours' ? RATE_HOURS_RE.test(v) : CHARGE_AMOUNT_RE.test(v)),
    f.kind === 'hours' ? `${f.label} must be whole hours (1–999)` : `${f.label} must be SGD with up to 2 decimals`,
  ).default('');

// Built from RATE_FIELDS; the cast restores the per-key type Object.fromEntries loses.
const valuesSchema = z.object(Object.fromEntries(RATE_FIELDS.map((f) => [f.key, rateCell(f)]))) as unknown as z.ZodType<RateValues>;

const putSchema = z.object({
  set: setSchema,
  rows: z.array(z.object({
    vehicleType: z.string().trim().min(1, 'Vehicle type is required').max(OPTION_NAME_MAX).regex(/^[^\r\n]+$/, 'Vehicle type must be one line')
      .transform((v) => v.replace(/\s+/g, ' ')),
    values: valuesSchema,
    /** A new matrix row (Add vehicle model) — also adds it to the Vehicle type list. */
    addVehicleType: z.boolean().optional(),
  })).min(1).max(MAX_ROWS_PER_SAVE),
});

/** PUT { rows: [{ vehicleType, values, addVehicleType? }] } — save edited matrix
 *  rows in one transaction. A row whose cells are all blank has its rates removed;
 *  addVehicleType also puts the model in the Vehicle type list (if missing). */
export async function PUT(request: NextRequest) {
  let missing = RATE_TABLES.standard.missing;
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid rates' }, { status: 400 });
    const { rows } = parsed.data;
    const { table, label } = RATE_TABLES[parsed.data.set];
    missing = RATE_TABLES[parsed.data.set].missing;

    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      // The matrix before this save — for the Rate Log.
      const before = (await new sql.Request(tx).query<RateRow>(`SELECT vehicle_type, ${RATE_COLUMNS.join(', ')}, updated_at FROM ${table}`)).recordset.map(toWire);
      for (const row of rows) {
        if (row.addVehicleType) {
          // Same list the New Job "Vehicle type" field picks from; the name match
          // is case-insensitive (default collation), so no duplicate entries.
          await new sql.Request(tx)
            .input('name', sql.NVarChar(OPTION_NAME_MAX), row.vehicleType)
            .input('created_by', sql.Int, user.userId)
            .query(`
              IF NOT EXISTS (SELECT 1 FROM dbo.fc_limousine_options WHERE kind = 'VEHICLE_TYPE' AND name = @name)
                INSERT INTO dbo.fc_limousine_options (kind, name, created_by) VALUES ('VEHICLE_TYPE', @name, @created_by);
            `);
        }
        const req = new sql.Request(tx).input('vehicle_type', sql.NVarChar(OPTION_NAME_MAX), row.vehicleType);
        if (isBlankRate(row.values)) {
          await req.query(`DELETE FROM ${table} WHERE vehicle_type = @vehicle_type`);
          continue;
        }
        req.input('updated_by', sql.Int, user.userId);
        for (const f of RATE_FIELDS) {
          const v = row.values[f.key];
          req.input(f.column, f.kind === 'hours' ? sql.Int : sql.Decimal(12, 2), v === '' ? null : Number(v));
        }
        // HOLDLOCK makes the MERGE an atomic upsert on the vehicle_type key.
        await req.query(`
          MERGE ${table} WITH (HOLDLOCK) AS t
          USING (SELECT @vehicle_type AS vehicle_type) AS s ON t.vehicle_type = s.vehicle_type
          WHEN MATCHED THEN UPDATE SET ${RATE_COLUMNS.map((c) => `${c} = @${c}`).join(', ')}, updated_by = @updated_by, updated_at = GETDATE()
          WHEN NOT MATCHED THEN INSERT (vehicle_type, ${RATE_COLUMNS.join(', ')}, updated_by)
            VALUES (@vehicle_type, ${RATE_COLUMNS.map((c) => `@${c}`).join(', ')}, @updated_by);
        `);
      }
      await writeRateChanges(tx, user, 'GENERAL', diffMatrix(['General Rates', RATE_LOG_PERIOD_LABEL[parsed.data.set]], before, rows, RATE_FIELDS, { complete: false }));
      await tx.commit();
    } catch (error) {
      await tx.rollback().catch((e) => console.error('[limousine rates PUT] rollback failed:', e));
      throw error;
    }

    logActionAudit(user, {
      action: 'UPDATE', module: 'limousine', recordTable: table.replace('dbo.', ''), recordId: 'matrix',
      newValue: JSON.stringify(rows),
      summary: `Updated the ${label} (${rows.map((r) => `${r.vehicleType}${r.addVehicleType ? ' — new' : ''}`).join(', ')})`,
    }).catch((e) => console.error('[limousine rates PUT] audit failed:', e));

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: missing }, { status: 503 });
    console.error('[limousine rates PUT]', error);
    return NextResponse.json({ success: false, error: 'Failed to save rates' }, { status: 500 });
  }
}
