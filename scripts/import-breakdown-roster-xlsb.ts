/**
 * One-off history import: "Breakdown Rooster 2026.xlsb" → fc_breakdown_roster_days.
 *
 * Reads every month sheet ("Jan 24" … "Sep 26"; names vary — "Feb24", "Mar 24 ",
 * "March 25", "June 25", "July 26"), skipping sheets whose name contains
 * "Formula" or "Incentive". Layout per sheet: header row 2, data rows 3..33.
 * Input must be .xlsx (save the .xlsb as .xlsx from Excel first); the reader is exceljs.
 *   A  weekday text, "Thursday(PH)" / "Thursday (PH)" marks a public holiday
 *   B  date cell — read with LOCAL date parts; toISOString() shifts SGT back a day
 *   C… slot columns located by the row-2 labels (never by fixed position):
 *        2024 sheets:  Main | Standby | Remarks        → Main, Standby 2
 *        Feb 25+:      Main | Standby 2 | Standby 3 | Remarks
 *        "March 25":   Main | (blank) | Standby 2 | (blank) | Standby 3 | Remarks
 * Names carry "(A)"/"(B)" duty-week suffixes in 2024 — stripped. Shared cells
 * ("Farhan/Ken") put the first name in the slot and keep the raw text in remarks.
 * Names map to mobile_users.id via --map; anything unmapped → slot NULL, raw text
 * kept in remarks, and listed in the summary.
 *
 * Dry-run (default) prints per-sheet counts, unmapped names, PH markers, and —
 * for 2025-02 onwards — the workbook's per-person totals (the "TOTAL" block
 * around N21:O24) next to computePayout() on the same rows priced with the rate
 * seeds from scripts/add-breakdown-roster-tables.ts, so differences can be
 * eyeballed. Known differences: the workbook paid Standby 3 to Ken only, and
 * several 2025 sheets priced 1st at $40/$60 where the seeded card says $30/$40.
 *
 * --apply MERGEs rows with source='IMPORT' and never touches rows whose
 * source='PLAN'. Reads (holiday check, id validation) use the read pool.
 *
 * Run:
 *   npx tsx scripts/import-breakdown-roster-xlsb.ts "<file.xlsb>" \
 *     [--apply] [--check-holidays] [--ken=<mobile_users.id>] \
 *     [--map=Yong=<id>,Farhan=<id>,Peter=<id>,Ken=<id>,Ali=<id>,Syahrul=<id>,Dinie=<id>]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import fs from 'node:fs';
import { colIndex, readWorkbook, type CellValue, type SheetData, type WorkbookData } from '../src/lib/spreadsheet';
import { getPool, getReadPool, sql } from '../src/lib/db';
import { computePayout } from '../src/lib/breakdownRoster/payout';
import { monthRange } from '../src/lib/breakdownRoster/rotation';
import type { RosterCrewMember, RosterDay, RosterRate } from '../src/lib/breakdownRoster/types';

// ---- CLI --------------------------------------------------------------------
const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const CHECK_HOLIDAYS = APPLY || args.includes('--check-holidays');
const KEN_ID = args.find((a) => a.startsWith('--ken='))?.slice(6) ?? null;
const MAP_ARG = args.find((a) => a.startsWith('--map='))?.slice(6) ?? '';
const FILE = args.find((a) => !a.startsWith('--')) ?? '/Users/eliyazar/Downloads/Breakdown Rooster 2026.xlsx';

const HEADER_ROW = 2;
const FIRST_DATA_ROW = 3;
const LAST_DATA_ROW = 33;
const HEADER_COLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
const TOTALS_LABEL_ROW = 20;
const TOTALS_COLS = ['L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T'];
const REMARKS_MAX = 500;
/** First month the seeded rate card covers — totals are only compared from here. */
const FIRST_PRICED_MONTH = '2025-02';
const WEEKDAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ---- names ------------------------------------------------------------------
/** Canonical crew names as the workbook spells them (mapping keys are case-insensitive). */
const KNOWN_NAMES = ['Yong', 'Farhan', 'Peter', 'Ken', 'Ali', 'Syahrul', 'Dinie'] as const;
const ALIASES: Record<string, string> = { 'ah yong': 'Yong', 'ali (ojt)': 'Ali' };

