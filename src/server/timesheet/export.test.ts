import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { buildTimesheetWorkbook, hasLedgerActivity, type ReceiptLoader } from './export';
import type { Timesheet, TimesheetDay } from './timesheet';
import type { DayReceipt } from '@/lib/earningsLedger/types';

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
    assignedJobs: 0, assignedRecoveryJobs: 0, assignedJobRefs: [],
    rosterSlot: null, rosterDayType: null, rosterDutyAmount: 0, lineDeductions: 0,
    ...overrides,
  };
}

/** No receipts needed — the fixture month has no ledger activity. */
const noReceipts: ReceiptLoader = async () => {
  throw new Error('receipt loader must not be called for an inactive day');
};

function receiptFor(date: string): DayReceipt {
  return {
    date,
    lines: [
      {
        kind: 'JOB', id: `rep-${date}`, category: 'DETAILING', jobRef: 'CRSVC-1', vehicleNumber: 'SBA1A',
        startTime: '09:00', otStart: null, otEnd: null, numDetails: 2, majorClaimAmount: 12, detailAmount: 4,
        tripAllowance: 0, amount: 16, visitSeq: 1, remarks: 'left keys at counter', detailReason: 'washed the second car',
        amendments: [{ fromDetails: 1, toDetails: 2, by: 'Yusni', at: `${date}T09:30:00.000Z`, reason: 'second car', via: 'MOBILE' }],
        deductions: [{ id: 1, date, targetKind: 'JOB', targetRef: `rep-${date}`, amount: 6, remarks: 'Rework', byName: 'CCE', at: `${date}T10:00:00.000Z` }],
      },
      { kind: 'DAILY_WD', id: 'DAILY_WD:DETAILING', category: 'DETAILING', amount: 10, evidence: { jobRefs: ['CRSVC-1'], note: '1 job assigned by CCE' }, deductions: [] },
    ],
    dayDeduction: null,
    totals: { jobs: 1, detailingJobs: 1, recoveryJobs: 0, gross: 26, deductions: 6, net: 20, tripAllowance: 0 },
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
      detailingJobs: 0, breakdownJobs: 0, workedDays: 27, deductions: 0, rosterDuty: 0,
    },
    deductionsByCategory: { detailing: 0, recovery: 0 },
    deductionsByKind: { detailing: {}, recovery: {} },
    rosterAdjustments: 0,
  };
}

describe('buildTimesheetWorkbook', () => {
  it('fills the payroll template faithfully for one month', async () => {
    const buffer = await buildTimesheetWorkbook([julyTimesheet()], noReceipts);
    expect(buffer.length).toBeGreaterThan(10000);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    expect(wb.worksheets.map((w) => w.name)).toEqual(['JULY 2026', 'Statement JUL 2026']);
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
    const buffer = await buildTimesheetWorkbook([june, julyTimesheet()], noReceipts);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'JUNE 2026', 'JULY 2026', 'Statement JUN 2026', 'Statement JUL 2026',
    ]);
    // 30-day month leaves row 40 (day 31) without a date.
    const ws = wb.getWorksheet('JUNE 2026')!;
    expect(ws.getCell('B40').value).toBeNull();
  });

  it('refuses an empty export', async () => {
    await expect(buildTimesheetWorkbook([], noReceipts)).rejects.toThrow('No months to export');
  });

  it('itemises the Statement sheet from the receipts of the active days only', async () => {
    const ts = julyTimesheet();
    ts.days[0] = { ...ts.days[0], detailingJobs: 1, assignedJobs: 1, assignedJobRefs: ['CRSVC-1'] };
    ts.days[2] = { ...ts.days[2], rosterSlot: 1, rosterDayType: 'WEEKDAY', rosterDutyAmount: 30 };
    const asked: string[] = [];
    const loader: ReceiptLoader = async (mobileUserId, email, date) => {
      asked.push(`${mobileUserId}|${email}|${date}`);
      return receiptFor(date);
    };

    const buffer = await buildTimesheetWorkbook([ts], loader);
    expect(asked).toEqual(['mu_1|csl@example.com|2026-07-01', 'mu_1|csl@example.com|2026-07-03']);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('Statement JUL 2026')!;
    expect(ws.getRow(1).values).toEqual([
      undefined, 'Date', 'Line', 'Category', 'Job / Slot', 'Visit', 'Evidence', 'Gross $', 'Deduction $', 'Reason', 'Net $',
      'Amended', 'Change reason', 'Detail reason', 'Remarks',
    ]);
    // 2 days × (job + its deduction + Daily WD) + TOTAL.
    expect(ws.rowCount).toBe(1 + 6 + 1);
    expect(ws.getRow(2).values).toEqual([
      undefined, 'Wed 01 Jul', 'Job report', 'DETAILING', 'CRSVC-1 · SBA1A', '01',
      'start 09:00 · major $12.00 · 2 details', 16, undefined, '', 10,
      '1 → 2', 'second car', 'washed the second car', 'left keys at counter',
    ]);
    expect(ws.getRow(3).getCell(8).value).toBe(6);
    expect(ws.getRow(3).getCell(9).value).toBe('Rework · by CCE · 2026-07-01');
    expect(ws.getRow(3).getCell(11).value).toBe('');
    const total = ws.getRow(8);
    expect(total.getCell(1).value).toBe('TOTAL');
    expect(total.getCell(7).value).toBe(52);
    expect(total.getCell(8).value).toBe(12);
    expect(total.getCell(10).value).toBe(40);
    expect(total.font?.bold).toBe(true);
  });

  it('treats assigned, rostered and deducted days as active even without a report', () => {
    const idle = makeDay('2026-07-06', 1);
    expect(hasLedgerActivity(idle)).toBe(false);
    expect(hasLedgerActivity({ ...idle, assignedJobs: 1 })).toBe(true);
    expect(hasLedgerActivity({ ...idle, rosterSlot: 2 })).toBe(true);
    expect(hasLedgerActivity({ ...idle, lineDeductions: 5 })).toBe(true);
    expect(hasLedgerActivity({ ...idle, incentiveDeduction: 5 })).toBe(true);
    expect(hasLedgerActivity({ ...idle, breakdownJobs: 1 })).toBe(true);
  });
});
