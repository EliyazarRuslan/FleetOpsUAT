'use client';

import { fmtMoney } from '@/lib/format/number';
import { useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import MonthPicker from '@/components/ui/MonthPicker';
import Combobox from '@/components/ui/form/Combobox';
import Spinner from '@/components/ui/spinner';
import { preferredScrollBehavior } from '@/lib/a11y';
import { fmtDate, fmtMonth } from '@/lib/format/date';
import { employeeOptions } from './employeeOptions';
import IncentiveTable from './time-record/IncentiveTable';
import EarningsPulse from './time-record/EarningsPulse';
import DayGrid from './time-record/DayGrid';
import { dayRowId } from './time-record/dayRow.helpers';
import { lastDayOfMonth } from './time-record/ledger.helpers';
import type { ApiResponse, EmployeeRow, Timesheet } from './time-record/types';

export interface TimesheetData {
  employeesQuery: UseQueryResult<ApiResponse<EmployeeRow[]>>;
  employees: EmployeeRow[];
  effectiveUserId: string;
  timesheetQuery: UseQueryResult<ApiResponse<Timesheet>>;
  ts: Timesheet | undefined;
}

const errorText = (error: unknown, fallback: string): string => (error instanceof Error ? error.message : fallback);

/** Error / loading / empty states for the two queries behind the record. */
function TimesheetStatus({ data, month }: { data: TimesheetData; month: string }) {
  const { employeesQuery, employees, timesheetQuery } = data;
  if (employeesQuery.isError) {
    return <EmptyState compact tone="error" title="Couldn't load the crew list" description={errorText(employeesQuery.error, 'Failed to load employees')} />;
  }
  if (employeesQuery.isSuccess && employees.length === 0) {
    return <EmptyState title={`No crew time records for ${fmtMonth(month)}`} description="Try another month." />;
  }
  if (timesheetQuery.isLoading) {
    return <div className="card flex justify-center p-10"><Spinner size="lg" /></div>;
  }
  if (timesheetQuery.isError) {
    return <EmptyState compact tone="error" title="Couldn't load the time record" description={errorText(timesheetQuery.error, 'Failed to load timesheet')} />;
  }
  return null;
}

function TimesheetControls({
  data,
  month,
  onMonthChange,
  onEmployeeChange,
}: {
  data: TimesheetData;
  month: string;
  onMonthChange: (month: string) => void;
  onEmployeeChange: (mobileUserId: string) => void;
}) {
  return (
    <div className="card flex flex-wrap items-end gap-4 p-4">
      <div className="w-full sm:w-80">
        <Combobox
          id="incentives-employee"
          label="Employee"
          noun="employees"
          placeholder="Search by name or code"
          value={data.effectiveUserId}
          onChange={(id) => {
            if (id) onEmployeeChange(id);
          }}
          options={employeeOptions(data.employees)}
          loading={data.employeesQuery.isLoading}
          loadError={data.employeesQuery.isError}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <span aria-hidden className="label-th">Month</span>
        <MonthPicker id="incentives-month" month={month} onChange={onMonthChange} />
      </div>
    </div>
  );
}

/** Record heading: whose sheet, which month, and the period it covers. */
function RecordTitle({ ts, month }: { ts: Timesheet; month: string }) {
  return (
    <div className="border-b border-[var(--color-warm-border)] pb-3">
      <h2 className="section-title">Employee monthly time record · {fmtMonth(month)}</h2>
      <p className="mt-0.5 text-sm text-neutral-500">
        {ts.employee.name}
        {ts.employee.employeeCode ? ` · ${ts.employee.employeeCode}` : ''} · GBCR · {fmtDate(`${month}-01`)} – {fmtDate(lastDayOfMonth(month))}
      </p>
    </div>
  );
}

/**
 * Incentives — Employee Monthly Time Record (mirrors the GBCR paper form):
 * incentive-type tables up top, identity header, one row per day fed by the
 * mobile detailing/recovery reports (Time In/Out = job start/end, OT window,
 * OT reason + job refs, No. of Detailing), remarks per day. Clicking a day
 * opens its editor — same concept as the detailing planner rows. Month and
 * person live in the URL (see incentivesLink.ts); the parent owns them.
 */
export default function TimesheetTab({
  data,
  month,
  canEdit,
  onMonthChange,
  onEmployeeChange,
}: {
  data: TimesheetData;
  month: string;
  canEdit: boolean;
  onMonthChange: (month: string) => void;
  onEmployeeChange: (mobileUserId: string) => void;
}) {
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const { ts } = data;

  /** From a "Why this amount" evidence day: expand that day and bring it into view. */
  const openDay = (date: string) => {
    setEditingDate(date);
    requestAnimationFrame(() => {
      document.getElementById(dayRowId(date))?.scrollIntoView({ block: 'center', behavior: preferredScrollBehavior() });
    });
  };

  return (
    <div className="space-y-4">
      <TimesheetControls data={data} month={month} onMonthChange={onMonthChange} onEmployeeChange={onEmployeeChange} />
      <TimesheetStatus data={data} month={month} />
      {ts?.pulse && <EarningsPulse pulse={ts.pulse} />}

      {ts && (
        <section className="card space-y-6 p-6" aria-label="Employee monthly time record">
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
              days={ts.days}
              canEdit={canEdit}
              onOpenDay={openDay}
            />
            <IncentiveTable
              key={`${ts.employee.email}-${month}-recovery`}
              email={ts.employee.email}
              month={month}
              category="RECOVERY"
              title="Recovery"
              rows={ts.incentiveRows.filter((r) => r.category === 'RECOVERY')}
              mobileAmounts={ts.mobileAmounts.recovery}
              days={ts.days}
              canEdit={canEdit}
              onOpenDay={openDay}
            />
          </div>

          <RecordTitle ts={ts} month={month} />
          <DayGrid ts={ts} editingDate={editingDate} canEdit={canEdit} onEditingChange={setEditingDate} />
        </section>
      )}

      <p className="text-xs text-neutral-500">
        Time in/out, OT window, OT reason, job numbers, No. of detailing and No. of recovery flow
        from the mobile detailing + recovery reports. Click a day for its receipt — every job
        report, the {fmtMoney(10)} Daily WD / {fmtMoney(20)} Saturday line (earned when the CCE assigned a job that day)
        and the Breakdown Roster duty line — and deduct from a specific line with a reason. The
        crown chip marks roster duty; Auto amounts in the tables are net of deductions and explain
        themselves on click.
      </p>
    </div>
  );
}