/** "Ah Yong (A)" → "Yong"; "Peter (B)" → "Peter"; unknown text is returned trimmed. */
function canonicalName(raw: string): string {
  const stripped = raw.replace(/\s*\((A|B)\)\s*$/i, '').trim();
  const alias = ALIASES[stripped.toLowerCase()];
  if (alias) return alias;
  const known = KNOWN_NAMES.find((n) => n.toLowerCase() === stripped.toLowerCase());
  return known ?? stripped;
}

function parseMap(spec: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const pair of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    const i = pair.indexOf('=');
    if (i <= 0 || i === pair.length - 1) throw new Error(`Bad --map entry "${pair}" (expected Name=<mobile_users.id>)`);
    map.set(canonicalName(pair.slice(0, i)).toLowerCase(), pair.slice(i + 1).trim());
  }
  return map;
}
const NAME_TO_ID = parseMap(MAP_ARG);
const mappedId = (name: string): string | undefined => NAME_TO_ID.get(name.toLowerCase());
/** Dry-run without a map still needs stable ids so the payout comparison has rows to compare. */
const placeholderId = (name: string): string | null => (APPLY ? null : `name:${name}`);

// ---- rate seeds (keep in sync with scripts/add-breakdown-roster-tables.ts) -----
type Seed = Omit<RosterRate, 'id' | 'userId' | 'note'> & { userId?: string | null; note?: string };
const GENERAL_RATES: Seed[] = [
  { slot: 1, dayType: 'WEEKDAY', amount: 40, effectiveFrom: '2025-02-01', effectiveTo: '2025-02-28' },
  { slot: 1, dayType: 'SAT', amount: 60, effectiveFrom: '2025-02-01', effectiveTo: '2025-02-28' },
  { slot: 1, dayType: 'SUNPH', amount: 100, effectiveFrom: '2025-02-01', effectiveTo: '2025-02-28' },
  { slot: 2, dayType: 'WEEKDAY', amount: 20, effectiveFrom: '2025-02-01', effectiveTo: null },
  { slot: 2, dayType: 'SAT', amount: 30, effectiveFrom: '2025-02-01', effectiveTo: null },
  { slot: 2, dayType: 'SUNPH', amount: 50, effectiveFrom: '2025-02-01', effectiveTo: null },
  { slot: 3, dayType: 'WEEKDAY', amount: 0, effectiveFrom: '2025-02-01', effectiveTo: null },
  { slot: 3, dayType: 'SAT', amount: 0, effectiveFrom: '2025-02-01', effectiveTo: null },
  { slot: 3, dayType: 'SUNPH', amount: 0, effectiveFrom: '2025-02-01', effectiveTo: null },
  { slot: 1, dayType: 'WEEKDAY', amount: 30, effectiveFrom: '2025-03-01', effectiveTo: null },
  { slot: 1, dayType: 'SAT', amount: 40, effectiveFrom: '2025-03-01', effectiveTo: null },
  { slot: 1, dayType: 'SUNPH', amount: 100, effectiveFrom: '2025-03-01', effectiveTo: null },
];
const kenOverrides = (id: string): Seed[] => [
  { slot: 3, dayType: 'WEEKDAY', amount: 20, effectiveFrom: '2025-02-01', effectiveTo: '2026-01-31', userId: id },
  { slot: 1, dayType: 'WEEKDAY', amount: 35, effectiveFrom: '2026-01-01', effectiveTo: '2026-01-31', userId: id },
  { slot: 2, dayType: 'WEEKDAY', amount: 25, effectiveFrom: '2026-01-01', effectiveTo: '2026-01-31', userId: id },
];
/** Ken's overrides attach to --ken, else to Ken's --map id, else (dry-run only) to the placeholder. */
const KEN_RATE_ID = KEN_ID ?? mappedId('Ken') ?? placeholderId('Ken');
function buildRates(): RosterRate[] {
  const seeds = [...GENERAL_RATES, ...(KEN_RATE_ID ? kenOverrides(KEN_RATE_ID) : [])];
  return seeds.map((s, i) => ({ id: i + 1, userId: s.userId ?? null, note: s.note ?? null, ...s }));
}

// ---- workbook parsing -------------------------------------------------------
type Cell = CellValue;
const cellAt = (ws: SheetData, col: string, row: number): Cell => ws.rows[row - 1]?.[colIndex(col)] ?? null;
const text = (c: Cell): string => (c == null ? '' : String(c).trim());
const pad2 = (n: number) => String(n).padStart(2, '0');
/** exceljs hands back date-only cells as UTC midnight, so read the UTC parts. */
const localIso = (d: Date) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;

