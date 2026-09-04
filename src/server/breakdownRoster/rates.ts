import { getPool, getReadPool, sql } from '@/lib/db';
import type { DayType, RosterRate, RosterRateInput, RosterSlot } from '@/lib/breakdownRoster/types';
import { SLOT_LABEL, DAY_TYPE_LABEL } from '@/lib/breakdownRoster/types';
import { RosterInputError } from './errors';

/**
 * fc_breakdown_roster_rates — the duty-allowance rate card. Edited as a whole
 * list (PUT replaces everything, same pattern as incentive types), so ids are
 * reassigned on every save; `seq` on the wire = insertion order.
 * Money is DECIMAL(12,2) SGD, never cents.
 */

interface RateRow {
  id: number;
  slot: number;
  dayType: string;
  amount: number | string;
  effectiveFrom: string;
  effectiveTo: string | null;
  userId: string | null;
  note: string | null;
}

const toRate = (r: RateRow): RosterRate => ({
  id: r.id,
  slot: r.slot as RosterSlot,
  dayType: r.dayType as DayType,
  amount: Number(r.amount),
  effectiveFrom: r.effectiveFrom,
  effectiveTo: r.effectiveTo,
  userId: r.userId,
  note: r.note,
});

export async function listRates(): Promise<RosterRate[]> {
  const pool = await getReadPool();
  const result = await pool.request().query<RateRow>(`
    SELECT id, slot, day_type AS dayType, amount,
      CONVERT(varchar(10), effective_from, 23) AS effectiveFrom,
      CONVERT(varchar(10), effective_to, 23) AS effectiveTo,
      user_id AS userId, note
    FROM fc_breakdown_roster_rates
    ORDER BY slot, day_type, effective_from, id
  `);
  return result.recordset.map(toRate);
}

const overlaps = (a: RosterRateInput, b: RosterRateInput): boolean =>
  a.effectiveFrom <= (b.effectiveTo ?? '9999-12-31') && b.effectiveFrom <= (a.effectiveTo ?? '9999-12-31');

/** Rejects two general (everyone) rates for the same slot/day type whose
 *  effective ranges overlap — the engine would silently pick one otherwise. */
export function assertNoOverlappingGeneralRates(inputs: readonly RosterRateInput[]): void {
  const general = inputs.filter((r) => r.userId == null);
  for (let i = 0; i < general.length; i++) {
    for (let j = i + 1; j < general.length; j++) {
      const a = general[i];
      const b = general[j];
      if (a.slot !== b.slot || a.dayType !== b.dayType || !overlaps(a, b)) continue;
      throw new RosterInputError(
        `Overlapping ${SLOT_LABEL[a.slot]} · ${DAY_TYPE_LABEL[a.dayType]} rates: ` +
          `${a.effectiveFrom} → ${a.effectiveTo ?? 'open'} and ${b.effectiveFrom} → ${b.effectiveTo ?? 'open'}`,
      );
    }
  }
}

const INSERT_RATE = `
  INSERT INTO fc_breakdown_roster_rates
    (slot, day_type, amount, effective_from, effective_to, user_id, note, updated_by_user_id)
  VALUES (@slot, @dayType, @amount, @from, @to, @userId, @note, @by)
`;

/** Replace the whole rate card atomically. Throws RosterInputError on overlap. */
export async function replaceRates(inputs: readonly RosterRateInput[], byUserId: number): Promise<{ written: number }> {
  assertNoOverlappingGeneralRates(inputs);
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    await new sql.Request(tx).query('DELETE FROM fc_breakdown_roster_rates');
    for (const r of inputs) {
      await new sql.Request(tx)
        .input('slot', sql.TinyInt, r.slot)
        .input('dayType', sql.VarChar(8), r.dayType)
        .input('amount', sql.Decimal(12, 2), r.amount)
        .input('from', sql.Date, r.effectiveFrom)
        .input('to', sql.Date, r.effectiveTo)
        .input('userId', sql.NVarChar(100), r.userId)
        .input('note', sql.NVarChar(200), r.note)
        .input('by', sql.Int, byUserId)
        .query(INSERT_RATE);
    }
    await tx.commit();
    return { written: inputs.length };
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
}
