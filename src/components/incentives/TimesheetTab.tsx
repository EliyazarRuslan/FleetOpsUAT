'use client';

import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { formatCurrency } from '@/lib/utils';
import { useModulePermissions } from '@/hooks/useModulePermissions';

/* ------------------------------------------------------------------ *
 * Types (mirror src/server/timesheet/timesheet.ts)
 * ------------------------------------------------------------------ */

interface TimesheetDay {
  date: string;
  weekday: number;
  publicHoliday: string | null;
  start: string;
  end: string;
  ot15: number;
  ot20: number;
  totalLessMeal: number;
  lessStandbyHours: number;
  standby: boolean;
  otCapped: boolean;
  tripsAmount: number;
  tripsOverridden: boolean;
  attachOutAmount: number;
  limoAmount: number;
  allowanceTotal: number;
  detailingJobs: number;
  breakdownJobs: number;
  detailCount: number;
  declaredOtHours: number;
  otReasons: string[];
  remarks: string | null;
  hasAdjustment: boolean;
}

interface TimesheetTotals {
  ot15: number;
  ot20: number;
  totalLessMeal: number;
  standbyDays: number;
  tripsAmount: number;
  attachOutAmount: number;
  limoAmount: number;
  allowanceTotal: number;
  detailingJobs: number;
  breakdownJobs: number;
  workedDays: number;
}

interface TimesheetEmployee {
  mobileUserId: string;
  name: string;
  email: string;
  employeeCode: string | null;
  department: string | null;
}

interface Timesheet {
  employee: TimesheetEmployee;
  month: string;
  days: TimesheetDay[];
  totals: TimesheetTotals;
}

interface EmployeeRow extends TimesheetEmployee {
  monthJobs: number;
}

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/* ------------------------------------------------------------------ */

const DOW = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function currentSgMonth(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit',
  }).format(new Date());
}

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

const hrs = (n: number) => (n === 0 ? '—' : n.toFixed(1));
const dollars = (n: number) => (n === 0 ? '—' : formatCurrency(n));

async function fetchJson<T>(url: string): Promise<ApiResponse<T>> {
  const res = await fetch(url);
  const body = (await res.json().catch(() => ({}))) as ApiResponse<T>;
  if (!res.ok || !body.success) throw new Error(body.error ?? 'Request failed');
  return body;
}

/* ------------------------------------------------------------------ *
 * Day editor (expandable row)
 * ------------------------------------------------------------------ */

interface DayEditorProps {
  email: string;
  day: TimesheetDay;
  onSaved: () => void;
  onClose: () => void;
}

function DayEditor({ email, day, onSaved, onClose }: DayEditorProps) {
  const [attachOut, setAttachOut] = useState(String(day.attachOutAmount || ''));
  const [limo, setLimo] = useState(String(day.limoAmount || ''));
  const [trips, setTrips] = useState(day.tripsOverridden ? String(day.tripsAmount) : '');
  const [lessStandby, setLessStandby] = useState(String(day.lessStandbyHours || ''));
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [remarks, setRemarks] = useState(day.remarks ?? '');

  const mutation = useMutation({
    mutationFn: async () => {
      const num = (s: string) => {
        const n = s.trim() === '' ? 0 : Number(s);
        if (!Number.isFinite(n) || n < 0) throw new Error('Amounts must be non-negative numbers');
        return n;
      };
      const body: Record<string, unknown> = {
        kind: 'adjustment',
        email,
        date: day.date,
        attachOutAmount: num(attachOut),
        limoAmount: num(limo),
        tripsAmountOverride: trips.trim() === '' ? null : num(trips),
        lessStandbyHours: num(lessStandby),
        remarks: remarks.trim() || null,
      };
      if (start) body.startOverride = start;
      if (end) body.endOverride = end;
      const res = await fetch('/api/incentives/timesheet/adjustment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await res.json().catch(() => ({}))) as ApiResponse<unknown>;
      if (!res.ok || !payload.success) throw new Error(payload.error ?? 'Save failed');
    },
    onSuccess: () => {
      toast.success('Day updated');
      onSaved();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  });

  const field = 'w-full rounded border border-[var(--color-warm-border)] bg-white px-2 py-1.5 text-sm';

  return (
    <tr>
      <td colSpan={12} className="border-b border-[var(--color-warm-border)] bg-[var(--color-cream)] px-4 py-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          <label className="block text-xs">
            <span className="mb-1 block font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">Attach out $</span>
            <input type="number" min="0" step="1" value={attachOut} onChange={(e) => setAttachOut(e.target.value)} className={field} placeholder="0" />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">Limo $</span>
            <input type="number" min="0" step="1" value={limo} onChange={(e) => setLimo(e.target.value)} className={field} placeholder="0" />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">Trips $ override</span>
            <input type="number" min="0" step="1" value={trips} onChange={(e) => setTrips(e.target.value)} className={field} placeholder="auto" />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">Less standby hrs</span>
            <input type="number" min="0" step="0.5" value={lessStandby} onChange={(e) => setLessStandby(e.target.value)} className={field} placeholder="0" />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">Start override</span>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} className={field} />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">End override</span>
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className={field} />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">Remarks</span>
            <input type="text" maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} className={field} />
          </label>
        </div>
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : 'Save Day'}
          </Button>
        </div>
      </td>
    </tr>
  );
}