interface SheetLayout { main: string; standby2: string | null; standby3: string | null; remarks: string | null }

/** Locate slot columns from the row-2 labels ("Main", "Standby", "Standby 2/3", "Remarks"). */
function detectLayout(ws: SheetData): SheetLayout | null {
  let main: string | null = null;
  let standby2: string | null = null;
  let standby3: string | null = null;
  let remarks: string | null = null;
  for (const col of HEADER_COLS) {
    const label = text(cellAt(ws, col, HEADER_ROW)).toLowerCase();
    if (!label) continue;
    if (/^main/.test(label)) main = col;
    else if (/standby\s*3/.test(label)) standby3 = col;
    else if (/standby\s*2/.test(label) || /^standby(\s+duty)?$/.test(label)) standby2 = col;
    else if (/remarks/.test(label)) remarks = col;
  }
  return main ? { main, standby2, standby3, remarks } : null;
}

interface SlotParse { id: string | null; canonical: string | null; note: string | null }

/** Slot cell → id + optional note. Shared cells and unmapped names keep their raw text as a note. */
function parseSlot(raw: string, unmapped: Map<string, number>): SlotParse {
  if (!raw) return { id: null, canonical: null, note: null };
  const parts = raw.split('/').map((p) => p.trim()).filter(Boolean);
  const canonical = canonicalName(parts[0] ?? raw);
  const mapped = mappedId(canonical);
  if (mapped == null) unmapped.set(canonical, (unmapped.get(canonical) ?? 0) + 1);
  const shared = parts.length > 1;
  return { id: mapped ?? placeholderId(canonical), canonical, note: shared || mapped == null ? raw : null };
}

interface ParsedDay extends RosterDay { rowNo: number; dayText: string; names: Record<'main' | 'standby2' | 'standby3', string | null> }
interface ParsedSheet {
  sheet: string;
  month: string; // yyyy-mm
  layout: SheetLayout;
  days: ParsedDay[];
  phDates: string[]; // "(PH)" in column A
  phRemarkDates: string[]; // remarks that are exactly "PH" (2024 convention)
  skippedOutOfMonth: string[];
  weekdayMismatches: string[];
  unmapped: Map<string, number>;
  workbookTotals: Array<{ name: string; total: number }>;
}

function readWorkbookTotals(ws: SheetData): Array<{ name: string; total: number }> {
  const labelCol = TOTALS_COLS.find((c) => /^total$/i.test(text(cellAt(ws, c, TOTALS_LABEL_ROW))));
  if (!labelCol) return [];
  const nameCol = String.fromCharCode(labelCol.charCodeAt(0) - 1);
  const out: Array<{ name: string; total: number }> = [];
  for (let r = TOTALS_LABEL_ROW + 1; r <= TOTALS_LABEL_ROW + 6; r++) {
    const name = text(cellAt(ws, nameCol, r));
    const value = cellAt(ws, labelCol, r);
    if (name && typeof value === 'number') out.push({ name: canonicalName(name), total: value });
  }
  return out;
}

function appendNote(remarks: string | null, label: string, note: string | null): string | null {
  if (!note) return remarks;
  const joined = remarks ? `${remarks} | ${label}: ${note}` : `${label}: ${note}`;
  return joined.slice(0, REMARKS_MAX);
}

