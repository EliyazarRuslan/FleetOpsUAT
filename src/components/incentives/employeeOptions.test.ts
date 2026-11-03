import { describe, expect, it } from 'vitest';
import { employeeOptions } from './employeeOptions';

const base = { email: 'a@x', department: null, satGroup: null };

describe('employeeOptions', () => {
  it('labels by name with jobs and code as the searchable hint', () => {
    expect(
      employeeOptions([
        { ...base, mobileUserId: '1', name: 'Ali', employeeCode: 'E01', monthJobs: 1 },
        { ...base, mobileUserId: '2', name: 'Bo', employeeCode: null, monthJobs: 0 },
        { ...base, mobileUserId: '3', name: 'Cy', employeeCode: null, monthJobs: 1200 },
      ]),
    ).toEqual([
      { value: '1', label: 'Ali', hint: 'E01 · 1 job' },
      { value: '2', label: 'Bo', hint: undefined },
      { value: '3', label: 'Cy', hint: '1,200 jobs' },
    ]);
  });
});
