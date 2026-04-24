/**
 * Backfill new Keys fields on fc_fleet_listing from legacy text cols
 * (key_remote, key_manual, key_press_remote, key_press_manual) and from
 * fc_vehicle_keys.remarks/missing_key.
 *
 * Rules:
 *   keys_total    → default 2 (common key stock) if null
 *   keys_handed   → first integer found in combined key_* text
 *   keys_missing  → 1 if any text/flag contains "missing" or "lost"
 *   key_remarks   → concatenated legacy text with "(dd/mm/yy)" dates stripped
 *   dates         → NOT touched (user asked to exclude)
 *
 * Idempotent — only writes cols where current value is NULL, so re-running
 * won't overwrite manual edits.
 *
 * Usage: npx tsx scripts/backfill-keys-from-existing.ts
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import sql from 'mssql';

interface Row {
  id: string;
  vehicle_no: string | null;
  key_remote: string | null;
  key_manual: string | null;
  key_press_remote: string | null;
  key_press_manual: string | null;
  keys_total: number | null;
  keys_handed: number | null;
  keys_missing: boolean | number | null;
  key_remarks: string | null;
  vk_remarks: string | null;
  vk_missing_key: string | null;
}

function stripDate(s: string): string {
  // Remove bracketed "(dd/mm/yy)" / "(dd/mm/yyyy)" / "(dd Mon yy)" etc.
  return s.replace(/\(\s*\d{1,2}[/ -][A-Za-z0-9]{1,9}[/ -]\d{2,4}\s*\)/g, '').trim();
}

function firstInt(s: string): number | null {
  const m = s.match(/\b(\d{1,2})\b/u);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) && n >= 0 && n <= 10 ? n : null;
}

function containsMissing(s: string): boolean {
  return /\b(missing|lost)\b/i.test(s);
}

async function main() {
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER || '',
    port: parseInt(process.env.DB_PORT || '1433'),
    database: process.env.DB_NAME || '',
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD || '',
    options: { encrypt: false, trustServerCertificate: true },
  }).connect();

  // Pull legacy cols from fleet_listing + optional vehicle_keys for remarks/missing.
  const res = await pool.request().query<Row>(`
    SELECT f.id, f.vehicle_no,
           f.key_remote, f.key_manual, f.key_press_remote, f.key_press_manual,
           f.keys_total, f.keys_handed, f.keys_missing, f.key_remarks,
           vk.remarks AS vk_remarks, vk.missing_key AS vk_missing_key
    FROM fc_fleet_listing f
    LEFT JOIN fc_vehicle_keys vk ON vk.vehicle_number = f.vehicle_no
  `);

  let updated = 0;
  let skipped = 0;

  for (const r of res.recordset) {
    const parts: string[] = [];
    let combined = '';

    for (const v of [r.key_remote, r.key_manual, r.key_press_remote, r.key_press_manual, r.vk_remarks]) {
      if (v && String(v).trim() !== '') {
        const clean = stripDate(String(v));
        if (clean) parts.push(clean);
      }
    }
    combined = parts.join(' | ').trim();
    const lowerAll = combined.toLowerCase() + ' ' + (r.vk_missing_key ?? '').toLowerCase();

    const hasAnyLegacy = combined.length > 0 || (r.vk_missing_key && r.vk_missing_key.trim() !== '');
    if (!hasAnyLegacy) {
      skipped++;
      continue;
    }

    const newTotal = r.keys_total == null ? 2 : r.keys_total;
    const parsedHanded = combined ? firstInt(combined) : null;
    const newHanded = r.keys_handed == null && parsedHanded != null ? parsedHanded : r.keys_handed;
    const newMissing =
      (r.keys_missing === true || r.keys_missing === 1)
        ? 1
        : (containsMissing(lowerAll) ? 1 : 0);
    const newRemarks = r.key_remarks ?? (combined || null);

    await pool
      .request()
      .input('id', sql.VarChar(100), r.id)
      .input('total', sql.Int, newTotal)
      .input('handed', sql.Int, newHanded)
      .input('missing', sql.Bit, newMissing)
      .input('remarks', sql.NVarChar(500), newRemarks)
      .query(`
        UPDATE fc_fleet_listing
        SET keys_total   = COALESCE(keys_total, @total),
            keys_handed  = COALESCE(keys_handed, @handed),
            keys_missing = CASE WHEN keys_missing = 1 THEN 1 ELSE @missing END,
            key_remarks  = COALESCE(key_remarks, @remarks),
            updated_at   = GETDATE()
        WHERE id = @id
      `);
    updated++;
  }

  console.log(`Backfill done — updated ${updated}, skipped ${skipped} (no legacy data)`);

  // Sample check
  const sample = await pool.request().query(`
    SELECT TOP 10 vehicle_no, keys_total, keys_handed, keys_missing, key_remarks
    FROM fc_fleet_listing
    WHERE key_remarks IS NOT NULL OR keys_total IS NOT NULL
    ORDER BY updated_at DESC
  `);
  console.log('\nSample:');
  for (const r of sample.recordset) console.log(r);

  await pool.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
