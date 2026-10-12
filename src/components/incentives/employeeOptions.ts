import type { ComboboxOption } from '@/components/ui/form/comboboxModel';
import { fmtCount } from '@/lib/format/number';
import type { EmployeeRow } from './time-record/types';

/** Employee picker rows: the name, with code and this month's jobs as the searchable hint. */
export function employeeOptions(employees: readonly EmployeeRow[]): ComboboxOption[] {
  return employees.map((e) => {
    const parts = [e.employeeCode, e.monthJobs > 0 ? fmtCount(e.monthJobs, 'job') : null].filter(Boolean);
    return { value: e.mobileUserId, label: e.name, hint: parts.length > 0 ? parts.join(' · ') : undefined };
  });
}