function parseSheet(wb: WorkbookData, sheet: string): ParsedSheet | { sheet: string; error: string } {
  const ws = wb.sheets.get(sheet);
  if (!ws) return { sheet, error: 'sheet missing from workbook' };
  const layout = detectLayout(ws);
  if (!layout) return { sheet, error: 'no "Main" header found in row 2' };
  const first = cellAt(ws, 'B', FIRST_DATA_ROW);
  if (!(first instanceof Date)) return { sheet, error: 'B3 is not a date cell' };
  const month = localIso(first).slice(0, 7);

  const parsed: ParsedSheet = { sheet, month, layout, days: [], phDates: [], phRemarkDates: [], skippedOutOfMonth: [], weekdayMismatches: [], unmapped: new Map(), workbookTotals: readWorkbookTotals(ws) };

  for (let r = FIRST_DATA_ROW; r <= LAST_DATA_ROW; r++) {
    const dateCell = cellAt(ws, 'B', r);
    if (!(dateCell instanceof Date)) continue;
    const dateObj = dateCell;
    const date = localIso(dateObj);
    if (date.slice(0, 7) !== month) { parsed.skippedOutOfMonth.push(`r${r} ${date}`); continue; }

    const dayText = text(cellAt(ws, 'A', r));
    if (/\(\s*PH\s*\)/i.test(dayText)) parsed.phDates.push(date);
    const weekdayWord = dayText.match(/^[A-Za-z]+/)?.[0] ?? '';
    if (weekdayWord && weekdayWord.toLowerCase() !== WEEKDAY_NAME[dateObj.getUTCDay()].toLowerCase()) {
      parsed.weekdayMismatches.push(`${date} says "${dayText}" (is ${WEEKDAY_NAME[dateObj.getUTCDay()]})`);
    }

    let remarks: string | null = layout.remarks ? text(cellAt(ws, layout.remarks, r)) || null : null;
    if (remarks && /^PH$/i.test(remarks)) parsed.phRemarkDates.push(date);

    const main = parseSlot(text(cellAt(ws, layout.main, r)), parsed.unmapped);
    const standby2 = parseSlot(layout.standby2 ? text(cellAt(ws, layout.standby2, r)) : '', parsed.unmapped);
    const standby3 = parseSlot(layout.standby3 ? text(cellAt(ws, layout.standby3, r)) : '', parsed.unmapped);
    remarks = appendNote(remarks, 'Main', main.note);
    remarks = appendNote(remarks, 'Standby 2', standby2.note);
    remarks = appendNote(remarks, 'Standby 3', standby3.note);

    parsed.days.push({
      rowNo: r, dayText, date,
      main: main.id, standby2: standby2.id, standby3: standby3.id,
      names: { main: main.canonical, standby2: standby2.canonical, standby3: standby3.canonical },
      remarks, source: 'IMPORT',
    });
  }
  return parsed;
}

// ---- reporting --------------------------------------------------------------
const fmtMoney = (n: number) => n.toFixed(2).padStart(9);

function printTotalsComparison(p: ParsedSheet, rates: RosterRate[]): void {
  if (p.month < FIRST_PRICED_MONTH) return;
  const { from, to } = monthRange(p.month);
  const crewByName = new Map<string, RosterCrewMember>();
  for (const d of p.days) {
    for (const key of ['main', 'standby2', 'standby3'] as const) {
      const name = d.names[key];
      const id = d[key];
      if (name && id) crewByName.set(name, { userId: id, name, email: null, active: true });
    }
  }
  const holidays = new Set([...p.phDates, ...p.phRemarkDates]);
  const report = computePayout({ month: p.month, from, to, days: p.days, rates, holidays, adjustments: [], crew: [...crewByName.values()] });
  const computedByName = new Map(report.rows.map((r) => [r.name, r]));
  /** "1st 5wd/1sa/1su · 2nd …" — duty-day counts so a Δ can be traced to a slot. */
  const breakdown = (name: string) => {
    const row = computedByName.get(name);
    if (!row) return 'no duties on the grid';
    return ([1, 2, 3] as const)
      .map((slot) => `${slot === 1 ? '1st' : slot === 2 ? '2nd' : '3rd'} ${row.cells[slot].WEEKDAY.days}wd/${row.cells[slot].SAT.days}sa/${row.cells[slot].SUNPH.days}su`)
      .join(' · ');
  };

  if (p.workbookTotals.length === 0) {
    console.log('  totals: workbook TOTAL block not found; computed → ' + report.rows.map((r) => `${r.name} ${r.total}`).join(', '));
  } else {
    console.log('  totals (workbook vs computePayout, holidays = workbook PH marks; a missing side counts as 0):');
    const names = new Set([...p.workbookTotals.map((t) => t.name), ...computedByName.keys()]);
    for (const name of names) {
      const wb = p.workbookTotals.find((t) => t.name === name)?.total ?? 0;
      const calc = computedByName.get(name)?.total ?? 0;
      const diff = calc - wb;
      const ok = Math.abs(diff) < 0.005;
      console.log(`    ${name.padEnd(8)} workbook ${fmtMoney(wb)}  computed ${fmtMoney(calc)}${ok ? '   ok' : `   Δ ${diff > 0 ? '+' : ''}${diff.toFixed(2)}   [${breakdown(name)}]`}`);
    }
  }
  if (report.missingDates.length) console.log(`  missing dates in month: ${report.missingDates.length} (${report.missingDates.join(', ')})`);
}

