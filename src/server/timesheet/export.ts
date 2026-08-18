/**
 * Excel export for the OT + incentive timesheet.
 *
 * Fills templates/ot-incentive-template.xlsx — a cleaned copy of the payroll
 * department's own workbook (one sheet per month, all row formulas, styling,
 * merges and the hidden payroll-code block intact). Only INPUT cells are
 * written; every computed figure stays a live formula, recalculated by Excel
 * on open (fullCalcOnLoad), so the exported file behaves exactly like the
 * hand-maintained original.
 *
 * Input cells per month sheet:
 *   Q1/CC1 employee code · Q2/CC2 name · Q3 department
 *   B10:B40 dates · D/E work start/end · Y less-standby hours
 *   AA in-house daily trips ($) · AB attach-out ($) · AC limo ($)
 */
import path from 'path';
import ExcelJS from 'exceljs';
import { clockToMin } from './calc';
import type { Timesheet } from './timesheet';

const TEMPLATE_PATH = path.join(
  process.cwd(),
  'src/server/timesheet/templates/ot-incentive-template.xlsx',
);

/** Template sheet names, index = month-1. */
const TEMPLATE_SHEETS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
] as const;

/** Exported sheet names follow the original workbook's convention. */
const EXPORT_SHEETS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUNE',
  'JULY', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
] as const;

/** An "HH:mm" clock as an Excel time-of-day value (epoch-day date). */
function clockCell(clock: string): Date | null {
  const min = clockToMin(clock);
  if (min == null) return null;
  return new Date(Date.UTC(1899, 11, 30, Math.floor(min / 60), min % 60));
}

const MIDNIGHT = new Date(Date.UTC(1899, 11, 30, 0, 0));

/**
 * Build the workbook for one employee across the given monthly timesheets
 * (same employee, ascending months, all within one calendar year).
 */
export async function buildTimesheetWorkbook(timesheets: Timesheet[]): Promise<Buffer> {
  if (!timesheets.length) throw new Error('No months to export');

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(TEMPLATE_PATH);

  const wanted = new Map<string, Timesheet>();
  for (const ts of timesheets) {
    const monthIdx = Number(ts.month.slice(5)) - 1;
    wanted.set(TEMPLATE_SHEETS[monthIdx], ts);
  }

  for (const ws of [...workbook.worksheets]) {
    if (!wanted.has(ws.name)) workbook.removeWorksheet(ws.id);
  }

  // The source workbook carries printer-default DPI of -1, which serializes
  // as 4294967295 and makes Excel demand a repair on open. Strip it.
  for (const ws of workbook.worksheets) {
    const setup = ws.pageSetup as Record<string, unknown>;
    delete setup.horizontalDpi;
    delete setup.verticalDpi;
  }

  for (const [sheetName, ts] of wanted) {
    const ws = workbook.getWorksheet(sheetName);
    if (!ws) continue;
    const monthIdx = Number(ts.month.slice(5)) - 1;
    const year = ts.month.slice(0, 4);
    ws.name = `${EXPORT_SHEETS[monthIdx]} ${year}`;

    const { employee } = ts;
    ws.getCell('Q1').value = employee.employeeCode ?? '';
    ws.getCell('Q2').value = employee.name.toUpperCase();
    ws.getCell('Q3').value = employee.department ?? '';
    ws.getCell('CC1').value = employee.employeeCode ?? '';
    ws.getCell('CC2').value = employee.name.toUpperCase();

    for (const day of ts.days) {
      const dayNum = Number(day.date.slice(8));
      const row = 9 + dayNum;
      const [y, m, d] = day.date.split('-').map(Number);
      ws.getCell(`B${row}`).value = new Date(Date.UTC(y, m - 1, d));
      ws.getCell(`D${row}`).value = clockCell(day.start) ?? MIDNIGHT;
      ws.getCell(`E${row}`).value = clockCell(day.end) ?? MIDNIGHT;
      ws.getCell(`Y${row}`).value = day.lessStandbyHours;
      ws.getCell(`AA${row}`).value = day.tripsAmount;
      ws.getCell(`AB${row}`).value = day.attachOutAmount;
      ws.getCell(`AC${row}`).value = day.limoAmount;
    }
  }

  // Sheets in chronological order; make the first one active (the template's
  // stored active index may point at a removed sheet otherwise).
  workbook.views = [
    { x: 0, y: 0, width: 20000, height: 20000, firstSheet: 0, activeTab: 0, visibility: 'visible' },
  ];
  workbook.calcProperties.fullCalcOnLoad = true;

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}
