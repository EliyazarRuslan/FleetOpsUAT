/**
 * Import OBU sheet from "CCE fleet Listing.xlsx" → fc_obu_records.
 * Sheet cols: A Vehicle, G Arrange Date, H Sort(→status),
 *   I Indeco HQ Done, J Indeco SinMing Done, K DPS Done, L Agent Done
 *   → location = first site with a value, install_date = that date.
 * Only vehicles present in `vehicles` master are imported (FK vehicle_id).
 *
 * Pass --apply to write (clears fc_obu_records first). Else dry-run.
 * Run: tsx -r dotenv/config scripts/import-obu-from-sheet.ts [--apply]
 */
import fs from 'node:fs';
import { readWorkbook } from '../src/lib/spreadsheet';
import sql from 'mssql';
import { randomUUID } from 'node:crypto';

const XLSX_PATH = '/Users/eliyazar/Downloads/CCE fleet Listing.xlsx';
const APPLY = process.argv.includes('--apply');

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/)!;
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(paramStr.split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()]; }));
  return { server, port: Number(portStr), database: params.database, user: params.user, password: params.password, options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true', enableArithAbort: true }, requestTimeout: 120_000 } as sql.config;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const SITES: [number, string][] = [[8, 'Indeco HQ'], [9, 'Indeco SinMing'], [10, 'DPS'], [11, 'Agent']];

const isNA = (v: unknown) => { const s = String(v ?? '').trim().toLowerCase(); return s === '' || s === '#n/a' || s === 'n/a'; };

/** "18-Mar-26" / "5-Nov-2024" → "2026-03-18". null if not a date. */
function toISO(v: unknown): string | null {
  if (isNA(v)) return null;
  const parts = String(v).trim().split('-');
  if (parts.length !== 3) return null;
  const d = parseInt(parts[0], 10);
  const mo = MONTHS[parts[1].trim().toLowerCase()];
  let y = parseInt(parts[2], 10);
  if (!d || !mo || isNaN(y)) return null;
  if (y < 100) y += 2000;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

async function run() {
  const wb = await readWorkbook(fs.readFileSync(XLSX_PATH), { dates: 'text' });
  const rows = (wb.sheets.get('OBU')?.rows ?? []) as (string | null)[][];

  // Build per-vehicle record (last wins on dup)
  const byVehicle = new Map<string, { vno: string; arrange: string | null; status: string | null; location: string | null; install: string | null; obuLabel: string | null; cashCard: string | null }>();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const vno = r[0] ? String(r[0]).trim().toUpperCase() : '';
    if (!vno) continue;
    let location: string | null = null, install: string | null = null;
    for (const [idx, label] of SITES) {
      if (!isNA(r[idx])) { location = label; install = toISO(r[idx]); break; }
    }
    byVehicle.set(vno, {
      vno,
      arrange: isNA(r[6]) ? null : (toISO(r[6]) ?? String(r[6]).trim()),
      status: isNA(r[7]) ? null : String(r[7]).trim(),
      location,
      install,
      obuLabel: isNA(r[15]) ? null : String(r[15]).trim(),       // col P
      cashCard: toISO(r[28]), // col AC — date only; non-dates dropped
    });
  }
  console.log(`OBU sheet: ${rows.length - 1} data rows → ${byVehicle.size} unique vehicles`);

  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  const veh = new Map<string, string>();
  for (const r of (await pool.request().query(`SELECT id, vehicle_number FROM vehicles WHERE vehicle_number IS NOT NULL`)).recordset) {
    veh.set(String(r.vehicle_number).trim().toUpperCase(), r.id);
  }

  const toInsert: { id: string; vehicleId: string; vno: string; status: string | null; location: string | null; install: string | null; arrange: string | null; obuLabel: string | null; cashCard: string | null }[] = [];
  let missing = 0; const missSample: string[] = [];
  for (const rec of byVehicle.values()) {
    const vid = veh.get(rec.vno);
    if (!vid) { missing++; if (missSample.length < 12) missSample.push(rec.vno); continue; }
    toInsert.push({ id: randomUUID(), vehicleId: vid, vno: rec.vno, status: rec.status, location: rec.location, install: rec.install, arrange: rec.arrange, obuLabel: rec.obuLabel, cashCard: rec.cashCard });
  }
  console.log(`matched vehicles: ${toInsert.length} | not in vehicles master: ${missing}`);
  if (missSample.length) console.log('sample missing:', missSample.join(', '));
  const locDist: Record<string, number> = {};
  for (const t of toInsert) { const k = t.location ?? '(none)'; locDist[k] = (locDist[k] ?? 0) + 1; }
  console.log('location distribution:', locDist);

  if (!APPLY) { console.log('\nDRY RUN — re-run with --apply to write.'); await pool.close(); return; }

  await pool.request().query(`DELETE FROM fc_obu_records`);
  let inserted = 0;
  for (const t of toInsert) {
    await pool.request()
      .input('id', sql.NVarChar, t.id)
      .input('vehicleId', sql.NVarChar, t.vehicleId)
      .input('vno', sql.NVarChar, t.vno)
      .input('status', sql.NVarChar, t.status)
      .input('location', sql.NVarChar, t.location)
      .input('install', sql.NVarChar, t.install)
      .input('arrange', sql.NVarChar, t.arrange)
      .input('obuLabel', sql.NVarChar, t.obuLabel)
      .input('cashCard', sql.NVarChar, t.cashCard)
      .query(`INSERT INTO fc_obu_records (id, vehicle_id, vehicle_number, sort_status, location, install_date, arrange_date, obu_label, cash_card_received)
              VALUES (@id, @vehicleId, @vno, @status, @location, @install, @arrange, @obuLabel, @cashCard)`);
    inserted++;
  }
  console.log(`\n[apply] inserted ${inserted} OBU rows (table cleared first).`);
  await pool.close();
}
run().catch((e) => { console.error(e); process.exit(1); });
