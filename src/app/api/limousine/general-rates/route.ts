import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getUserFromRequest, AuthError } from '@/lib/auth';
import { getPool, getReadPool, sql } from '@/lib/db';
import { requireModuleAction } from '@/server/accessControl';
import { logActionAudit } from '@/server/audit';
import { CHARGE_AMOUNT_RE } from '@/lib/limousineCharges';
import { MALAYSIA_DESTINATIONS } from '@/lib/limousineTrip';
import { CHAUFFEUR_RATE_FIELDS, malaysiaRateKeys, type ChauffeurRates, type MalaysiaRates } from '@/lib/limousineRates';
import { isMissingTable, LIMOUSINE_WRITE_ROLES } from '@/server/limousineOptions';
import { CHAUFFEUR_LOG_FIELDS, diffCells, diffMalaysia } from '@/lib/limousineRateLog';
import { writeRateChanges } from '@/server/limousineRateLog';

const MISSING_TABLE = 'General rates are not set up yet — run scripts/add-limousine-general-rates-table.ts';
const CHAUFFEUR_KEYS = CHAUFFEUR_RATE_FIELDS.map((f) => f.key);
const HOURS_RE = /^\d{1,3}(\.\d)?$/;

/** fc_limousine_general_rates is key → amount (DECIMAL(12,2)); '' = not set. */
const text = (v: number | null | undefined, kind: 'money' | 'hours') =>
  v === null || v === undefined ? '' : kind === 'money' ? Number(v).toFixed(2) : String(Number(v));

async function readGeneralRates(request: sql.Request): Promise<{ chauffeur: ChauffeurRates; malaysia: MalaysiaRates }> {
  const result = await request.query<{ rate_key: string; amount: number | null }>('SELECT rate_key, amount FROM dbo.fc_limousine_general_rates');
  const byKey = new Map(result.recordset.map((r) => [r.rate_key, r.amount]));
  const chauffeur = Object.fromEntries(CHAUFFEUR_KEYS.map((k) => [k, text(byKey.get(k), 'money')])) as ChauffeurRates;
  const malaysia = Object.fromEntries(MALAYSIA_DESTINATIONS.map((d) => {
    const keys = malaysiaRateKeys(d);
    return [d, { minHours: text(byKey.get(keys.minHours), 'hours'), rate: text(byKey.get(keys.rate), 'money') }];
  })) as MalaysiaRates;
  return { chauffeur, malaysia };
}

/** GET — { chauffeur: {CHAUFFEUR_DAY…}, malaysia: {JOHOR_BAHRU: {minHours, rate}…} }. */
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    const pool = await getReadPool();
    return NextResponse.json({ success: true, data: await readGeneralRates(pool.request()) });
  } catch (error) {
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABLE }, { status: 503 });
    console.error('[limousine general-rates GET]', error);
    return NextResponse.json({ success: false, error: 'Failed to load general rates' }, { status: 500 });
  }
}

const money = z.string().trim().refine((v) => v === '' || CHARGE_AMOUNT_RE.test(v), 'Rates must be SGD with up to 2 decimals');
const hours = z.string().trim().refine((v) => v === '' || HOURS_RE.test(v), 'Minimum booking must be hours (e.g. 6 or 6.5)');

const putSchema = z.object({
  chauffeur: z.object(Object.fromEntries(CHAUFFEUR_KEYS.map((k) => [k, money]))) as unknown as z.ZodType<ChauffeurRates>,
  malaysia: z.object(Object.fromEntries(MALAYSIA_DESTINATIONS.map((d) => [d, z.object({ minHours: hours, rate: money })]))) as unknown as z.ZodType<MalaysiaRates>,
});

/** PUT { chauffeur, malaysia } — save every general rate in one transaction. */
export async function PUT(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'limousine', 'rates', { legacyRoles: LIMOUSINE_WRITE_ROLES });
    const parsed = putSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid rates' }, { status: 400 });
    const { chauffeur, malaysia } = parsed.data;

    const cells: [key: string, value: string][] = [
      ...CHAUFFEUR_KEYS.map((k) => [k, chauffeur[k]] as [string, string]),
      ...MALAYSIA_DESTINATIONS.flatMap((d) => {
        const keys = malaysiaRateKeys(d);
        return [[keys.minHours, malaysia[d].minHours], [keys.rate, malaysia[d].rate]] as [string, string][];
      }),
    ];

    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const before = await readGeneralRates(new sql.Request(tx));
      for (const [key, v] of cells) {
        await new sql.Request(tx)
          .input('key', sql.NVarChar(40), key)
          .input('amount', sql.Decimal(12, 2), v === '' ? null : Number(v))
          .input('updated_by', sql.Int, user.userId)
          .query(`
            MERGE dbo.fc_limousine_general_rates WITH (HOLDLOCK) AS t
            USING (SELECT @key AS rate_key) AS s ON t.rate_key = s.rate_key
            WHEN MATCHED THEN UPDATE SET amount = @amount, updated_by = @updated_by, updated_at = GETDATE()
            WHEN NOT MATCHED THEN INSERT (rate_key, amount, updated_by) VALUES (@key, @amount, @updated_by);
          `);
      }
      await writeRateChanges(tx, user, 'GENERAL', [
        ...diffCells(['General Rates', 'Chauffeur Hourly Rates'], before.chauffeur, chauffeur, CHAUFFEUR_LOG_FIELDS),
        ...diffMalaysia(['General Rates', 'Malaysia Disposal'], before.malaysia, malaysia),
      ]);
      await tx.commit();
    } catch (error) {
      await tx.rollback().catch((e) => console.error('[limousine general-rates PUT] rollback failed:', e));
      throw error;
    }

    logActionAudit(user, {
      action: 'UPDATE', module: 'limousine', recordTable: 'fc_limousine_general_rates', recordId: 'general',
      newValue: JSON.stringify({ chauffeur, malaysia }), summary: 'Updated the limousine general rates (chauffeur, Malaysia Disposal)',
    }).catch((e) => console.error('[limousine general-rates PUT] audit failed:', e));

    return NextResponse.json({ success: true, data: { chauffeur, malaysia } });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (isMissingTable(error)) return NextResponse.json({ success: false, error: MISSING_TABLE }, { status: 503 });
    console.error('[limousine general-rates PUT]', error);
    return NextResponse.json({ success: false, error: 'Failed to save general rates' }, { status: 500 });
  }
}
