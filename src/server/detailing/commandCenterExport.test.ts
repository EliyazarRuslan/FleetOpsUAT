import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ getReadPool: vi.fn() }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool, sql: { VarChar: () => 'VarChar' } }));

import {
  CommandCenterExportError,
  buildCommandCenterExportQuery,
  exportCommandCenterJobs,
  parseCommandCenterExportFilters,
} from './commandCenterExport';

const parse = (qs: string) => parseCommandCenterExportFilters(new URLSearchParams(qs));

describe('parseCommandCenterExportFilters', () => {
  it('no params = the legacy all-dates export', () => {
    expect(parse('')).toEqual({ date: null, pic: '', q: '' });
  });

  it('reads the board date and filters', () => {
    expect(parse('date=2026-10-09&pic=Ali&q=%20SBA1%20')).toEqual({ date: '2026-10-09', pic: 'Ali', q: 'SBA1' });
  });

  it('rejects a malformed date instead of silently exporting every day', () => {
    expect(() => parse('date=09/10/2026')).toThrow(CommandCenterExportError);
    expect(() => parse('date=2026-02-30')).toThrow(CommandCenterExportError);
  });
});

describe('buildCommandCenterExportQuery', () => {
  it('keeps the original unfiltered query when no date is given', () => {
    const { text, inputs } = buildCommandCenterExportQuery({ date: null, pic: '', q: '' });
    expect(text).not.toContain('WHERE');
    expect(text).toContain('TOP 5000');
    expect(inputs).toEqual([]);
  });

  it('scopes to the day, leaving cancelled jobs out like the board day total', () => {
    const { text, inputs } = buildCommandCenterExportQuery({ date: '2026-10-09', pic: '', q: '' });
    expect(text).toContain('job_date = @date');
    expect(text).toContain("status <> 'CANCELLED'");
    expect(inputs).toEqual([{ name: 'date', value: '2026-10-09' }]);
  });

  it('applies the board PIC and search as parameters, never interpolated', () => {
    const { text, inputs } = buildCommandCenterExportQuery({ date: '2026-10-09', pic: "O'Neil", q: 'SBA' });
    expect(text).not.toContain("O'Neil");
    expect(text).toContain('job_pic LIKE @pic');
    expect(text).toContain('detail_id LIKE @q');
    expect(inputs).toContainEqual({ name: 'pic', value: "%O'Neil%" });
    expect(inputs).toContainEqual({ name: 'q', value: '%SBA%' });
  });
});

describe('exportCommandCenterJobs', () => {
  beforeEach(() => vi.clearAllMocks());

  it('binds inputs and maps rows to the sheet columns', async () => {
    const input = vi.fn();
    const query = vi.fn(async () => ({
      recordset: [{ job_date: '2026-10-09', vehicle_number: 'SBA1X', time_slot: '0930', status: null, job_pic: 'Ali', pick_up_by: null, job_scope: 'Wash' }],
    }));
    const req = { input, query };
    input.mockReturnValue(req);
    m.getReadPool.mockResolvedValue({ request: () => req });

    const rows = await exportCommandCenterJobs({ date: '2026-10-09', pic: '', q: '' });
    expect(input).toHaveBeenCalledWith('date', 'VarChar', '2026-10-09');
    expect(rows).toEqual([{ 'Job Date': '2026-10-09', Vehicle: 'SBA1X', 'Time Slot': '0930', Status: '', 'Job PIC': 'Ali', 'Pick Up By': '', 'Job Scope': 'Wash' }]);
  });
});