function printSheet(p: ParsedSheet): void {
  const l = p.layout;
  console.log(`\n[${p.sheet}] ${p.month} · ${p.days.length} rows · layout Main=${l.main} S2=${l.standby2 ?? '—'} S3=${l.standby3 ?? '—'} Remarks=${l.remarks ?? '—'}`);
  if (p.skippedOutOfMonth.length) console.log(`  skipped (date outside sheet month): ${p.skippedOutOfMonth.join(', ')}`);
  if (p.phDates.length) console.log(`  PH (column A): ${p.phDates.join(', ')}`);
  if (p.phRemarkDates.length) console.log(`  PH (remarks "PH"): ${p.phRemarkDates.join(', ')}`);
  if (p.weekdayMismatches.length) console.log(`  weekday text mismatch: ${p.weekdayMismatches.join('; ')}`);
  if (p.unmapped.size) console.log(`  unmapped names: ${[...p.unmapped.entries()].map(([n, c]) => `${n}×${c}`).join(', ')}`);
}

// ---- DB ---------------------------------------------------------------------
async function checkHolidays(phDates: string[], from: string, to: string): Promise<void> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query<{ d: string }>(`
      SELECT CONVERT(varchar(10), holiday_date, 23) AS d
      FROM fc_public_holidays
      WHERE holiday_date BETWEEN @from AND @to
    `);
  const inDb = new Set(result.recordset.map((r) => r.d));
  const wbSet = new Set(phDates);
  const missing = [...wbSet].filter((d) => !inDb.has(d)).sort();
  const extra = [...inDb].filter((d) => !wbSet.has(d)).sort();
  console.log(`\nfc_public_holidays ${from}..${to}: ${inDb.size} rows`);
  console.log(`  workbook PH dates missing from fc_public_holidays (${missing.length}): ${missing.join(', ') || '—'}`);
  console.log(`  fc_public_holidays dates the workbook did not mark (${extra.length}): ${extra.join(', ') || '—'}`);
}

async function validateMappedIds(): Promise<void> {
  if (NAME_TO_ID.size === 0) return;
  const pool = await getReadPool();
  const req = pool.request();
  const ids = [...new Set(NAME_TO_ID.values())];
  ids.forEach((id, i) => req.input(`id${i}`, sql.NVarChar(100), id));
  const result = await req.query<{ id: string; full_name: string | null }>(
    `SELECT CAST(id AS NVARCHAR(100)) AS id, full_name FROM mobile_users WHERE CAST(id AS NVARCHAR(100)) IN (${ids.map((_, i) => `@id${i}`).join(', ')})`,
  );
  const found = new Map(result.recordset.map((r) => [r.id, r.full_name]));
  console.log('\n--map check against mobile_users:');
  const missing: string[] = [];
  for (const [name, id] of NAME_TO_ID) {
    const label = found.has(id) ? `→ ${found.get(id) ?? '(no full_name)'}` : '→ NOT FOUND';
    if (!found.has(id)) missing.push(`${name}=${id}`);
    console.log(`  ${name.padEnd(8)} ${id} ${label}`);
  }
  if (missing.length) throw new Error(`--map ids not found in mobile_users: ${missing.join(', ')}`);
}

const MERGE_IMPORT = `
  MERGE fc_breakdown_roster_days AS t
  USING (SELECT @date AS roster_date) AS s ON t.roster_date = s.roster_date
  WHEN MATCHED AND t.source <> 'PLAN' THEN UPDATE SET
    main_user_id = @main, standby2_user_id = @standby2, standby3_user_id = @standby3,
    remarks = @remarks, source = 'IMPORT', updated_by_user_id = NULL, updated_at = GETDATE()
  WHEN NOT MATCHED THEN INSERT
    (roster_date, main_user_id, standby2_user_id, standby3_user_id, remarks, source, updated_by_user_id)
    VALUES (@date, @main, @standby2, @standby3, @remarks, 'IMPORT', NULL)
  OUTPUT $action AS action;
`;