/* ------------------------------------------------------------------ *
 * Profile editor
 * ------------------------------------------------------------------ */

function ProfileEditor({ employee, onSaved }: { employee: TimesheetEmployee; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(employee.employeeCode ?? '');
  const [dept, setDept] = useState(employee.department ?? '');

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/incentives/timesheet/adjustment', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'profile', email: employee.email,
          employeeCode: code.trim() || null, department: dept.trim() || null,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as ApiResponse<unknown>;
      if (!res.ok || !payload.success) throw new Error(payload.error ?? 'Save failed');
    },
    onSuccess: () => {
      toast.success('Profile saved');
      setOpen(false);
      onSaved();
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  });

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="interactive text-xs font-semibold text-[var(--color-primary)] hover:underline"
      >
        {employee.employeeCode ? 'Edit payroll identity' : 'Set employee code + department'}
      </button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input
        type="text" maxLength={50} value={code} onChange={(e) => setCode(e.target.value)}
        placeholder="Employee code (SG00161)"
        className="rounded border border-[var(--color-warm-border)] bg-white px-2 py-1 text-xs"
      />
      <input
        type="text" maxLength={100} value={dept} onChange={(e) => setDept(e.target.value)}
        placeholder="Department"
        className="rounded border border-[var(--color-warm-border)] bg-white px-2 py-1 text-xs"
      />
      <Button size="sm" onClick={() => mutation.mutate()} disabled={mutation.isPending}>Save</Button>
      <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
    </span>
  );
}

/* ------------------------------------------------------------------ *
 * Tab
 * ------------------------------------------------------------------ */

