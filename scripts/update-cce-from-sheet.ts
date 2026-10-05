/**
 * Update fc_fleet_listing.cce_customer + backup_cce from
 * "CCE fleet Listing.xlsx" → Fleet Listing sheet (col A=VehicleNo, D=CCE, E=Backup).
 * Name tokens are mapped to CCE codes from fc_cce_users.
 *
 * Pass --apply to write; without it, dry-run report only.
 * Run: tsx -r dotenv/config scripts/update-cce-from-sheet.ts [--apply]
 */
import fs from 'node:fs';
import { readWorkbook } from '../src/lib/spreadsheet';
import sql from 'mssql';

const XLSX_PATH = '/Users/eliyazar/Downloads/CCE fleet Listing.xlsx';
const APPLY = process.argv.includes('--apply');

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/)!;
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(paramStr.split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()]; }));
  return { server, port: Number(portStr), database: params.database, user: params.user, password: params.password, options: { encrypt: params.encrypt !== 'false', trustServerCertificate: params.trustServerCertificate === 'true', enableArithAbort: true }, requestTimeout: 120_000 } as sql.config;
}

// Excel name token (lowercased) → CCE code in fc_cce_users.
const ALIAS: Record<string, string> = {
  rick: 'RICKTENGLJ',
  effendy: 'EFFENDY',
  suhaimi: 'MDSUHAIMI',
  kevin: 'KEVINKWEKSS',
  alice: 'ALICEHUNGYN',
  sam: 'SAMKWOKKM',
  'sam kwok': 'SAMKWOKKM',
  yeeseng: 'ANGYEESENG',
  'ang yee seng': 'ANGYEESENG',
};

/** "Rick-EY" → "rick"; "Kevin -S" → "kevin"; "Sam Kwok-JTI" → "sam kwok"; "Sam" → "sam". */
function ownerToken(v: string | null): string {
  if (!v) return '';
  return v.split('-')[0].trim().toLowerCase().replace(/\s+/g, ' ');
}
function toCode(v: string | null): { code: string | null; token: string } {
  const tok = ownerToken(v);
  if (!tok || tok === '#n/a' || tok === 'n/a') return { code: null, token: tok };
  return { code: ALIAS[tok] ?? null, token: tok };
}

async function run() {
  const wb = await readWorkbook(fs.readFileSync(XLSX_PATH), { dates: 'text' });
  const rows = (wb.sheets.get('Fleet Listing')?.rows ?? []) as (string | null)[][];
  const data = rows.slice(1)
    .filter((r) => r && r[0])
    .map((r) => ({ vno: String(r[0]).trim().toUpperCase(), d: r[3] ? String(r[3]).trim() : null, e: r[4] ? String(r[4]).trim() : null }));

  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  // Validate alias targets against live roster
  const codes = new Set((await pool.request().query(`SELECT cce FROM fc_cce_users WHERE active=1 AND cce IS NOT NULL`)).recordset.map((r: { cce: string }) => r.cce));
  const badAlias = [...new Set(Object.values(ALIAS))].filter((c) => !codes.has(c));
  if (badAlias.length) { console.error('Alias targets missing from fc_cce_users:', badAlias.join(', ')); process.exit(1); }

  const db = new Set((await pool.request().query(`SELECT vehicle_no FROM fc_fleet_listing`)).recordset.map((r: { vehicle_no: string }) => String(r.vehicle_no).trim().toUpperCase()));

  // Analyze
  let notInFleet = 0; const unmappedD = new Map<string, number>(); const unmappedE = new Map<string, number>();
  const plan: { vno: string; cce: string | null; bk: string | null }[] = [];
  for (const row of data) {
    if (!db.has(row.vno)) { notInFleet++; continue; }
    const { code: cce, token: dt } = toCode(row.d);
    const { code: bk, token: et } = toCode(row.e);
    if (row.d && cce === null && dt && dt !== '#n/a' && dt !== 'n/a') unmappedD.set(dt, (unmappedD.get(dt) ?? 0) + 1);
    if (row.e && bk === null && et && et !== '#n/a' && et !== 'n/a') unmappedE.set(et, (unmappedE.get(et) ?? 0) + 1);
    plan.push({ vno: row.vno, cce, bk });
  }

  console.log(`Excel rows: ${data.length} | matched in fleet: ${plan.length} | not in fleet: ${notInFleet}`);
  console.log(`Unmapped CCE (D) tokens:`, unmappedD.size ? [...unmappedD].map(([k, n]) => `${k}(${n})`).join(', ') : 'none');
  console.log(`Unmapped Backup (E) tokens:`, unmappedE.size ? [...unmappedE].map(([k, n]) => `${k}(${n})`).join(', ') : 'none');
  const cceSet = plan.filter((p) => p.cce).length, bkSet = plan.filter((p) => p.bk).length;
  console.log(`Will set CCE on ${cceSet} rows, Backup on ${bkSet} rows (rest → NULL).`);

  if (!APPLY) { console.log('\nDRY RUN — re-run with --apply to write.'); await pool.close(); return; }

  let updated = 0;
  for (const p of plan) {
    await pool.request()
      .input('vno', sql.NVarChar(50), p.vno)
      .input('cce', sql.NVarChar(100), p.cce)
      .input('bk', sql.NVarChar(100), p.bk)
      .query(`UPDATE fc_fleet_listing SET cce_customer=@cce, backup_cce=@bk, updated_at=GETDATE() WHERE UPPER(vehicle_no)=@vno`);
    updated++;
  }
  console.log(`\n[apply] updated ${updated} fleet rows.`);
  await pool.close();
}
run().catch((e) => { console.error(e); process.exit(1); });
