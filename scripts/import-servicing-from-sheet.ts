/**
 * Import servicing data from "CCE fleet Listing.xlsx" → Fleet Listing sheet
 * into fc_fleet_listing, matched by vehicle_no (col A).
 *   Q  Servicing Interval (Months) → servicing_interval_months
 *   R  Servicing Interval (KM)     → servicing_interval_km
 *   V  Servicing Days going to Due → servicing_days_to_due
 *   W  Servicing Over Due          → servicing_overdue
 *   AA Last Servicing Date         → last_servicing_date (ISO)
 *   AB Last Servicing Mileage      → last_servicing_mileage
 *   AC Next Servicing Date         → next_servicing_date (ISO)
 *   AD Next Servicing Mileage      → next_servicing_mileage
 *
 * Pass --apply to write. Else dry-run.
 * Run: tsx -r dotenv/config scripts/import-servicing-from-sheet.ts [--apply]
 */
import fs from 'node:fs';
import { colIndex, readWorkbook } from '../src/lib/spreadsheet';
import sql from 'mssql';

const APPLY = process.argv.includes('--apply');

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/)!;
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(paramStr.split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()]; }));
  return { server, port: Number(portStr), database: params.database, user: params.user, password: params.password, options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true', enableArithAbort: true }, requestTimeout: 120000 } as sql.config;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const isNA = (v: unknown) => { const s = String(v ?? '').trim().toLowerCase(); return s === '' || s === '#n/a' || s === 'n/a'; };
const clean = (v: unknown) => (isNA(v) ? null : String(v).trim());
const cleanNum = (v: unknown) => (isNA(v) ? null : String(v).replace(/,/g, '').trim()); // strip thousands commas

/** "27-Mar-25" / "4-Sep-25" → "2025-03-27". null if not a date. */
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
  const wb = await readWorkbook(fs.readFileSync('/Users/eliyazar/Downloads/CCE fleet Listing.xlsx'), { dates: 'text' });
  const rows = (wb.sheets.get('Fleet Listing')?.rows ?? []) as (string | null)[][];
  const col = (r: (string | null)[], L: string) => r[colIndex(L)];

  const data = rows.slice(1).filter((r) => r && r[0]).map((r) => ({
    vno: String(r[0]).trim().toUpperCase(),
    intMonths: clean(col(r, 'Q')),
    intKm: cleanNum(col(r, 'R')),
    daysDue: clean(col(r, 'V')),
    // Normalize casing to the app's canonical levels (badge + dashboard match exact strings)
    overdue: clean(col(r, 'W'))?.replace(/^3\.Servicing due$/i, '3.Servicing Due') ?? null,
    lastDate: toISO(col(r, 'AA')),
    lastMileage: cleanNum(col(r, 'AB')),
    nextDate: toISO(col(r, 'AC')),
    nextMileage: cleanNum(col(r, 'AD')),
  }));

  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));
  const db = new Set((await pool.request().query(`SELECT vehicle_no FROM fc_fleet_listing`)).recordset.map((r: { vehicle_no: string }) => String(r.vehicle_no).trim().toUpperCase()));

  let matched = 0, missing = 0; const missSample: string[] = [];
  const plan = data.filter((d) => { if (db.has(d.vno)) { matched++; return true; } missing++; if (missSample.length < 10) missSample.push(d.vno); return false; });
  console.log(`sheet rows ${data.length} | matched ${matched} | not in fleet ${missing}`);
  if (missSample.length) console.log('sample missing:', missSample.join(', '));
  console.log('sample plan[0]:', JSON.stringify(plan[0]));

  if (!APPLY) { console.log('\nDRY RUN — re-run with --apply.'); await pool.close(); return; }

  let updated = 0;
  for (const d of plan) {
    await pool.request()
      .input('vno', sql.NVarChar(50), d.vno)
      .input('im', sql.NVarChar(50), d.intMonths)
      .input('ik', sql.NVarChar(50), d.intKm)
      .input('dd', sql.NVarChar(50), d.daysDue)
      .input('od', sql.NVarChar(100), d.overdue)
      .input('ld', sql.NVarChar(100), d.lastDate)
      .input('lm', sql.NVarChar(50), d.lastMileage)
      .input('nd', sql.NVarChar(100), d.nextDate)
      .input('nm', sql.NVarChar(50), d.nextMileage)
      .query(`UPDATE fc_fleet_listing SET
        servicing_interval_months=@im, servicing_interval_km=@ik, servicing_days_to_due=@dd,
        servicing_overdue=@od, last_servicing_date=@ld, last_servicing_mileage=@lm,
        next_servicing_date=@nd, next_servicing_mileage=@nm, updated_at=GETDATE()
        WHERE UPPER(vehicle_no)=@vno`);
    updated++;
  }
  console.log(`\n[apply] updated ${updated} fleet rows.`);
  await pool.close();
}
run().catch((e) => { console.error(e); process.exit(1); });
