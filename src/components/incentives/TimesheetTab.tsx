'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Spinner from '@/components/ui/spinner';
import { toast } from '@/components/ui/Toast';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import IncentiveTable from './time-record/IncentiveTable';
import DayEditor from './time-record/DayEditor';
import {
  DOW_LABELS,
  type ApiResponse,
  type EmployeeRow,
  type Timesheet,
  type TimesheetDay,
} from './time-record/types';

const DAY_COLUMNS = 10;

const MONTH_LONG = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
] as const;

const SG_MONTH_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit',
});
function currentSgMonth(): string {
  return SG_MONTH_FMT.format(new Date());
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** "01 SEPTEMBER 2026 - 30 SEPTEMBER 2026" — the record sheet's Month/Year line. */
function monthYearLine(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const name = MONTH_LONG[m - 1];
  return `01 ${name} ${y} - ${days} ${name} ${y}`;
}

/** "1-Sep" date cell. */
function dateCell(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  const mon = MONTH_LONG[m - 1].slice(0, 3);
  return `${d}-${mon.charAt(0)}${mon.slice(1).toLowerCase()}`;
}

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
 * Incentives — Employee Monthly Time Record (mirrors the GBCR paper form):
 * incentive-type table up top, identity header, one row per day fed by the
 * mobile detailing/recovery reports (Time In/Out = job start/end, OT window,
 * OT reason + job refs, No. of Detailing), remarks per day. Clicking a day
 * opens its editor — same concept as the detailing planner rows.
 */
export default function TimesheetTab() {
  const { canDo } = useModulePermissions('incentives');
  const canEdit = canDo('timesheet-edit');
  const canExport = canDo('export');

  const [month, setMonth] = useState(() => currentSgMonth());
  const [mobileUserId, setMobileUserId] = useState('');
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const employeesQuery = useQuery<ApiResponse<EmployeeRow[]>>({
    queryKey: ['timesheet-employees', month],
    queryFn: () => fetchJson(`/api/incentives/timesheet/employees?month=${month}`),
  });
  const employees = useMemo(() => employeesQuery.data?.data ?? [], [employeesQuery.data]);

  const effectiveUserId =
    mobileUserId || employees.find((e) => e.monthJobs > 0)?.mobileUserId || employees[0]?.mobileUserId || '';

  const timesheetQuery = useQuery<ApiResponse<Timesheet>>({
    queryKey: ['timesheet', effectiveUserId, month],
    queryFn: () => fetchJson(`/api/incentives/timesheet?mobileUserId=${encodeURIComponent(effectiveUserId)}&month=${month}`),
    enabled: !!effectiveUserId,
  });
  const ts = timesheetQuery.data?.data;

  const downloadExport = async () => {
    if (!effectiveUserId) return;
    setExporting(true);
    try {
      const res = await fetch(
        `/api/incentives/timesheet/export?mobileUserId=${encodeURIComponent(effectiveUserId)}&from=${month}`,
      );
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as ApiResponse<unknown>;
        throw new Error(j.error ?? 'Export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${ts?.employee.name ?? 'timesheet'} OT ${month}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">Employee</span>
          <Select
            value={effectiveUserId}
            onChange={(e) => setMobileUserId(e.target.value)}
            className="min-w-[240px]"
            options={employees.map((e) => ({
              value: e.mobileUserId,
              label: `${e.name}${e.monthJobs > 0 ? ` · ${e.monthJobs} job${e.monthJobs === 1 ? '' : 's'}` : ''}`,
            }))}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">Month</span>
          <span className="flex items-center gap-1">
            <Button variant="secondary" size="sm" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="Previous month">‹</Button>
            <input
              type="month"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              className="rounded border border-[var(--color-warm-border)] bg-white px-2 py-1.5 text-sm"
            />
            <Button variant="secondary" size="sm" onClick={() => setMonth((m) => shiftMonth(m, 1))} aria-label="Next month">›</Button>
          </span>
        </label>
        <div className="ml-auto">
          <Button
            onClick={downloadExport}
            disabled={!canExport || exporting || !ts}
            title={canExport ? 'Payroll template Excel' : 'Not permitted for your role'}
          >
            {exporting ? 'Preparing…' : 'Download Excel'}
          </Button>
        </div>
      </div>

      {employeesQuery.isError && (
        <div className="card p-6 text-sm text-[var(--color-danger)]">
          {employeesQuery.error instanceof Error ? employeesQuery.error.message : 'Failed to load employees'}
        </div>
      )}
      {timesheetQuery.isLoading && (
        <div className="card flex justify-center p-10"><Spinner size="lg" /></div>
      )}
      {timesheetQuery.isError && (
        <div className="card p-6 text-sm text-[var(--color-danger)]">
          {timesheetQuery.error instanceof Error ? timesheetQuery.error.message : 'Failed to load timesheet'}
        </div>
      )}

      {ts && (
        <div className="card space-y-6 p-6">
          {/* Incentive-type tables (top block of the record sheet) — DETAILING
              jobs feed the left table, RECOVERY/BREAKDOWN jobs the right. */}
          <div className="grid gap-8 min-[1400px]:grid-cols-2">
            <IncentiveTable
              key={`${ts.employee.email}-${month}-detailing`}
              email={ts.employee.email}
              month={month}
              category="DETAILING"
              title="Detailing"
              rows={ts.incentiveRows.filter((r) => r.category === 'DETAILING')}
              mobileAmounts={ts.mobileAmounts.detailing}
              canEdit={canEdit}
            />
            <IncentiveTable
              key={`${ts.employee.email}-${month}-recovery`}
              email={ts.employee.email}
              month={month}
              category="RECOVERY"
              title="Recovery"
              rows={ts.incentiveRows.filter((r) => r.category === 'RECOVERY')}
              mobileAmounts={ts.mobileAmounts.recovery}
              canEdit={canEdit}
            />
          </div>

          {/* Record title */}
          <div className="border-y border-[var(--color-warm-border)] py-4 text-center">
            <p className="text-2xs font-semibold tracking-[var(--tracking-eyebrow)] text-[var(--color-primary-dark,#b47500)] uppercase">
              Employee Monthly Time Record
            </p>
            <p className="mt-1 text-xl font-extrabold tracking-wide text-charcoal">{monthYearLine(month)}</p>
            <p className="mt-0.5 text-xs text-neutral-500">
              {ts.employee.name.toUpperCase()}
              {ts.employee.employeeCode ? ` · ${ts.employee.employeeCode}` : ''} · GBCR
            </p>
          </div>

          {/* Day grid */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1020px] border-collapse text-sm">
              <thead>
                <tr className="bg-charcoal text-2xs font-semibold tracking-[var(--tracking-label)] text-white uppercase">
                  <th className="rounded-tl-lg px-3 py-2 text-left" colSpan={2}>Date / Day</th>
                  <th className="w-20 px-2 py-2">Time In</th>
                  <th className="w-20 px-2 py-2">Time Out</th>
                  <th className="w-24 px-2 py-2 text-[var(--color-primary)]">OT Time In</th>
                  <th className="w-24 px-2 py-2 text-[var(--color-primary)]">OT Time Out</th>
                  <th className="px-2 py-2 text-left">Reason for OT / Job Number</th>
                  <th className="w-28 px-2 py-2">No. of Detailing</th>
                  <th className="w-28 px-2 py-2">No. of Recovery</th>
                  <th className="rounded-tr-lg px-2 py-2 text-left">Remarks</th>
                </tr>
              </thead>
              <tbody>
                {ts.days.map((d) => (
                  <DayRow
                    key={d.date}
                    day={d}
                    editing={editingDate === d.date}
                    canEdit={canEdit}
                    email={ts.employee.email}
                    mobileUserId={ts.employee.mobileUserId}
                    onToggle={() => setEditingDate(editingDate === d.date ? null : d.date)}
                    onClose={() => setEditingDate(null)}
                  />
                ))}
              </tbody>
            </table>
          </div>

        </div>
      )}

      <p className="text-xs text-neutral-500">
        Time In/Out, OT window, OT reason, job numbers, No. of Detailing and No. of Recovery flow
        from the mobile detailing + recovery reports. Click a day to see the jobs submitted that day
        (with the day&apos;s job and incentive totals), add remarks, time overrides or an incentive
        deduction. The incentive tables auto-suggest Amount $ (CCR) from the month&apos;s mobile claims.
      </p>
    </div>
  );
}

/* ── Day row ─────────────────────────────────────────────────────────────── */

function DayRow({
  day: d,
  editing,
  canEdit,
  email,
  mobileUserId,
  onToggle,
  onClose,
}: {
  day: TimesheetDay;
  editing: boolean;
  canEdit: boolean;
  email: string;
  mobileUserId: string;
  onToggle: () => void;
  onClose: () => void;
}) {
  const isSunday = d.weekday === 7;
  const isSaturday = d.weekday === 6;
  const worked = d.detailingJobs + d.breakdownJobs > 0;
  const remarks = d.remarks ?? (isSunday ? 'OFF' : '');
  const hasOt = d.otTimeIn !== '' || d.otTimeOut !== '';
  const detailingCount = Math.max(d.detailCount - d.recoveryFormDetails, 0);
  const recoveryCount = d.breakdownJobs + d.recoveryFormJobs;
  const cell = 'border-b border-[var(--color-warm-border)] px-2 py-1.5 text-center tabular-nums';

  return (
    <>
      <tr
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
        tabIndex={0}
        aria-expanded={editing}
        className={[
          'interactive cursor-pointer hover:bg-[var(--color-primary)]/5',
          d.publicHoliday
            ? 'bg-amber-50'
            : isSunday
              ? 'bg-neutral-50'
              : isSaturday
                ? 'bg-[var(--color-cream)]/60'
                : 'bg-white',
        ].join(' ')}
        title={d.publicHoliday ?? undefined}
      >
        <td className={`${cell} w-16 pl-3 text-left font-semibold text-charcoal`}>{dateCell(d.date)}</td>
        <td className={`${cell} w-14 text-left text-xs font-semibold ${isSunday ? 'text-[var(--color-danger)]' : 'text-neutral-500'}`}>
          {DOW_LABELS[d.weekday]}
          {d.publicHoliday && (
            <span className="ml-1 rounded bg-[var(--color-warning)]/15 px-1 py-px text-[9px] font-bold text-[var(--color-warning)]">PH</span>
          )}
        </td>
        <td className={cell}>{worked ? d.timeIn : ''}</td>
        <td className={cell}>{worked ? d.timeOut : ''}</td>
        <td className={`${cell} ${hasOt ? 'font-semibold text-[var(--color-primary-dark,#b47500)]' : ''}`}>{d.otTimeIn}</td>
        <td className={`${cell} ${hasOt ? 'font-semibold text-[var(--color-primary-dark,#b47500)]' : ''}`}>
          {d.otTimeOut}
          {d.otCapped && <span className="ml-0.5 text-3xs text-[var(--color-warning)]" title="Past midnight — capped">†</span>}
        </td>
        <td className={`${cell} text-left`}>
          {d.otReasons.length > 0 && <span className="mr-1.5 text-neutral-700">{d.otReasons.join('; ')}</span>}
          {d.jobRefs.map((ref) => (
            <span key={ref} className="mr-1 rounded bg-neutral-100 px-1.5 py-px font-mono text-3xs text-neutral-500">
              {ref}
            </span>
          ))}
        </td>
        <td className={`${cell} font-semibold text-charcoal`}>{detailingCount > 0 ? detailingCount : ''}</td>
        <td className={`${cell} font-semibold text-charcoal`}>{recoveryCount > 0 ? recoveryCount : ''}</td>
        <td className={`${cell} text-left text-xs font-semibold text-neutral-600`}>
          {remarks}
          {d.incentiveDeduction > 0 && (
            <span className="ml-1 rounded bg-red-50 px-1 py-px text-3xs font-bold text-[var(--color-danger)]" title={d.deductionRemarks ?? 'Incentive deduction'}>
              −${d.incentiveDeduction.toFixed(2)}
            </span>
          )}
        </td>
      </tr>
      {editing && (
        <DayEditor
          email={email}
          mobileUserId={mobileUserId}
          day={d}
          colSpan={DAY_COLUMNS}
          canEdit={canEdit}
          onClose={onClose}
        />
      )}
    </>
  );
}
