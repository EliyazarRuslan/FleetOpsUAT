import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import type { ApiResponse, EmployeeRow, Timesheet } from './types';

async function fetchJson<T>(url: string): Promise<ApiResponse<T>> {
  const res = await fetch(url);
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as ApiResponse<T>;
    throw new Error(err.error ?? 'Request failed');
  }
  const body = (await res.json()) as ApiResponse<T>;
  if (!body.success) throw new Error(body.error ?? 'Request failed');
  return body;
}

/**
 * The two queries behind the time record: the month's crew list and the
 * selected person's sheet. Without an explicit pick, the first crew member
 * with jobs that month (else the first listed) is shown.
 */
export function useTimesheetData(month: string, crew: string | null) {
  const employeesQuery = useQuery<ApiResponse<EmployeeRow[]>>({
    queryKey: ['timesheet-employees', month],
    queryFn: () => fetchJson(`/api/incentives/timesheet/employees?month=${month}`),
  });
  const employees = useMemo(() => employeesQuery.data?.data ?? [], [employeesQuery.data]);

  const effectiveUserId =
    crew || employees.find((e) => e.monthJobs > 0)?.mobileUserId || employees[0]?.mobileUserId || '';

  const timesheetQuery = useQuery<ApiResponse<Timesheet>>({
    queryKey: ['timesheet', effectiveUserId, month],
    queryFn: () => fetchJson(`/api/incentives/timesheet?mobileUserId=${encodeURIComponent(effectiveUserId)}&month=${month}`),
    enabled: !!effectiveUserId,
  });

  return { employeesQuery, employees, effectiveUserId, timesheetQuery, ts: timesheetQuery.data?.data };
}

/** Payroll template Excel for one employee-month; errors surface as a toast. */
export async function downloadTimesheetExport(mobileUserId: string, month: string, employeeName: string): Promise<void> {
  try {
    const res = await fetch(`/api/incentives/timesheet/export?mobileUserId=${encodeURIComponent(mobileUserId)}&from=${month}`);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as ApiResponse<unknown>;
      throw new Error(j.error ?? 'Export failed');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${employeeName} OT ${month}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Export failed');
  }
}
