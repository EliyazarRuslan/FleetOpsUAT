// Effective planner slot capacities.
//
// Traffic can retune how many jobs a timed lane holds (Command Center slot
// header → capacity pill). The edited values live in fc_slot_capacity;
// SLOT_LIMITS in src/lib/detailingSlots.ts remains the seed and the fallback
// when the table is missing or unreadable. Every consumer — the create-job
// board guard, the planner UI and the slot-utilisation report — reads through
// getEffectiveSlotLimits() so they cannot drift apart.
import { getPool, getReadPool, sql } from '@/lib/db';
import { SLOT_LIMITS } from '@/lib/detailingSlots';

export const MIN_SLOT_CAPACITY = 1;
export const MAX_SLOT_CAPACITY = 30;

/** Only the timed lanes carry a capacity — the rental section, WAITLIST and BREAKDOWN stay uncapped. */
export function isCapacitySlot(slot: string): boolean {
  return Object.hasOwn(SLOT_LIMITS, slot);
}

const CACHE_TTL_MS = 60_000;

let cache: { at: number; limits: Record<string, number> } | null = null;
let tableEnsured = false;
let defaultsSeeded = false;

async function ensureTable(): Promise<void> {
  if (tableEnsured) return;
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_slot_capacity' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_slot_capacity (
        slot_key VARCHAR(10) NOT NULL PRIMARY KEY,
        capacity INT NOT NULL,
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
      );
    END
  `);
  tableEnsured = true;
}

/** Lazily seed the SLOT_LIMITS defaults so Traffic always edits a full table. */
async function seedDefaults(): Promise<void> {
  if (defaultsSeeded) return;
  const pool = await getPool();
  for (const [slot, capacity] of Object.entries(SLOT_LIMITS)) {
    await pool.request()
      .input('slot', sql.VarChar(10), slot)
      .input('cap', sql.Int, capacity)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM fc_slot_capacity WHERE slot_key = @slot)
          INSERT INTO fc_slot_capacity (slot_key, capacity) VALUES (@slot, @cap)
      `);
  }
  defaultsSeeded = true;
}

/** Effective capacity per timed slot, cached in-process for 60s. */
export async function getEffectiveSlotLimits(): Promise<Record<string, number>> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.limits;

  try {
    await ensureTable();
    await seedDefaults();
    const pool = await getReadPool();
    const result = await pool.request().query('SELECT slot_key, capacity FROM fc_slot_capacity');

    const limits: Record<string, number> = { ...SLOT_LIMITS };
    for (const row of result.recordset ?? []) {
      const slot = String(row.slot_key ?? '').trim();
      const capacity = Number(row.capacity);
      if (slot && Number.isInteger(capacity) && capacity > 0) limits[slot] = capacity;
    }
    cache = { at: Date.now(), limits };
    return limits;
  } catch (err) {
    console.error('[slotCapacity] fc_slot_capacity unreadable — using SLOT_LIMITS defaults:', err);
    return { ...SLOT_LIMITS };
  }
}

/** Upsert one slot's capacity. Caller validates the slot key and range. */
export async function setSlotCapacity(slot: string, capacity: number): Promise<void> {
  await ensureTable();
  const pool = await getPool();
  await pool.request()
    .input('slot', sql.VarChar(10), slot)
    .input('cap', sql.Int, capacity)
    .query(`
      UPDATE fc_slot_capacity SET capacity = @cap, updated_at = GETDATE() WHERE slot_key = @slot;
      IF @@ROWCOUNT = 0
        INSERT INTO fc_slot_capacity (slot_key, capacity) VALUES (@slot, @cap);
    `);
  invalidateSlotCapacityCache();
}

/** Drop the 60s cache — called after a write so the next read is fresh. */
export function invalidateSlotCapacityCache(): void {
  cache = null;
}