async function applyImport(sheets: ParsedSheet[]): Promise<void> {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const p of sheets) {
      let inserted = 0;
      let updated = 0;
      let keptPlan = 0;
      for (const d of p.days) {
        const result = await new sql.Request(tx)
          .input('date', sql.Date, d.date)
          .input('main', sql.NVarChar(100), d.main)
          .input('standby2', sql.NVarChar(100), d.standby2)
          .input('standby3', sql.NVarChar(100), d.standby3)
          .input('remarks', sql.NVarChar(REMARKS_MAX), d.remarks)
          .query<{ action: string }>(MERGE_IMPORT);
        const action = result.recordset[0]?.action;
        if (action === 'INSERT') inserted++;
        else if (action === 'UPDATE') updated++;
        else keptPlan++;
      }
      console.log(`[apply] ${p.sheet} (${p.month}): inserted ${inserted}, updated ${updated}, kept PLAN ${keptPlan}`);
    }
    await tx.commit();
    console.log('[apply] committed.');
  } catch (err) {
    await tx.rollback().catch(() => undefined);
    throw err;
  }
}

// ---- main -------------------------------------------------------------------
async function run(): Promise<void> {
  const wb = await readWorkbook(fs.readFileSync(FILE), { dates: 'date' });
  const monthSheets = wb.sheetNames.filter((n) => !/formula|incentive/i.test(n));
  console.log(`${FILE}\n${wb.sheetNames.length} sheets, ${monthSheets.length} month sheets; skipped: ${wb.sheetNames.filter((n) => !monthSheets.includes(n)).map((n) => `"${n}"`).join(', ')}`);
  console.log(NAME_TO_ID.size ? `--map: ${[...NAME_TO_ID.entries()].map(([n, id]) => `${n}=${id}`).join(', ')}` : '--map not given: every name counts as unmapped; payout comparison uses "name:<Name>" placeholders');

  const rates = buildRates();
  const parsed: ParsedSheet[] = [];
  for (const sheet of monthSheets) {
    const p = parseSheet(wb, sheet);
    if ('error' in p) { console.log(`\n[${p.sheet}] SKIPPED — ${p.error}`); continue; }
    parsed.push(p);
    printSheet(p);
    printTotalsComparison(p, rates);
  }

  // Cross-sheet checks.
  const seen = new Map<string, string>();
  const dupes: string[] = [];
  for (const p of parsed) for (const d of p.days) { const prev = seen.get(d.date); if (prev) dupes.push(`${d.date} (${prev} → ${p.sheet})`); seen.set(d.date, p.sheet); }
  const unmappedAll = new Map<string, number>();
  for (const p of parsed) for (const [n, c] of p.unmapped) unmappedAll.set(n, (unmappedAll.get(n) ?? 0) + c);
  const phAll = [...new Set(parsed.flatMap((p) => [...p.phDates, ...p.phRemarkDates]))].sort();
  const dates = [...seen.keys()].sort();

  console.log('\n===== SUMMARY =====');
  console.log(`sheets parsed: ${parsed.length}; roster rows: ${dates.length} (${dates[0]} … ${dates.at(-1)})`);
  console.log(`duplicate dates across sheets (later sheet wins): ${dupes.length ? dupes.join(', ') : 'none'}`);
  console.log(`unmapped names (slot → NULL on --apply, raw text kept in remarks): ${unmappedAll.size ? [...unmappedAll.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n}×${c}`).join(', ') : 'none'}`);
  console.log(`PH markers (${phAll.length}): ${phAll.join(', ')}`);
  console.log(
    KEN_RATE_ID
      ? `rates: general card + Ken overrides on ${KEN_RATE_ID}${KEN_ID ? ' (--ken)' : mappedId('Ken') ? ' (--map)' : ' (dry-run placeholder)'}`
      : 'rates: general card only — Ken overrides NOT applied (pass --ken=<id> or map Ken); Ken totals will differ from the workbook.',
  );

  if (CHECK_HOLIDAYS) await checkHolidays(phAll, dates[0], dates.at(-1)!);

  if (!APPLY) { console.log('\nDRY RUN — no DB writes. Re-run with --apply (and --map=…) to write fc_breakdown_roster_days.'); return; }

  await validateMappedIds();
  await applyImport(parsed);
}

run()
  .then(() => process.exit(0))
  .catch((e) => { console.error('import failed:', e); process.exit(1); });