export default function TimesheetTab() {
  const { canDo } = useModulePermissions('incentives');
  const canEdit = canDo('timesheet-edit');
  const canExport = canDo('export');
  const queryClient = useQueryClient();

  const [month, setMonth] = useState(currentSgMonth());
  const [mobileUserId, setMobileUserId] = useState('');
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const employeesQuery = useQuery<ApiResponse<EmployeeRow[]>>({
    queryKey: ['timesheet-employees', month],
    queryFn: () => fetchJson(`/api/incentives/timesheet/employees?month=${month}`),
  });
  const employees = useMemo(() => employeesQuery.data?.data ?? [], [employeesQuery.data]);

  // Default to the first employee with activity this month.
  const effectiveUserId =
    mobileUserId || employees.find((e) => e.monthJobs > 0)?.mobileUserId || employees[0]?.mobileUserId || '';

  const timesheetQuery = useQuery<ApiResponse<Timesheet>>({
    queryKey: ['timesheet', effectiveUserId, month],
    queryFn: () => fetchJson(`/api/incentives/timesheet?mobileUserId=${encodeURIComponent(effectiveUserId)}&month=${month}`),
    enabled: !!effectiveUserId,
  });
  const ts = timesheetQuery.data?.data;

  const refresh = () => {
    setEditingDate(null);
    queryClient.invalidateQueries({ queryKey: ['timesheet', effectiveUserId, month] });
    queryClient.invalidateQueries({ queryKey: ['timesheet-employees', month] });
  };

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

  const summaryTiles: { label: string; value: string; hint?: string }[] = ts
    ? [
        { label: 'OT 1.5× hours', value: ts.totals.ot15.toFixed(1), hint: 'A0174' },
        { label: 'OT 2.0× hours', value: ts.totals.ot20.toFixed(1), hint: 'A0175' },
        { label: 'Standby days', value: String(ts.totals.standbyDays), hint: 'A0093' },
        { label: 'Trips + limo', value: formatCurrency(ts.totals.tripsAmount + ts.totals.limoAmount), hint: 'A0027' },
        { label: 'Attach out', value: formatCurrency(ts.totals.attachOutAmount), hint: 'A0003' },
        { label: 'Total allowance', value: formatCurrency(ts.totals.allowanceTotal) },
      ]
    : [];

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
        <div className="ml-auto flex items-center gap-3">
          {ts && <ProfileEditor key={ts.employee.mobileUserId} employee={ts.employee} onSaved={refresh} />}
          <Button
            onClick={downloadExport}
            disabled={!canExport || exporting || !ts}
            title={canExport ? 'Payroll template Excel' : 'Not permitted for your role'}
          >
            {exporting ? 'Preparing…' : 'Download Excel'}
          </Button>
        </div>
      </div>

      {/* Identity band */}
      {ts && (
        <div className="card overflow-hidden p-0">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 bg-[var(--color-charcoal)] px-5 py-3 text-white">
            <span className="text-lg font-bold tracking-wide uppercase">{ts.employee.name}</span>
            <span className="text-sm text-neutral-300">
              {ts.employee.employeeCode ?? 'No employee code'} · {ts.employee.department ?? 'No department'}
            </span>
            <span className="ml-auto text-sm font-semibold text-[var(--color-primary)]">{monthLabel(month)}</span>
          </div>
          <div className="grid grid-cols-2 gap-px bg-[var(--color-warm-border)] sm:grid-cols-3 lg:grid-cols-6">
            {summaryTiles.map((t) => (
              <div key={t.label} className="bg-white px-4 py-3">
                <div className="text-[11px] font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">
                  {t.label}{t.hint && <span className="ml-1 font-normal text-neutral-400">({t.hint})</span>}
                </div>
                <div className="mt-0.5 text-xl font-bold text-[var(--color-charcoal)] tabular-nums">{t.value}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Grid */}
      <div className="card overflow-x-auto p-0">
        {employeesQuery.isError && (
          <div className="p-6 text-sm text-[var(--color-danger)]">
            {employeesQuery.error instanceof Error ? employeesQuery.error.message : 'Failed to load employees'}
          </div>
        )}
        {timesheetQuery.isLoading && <div className="p-6 text-sm text-neutral-500">Loading timesheet…</div>}
        {timesheetQuery.isError && (
          <div className="p-6 text-sm text-[var(--color-danger)]">
            {timesheetQuery.error instanceof Error ? timesheetQuery.error.message : 'Failed to load timesheet'}
          </div>
        )}
        {ts && (
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="border-b border-[var(--color-warm-border)] bg-[var(--color-cream)] text-left text-[11px] font-semibold tracking-[var(--tracking-label)] text-neutral-500 uppercase">
                <th className="px-3 py-2">Date</th>
                <th className="px-2 py-2">Day</th>
                <th className="px-2 py-2 text-right">Start</th>
                <th className="px-2 py-2 text-right">End</th>
                <th className="px-2 py-2 text-right">OT 1.5</th>
                <th className="px-2 py-2 text-right">OT 2.0</th>
                <th className="px-2 py-2 text-right">Trips $</th>
                <th className="px-2 py-2 text-right">Attach $</th>
                <th className="px-2 py-2 text-right">Limo $</th>
                <th className="px-2 py-2 text-right">Allowance</th>
                <th className="px-2 py-2 text-center">Jobs</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {ts.days.map((d) => {
                const isSunday = d.weekday === 7;
                const isPh = !!d.publicHoliday;
                const worked = d.start !== '' && d.end !== '' && d.end !== '00:00';
                return (
                  <FragmentRow
                    key={d.date}
                    day={d}
                    isSunday={isSunday}
                    isPh={isPh}
                    worked={worked}
                    editing={editingDate === d.date}
                    canEdit={canEdit}
                    email={ts.employee.email}
                    onEdit={() => setEditingDate(editingDate === d.date ? null : d.date)}
                    onSaved={refresh}
                    onClose={() => setEditingDate(null)}
                  />
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[var(--color-charcoal)] bg-[var(--color-cream)] font-bold text-[var(--color-charcoal)]">
                <td className="px-3 py-2.5" colSpan={4}>Totals — {ts.totals.workedDays} worked days</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{ts.totals.ot15.toFixed(1)}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{ts.totals.ot20.toFixed(1)}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{formatCurrency(ts.totals.tripsAmount)}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{formatCurrency(ts.totals.attachOutAmount)}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{formatCurrency(ts.totals.limoAmount)}</td>
                <td className="px-2 py-2.5 text-right tabular-nums">{formatCurrency(ts.totals.allowanceTotal)}</td>
                <td className="px-2 py-2.5 text-center tabular-nums">{ts.totals.detailingJobs + ts.totals.breakdownJobs}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        )}
      </div>

      <p className="text-xs text-neutral-500">
        Start/End derive from the mobile detailing + recovery reports (standard shift extended by declared
        overtime). Trips $ = trip allowance claimed on the reports. Attach-out, limo and overrides are manual
        entries. The Excel download uses the payroll template — figures recalculate in Excel on open.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */

interface FragmentRowProps {
  day: TimesheetDay;
  isSunday: boolean;
  isPh: boolean;
  worked: boolean;
  editing: boolean;
  canEdit: boolean;
  email: string;
  onEdit: () => void;
  onSaved: () => void;
  onClose: () => void;
}

function FragmentRow({ day: d, isSunday, isPh, worked, editing, canEdit, email, onEdit, onSaved, onClose }: FragmentRowProps) {
  const rowTint = isPh
    ? 'bg-amber-50'
    : isSunday
      ? 'bg-neutral-50'
      : '';
  const dateNum = Number(d.date.slice(8));
  return (
    <>
      <tr className={`border-b border-[var(--color-warm-border)] ${rowTint} ${worked ? '' : 'text-neutral-400'}`}>
        <td className="px-3 py-1.5 font-medium tabular-nums whitespace-nowrap">
          {dateNum}
          {isPh && (
            <span className="ml-1.5 rounded bg-[var(--color-warning)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-warning)]" title={d.publicHoliday ?? undefined}>
              PH
            </span>
          )}
        </td>
        <td className={`px-2 py-1.5 ${isSunday ? 'font-semibold text-[var(--color-danger)]' : ''}`}>{DOW[d.weekday]}</td>
        <td className="px-2 py-1.5 text-right tabular-nums">{worked ? d.start : '—'}</td>
        <td className="px-2 py-1.5 text-right tabular-nums">
          {worked ? d.end : '—'}
          {d.otCapped && <span className="ml-1 text-[10px] text-[var(--color-warning)]" title="Overtime ended past midnight — capped at 23:59 for the template">†</span>}
          {d.standby && <span className="ml-1 rounded bg-[var(--color-charcoal)] px-1 py-0.5 text-[9px] font-bold text-[var(--color-primary)]" title="Standby (ended 23:30 or later)">SB</span>}
        </td>
        <td className="px-2 py-1.5 text-right tabular-nums">{hrs(d.ot15)}</td>
        <td className="px-2 py-1.5 text-right tabular-nums">{hrs(d.ot20)}</td>
        <td className="px-2 py-1.5 text-right tabular-nums">
          {dollars(d.tripsAmount)}
          {d.tripsOverridden && <span className="ml-0.5 text-[10px] text-[var(--color-warning)]" title="Manually overridden">*</span>}
        </td>
        <td className="px-2 py-1.5 text-right tabular-nums">{dollars(d.attachOutAmount)}</td>
        <td className="px-2 py-1.5 text-right tabular-nums">{dollars(d.limoAmount)}</td>
        <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{dollars(d.allowanceTotal)}</td>
        <td className="px-2 py-1.5 text-center text-xs tabular-nums" title={d.otReasons.join('; ') || undefined}>
          {d.detailingJobs + d.breakdownJobs > 0 ? (
            <span>
              {d.detailingJobs > 0 && <span className="text-[var(--color-charcoal)]">{d.detailingJobs}D</span>}
              {d.detailingJobs > 0 && d.breakdownJobs > 0 && ' · '}
              {d.breakdownJobs > 0 && <span className="text-[var(--color-danger)]">{d.breakdownJobs}B</span>}
            </span>
          ) : (
            '—'
          )}
        </td>
        <td className="px-2 py-1.5 text-right">
          {canEdit && (
            <button
              type="button"
              onClick={onEdit}
              className={`interactive rounded px-2 py-0.5 text-xs font-semibold ${
                d.hasAdjustment
                  ? 'text-[var(--color-primary)]'
                  : 'text-neutral-400 hover:text-neutral-600'
              }`}
            >
              {editing ? 'Close' : d.hasAdjustment ? 'Edited' : 'Edit'}
            </button>
          )}
        </td>
      </tr>
      {editing && <DayEditor email={email} day={d} onSaved={onSaved} onClose={onClose} />}
    </>
  );
}
