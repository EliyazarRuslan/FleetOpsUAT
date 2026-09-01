import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { buildTimesheetWorkbook } from './export';
import type { Timesheet, TimesheetDay } from './timesheet';

function makeDay(date: string, weekday: number, overrides: Partial<TimesheetDay> = {}): TimesheetDay {
  return {
    date, weekday, publicHoliday: null,
    start: weekday === 7 ? '' : '08:30',
    end: weekday === 7 ? '' : weekday === 6 ? '12:30' : '17:30',
    timeIn: '', timeOut: '', otTimeIn: '', otTimeOut: '', jobRefs: [],
    ot15: 0, ot20: 0, workSaturday: 0, totalLessMeal: 0, totalNet: 0,
    lessStandbyHours: 0, standby: false, otCapped: false,
    tripsAmount: 0, tripsOverridden: false, attachOutAmount: 0, limoAmount: 0,
    allowanceTotal: 0, detailingJobs: 0, breakdownJobs: 0, detailCount: 0,
    recoveryFormJobs: 0, recoveryFormDetails: 0,
    declaredOtHours: 0, otReasons: [], remarks: null,
    incentiveDeduction: 0, deductionRemarks: null, hasAdjustment: false,
    ...overrides,
  };
}

function julyTimesheet(): Timesheet {
  const days: TimesheetDay[] = [];
  for (let d = 1; d <= 31; d++) {
    const date = `2026-07-${String(d).padStart(2, '0')}`;
    const wd = ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
    days.push(makeDay(date, wd));
  }
  days[0] = { ...days[0], tripsAmount: 488 };
  days[1] = { ...days[1], end: '21:00', ot15: 3.5 };
  return {
    employee: {
      mobileUserId: 'mu_1', name: 'Chia Seng Lim', email: 'csl@example.com',
      employeeCode: 'SG00161', department: 'CUSTOMER CARE', satGroup: 'A',
    },
    month: '2026-07',
    days,
    totals: {
      ot15: 3.5, ot20: 0, totalLessMeal: 3.5, totalNet: 3.5, standbyDays: 0,
      tripsAmount: 488, attachOutAmount: 0, limoAmount: 0, allowanceTotal: 488,
      detailingJobs: 0, breakdownJobs: 0, workedDays: 27,
    },
  };
}

describe('buildTimesheetWorkbook', () => {
  it('fills the payroll template faithfully for one month', async () => {
    const buffer = await buildTimesheetWorkbook([julyTimesheet()]);
    expect(buffer.length).toBeGreaterThan(10000);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    expect(wb.worksheets.map((w) => w.name)).toEqual(['JULY 2026']);
    const ws = wb.getWorksheet('JULY 2026')!;

    // Identity header + hidden payroll block copy.
    expect(ws.getCell('Q1').value).toBe('SG00161');
    expect(ws.getCell('Q2').value).toBe('CHIA SENG LIM');
    expect(ws.getCell('Q3').value).toBe('CUSTOMER CARE');
    expect(ws.getCell('CC2').value).toBe('CHIA SENG LIM');

    // Day rows: date + clocks written as values, formulas untouched.
    const b10 = ws.getCell('B10').value as Date;
    expect(b10.getUTCFullYear()).toBe(2026);
    expect(b10.getUTCMonth()).toBe(6);
    const e11 = ws.getCell('E11').value as Date; // day 2 ends 21:00
    expect(e11.getUTCHours()).toBe(21);
    expect(ws.getCell('AA10').value).toBe(488);

    // Live formulas survive (the whole point of the template approach).
    const f10 = ws.getCell('F10');
    expect(String((f10.value as { formula?: string })?.formula ?? f10.formula)).toContain('IF(A10>=7');
    const cc5 = ws.getCell('CC5');
    expect(String((cc5.value as { formula?: string })?.formula ?? cc5.formula)).toContain('Q41');

    // Excel must recalculate on open (exceljs writes calcPr but does not
    // parse it back on load, so assert against the raw workbook.xml).
    const zip = await JSZip.loadAsync(buffer);
    const workbookXml = await zip.file('xl/workbook.xml')!.async('string');
    expect(workbookXml).toContain('fullCalcOnLoad="1"');

    // The source workbook's printer-default DPI (-1 → 4294967295) makes Excel
    // demand a repair on open — must never survive into the export.
    const sheetNames = Object.keys(zip.files).filter(
      (n) => n.startsWith('xl/worksheets/') && n.endsWith('.xml'),
    );
    for (const name of sheetNames) {
      const xml = await zip.file(name)!.async('string');
      expect(xml).not.toContain('4294967295');
    }
  });

  it('exports a multi-month range with one sheet per month, chronological', async () => {
    const june: Timesheet = {
      ...julyTimesheet(),
      month: '2026-06',
      days: julyTimesheet().days.slice(0, 30).map((d, i) => ({
        ...d, date: `2026-06-${String(i + 1).padStart(2, '0')}`,
      })),
    };
    const buffer = await buildTimesheetWorkbook([june, julyTimesheet()]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['JUNE 2026', 'JULY 2026']);
    // 30-day month leaves row 40 (day 31) without a date.
    const ws = wb.getWorksheet('JUNE 2026')!;
    expect(ws.getCell('B40').value).toBeNull();
  });

  it('refuses an empty export', async () => {
    await expect(buildTimesheetWorkbook([])).rejects.toThrow('No months to export');
  });
});
