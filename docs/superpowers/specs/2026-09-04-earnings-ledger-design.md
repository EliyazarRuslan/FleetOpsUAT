# Earnings Ledger — design (2026-09-04)

Upgrade of Incentives → Timesheet (Employee Monthly Time Record) so every
dollar on the sheet is itemised, explainable, deductible per line, and linked
to the Breakdown Roster. Decisions taken with the user on 2026-09-04.

## Rules

1. **$10 Daily WD / $20 Saturday** qualify when the CCE **assigned ≥ 1 job** to
   the CCR/SRT that day (non-cancelled dispatch, or a workshop pair carrying
   their `ccrEmail`). A submitted report is no longer required. Weekdays Mon–Fri
   for Daily WD, Saturday for the $20 line, per category (DETAILING/RECOVERY).
2. **Roster duty allowance is RECOVERY-only.** The Breakdown Roster rate card and
   payout feed the Recovery incentive table's "Breakdown incentives" row and the
   day receipt's ROSTER_DUTY line. Nothing from the roster touches Detailing.
3. **Deductions target a line** (job report, Daily WD, Saturday, roster duty).
   They reduce the day's net, the month totals, the AUTO amounts in the top
   tables ("AUTO 10.00 −5.00") and the Excel export. Legacy whole-day
   deductions remain readable as a DAY line until migrated.
4. Payroll month = calendar month (as everywhere in FleetOps).

## Data

- New `fc_timesheet_deductions` (scripts/add-timesheet-line-deductions.ts):
  email, work_date, target_kind (JOB | DAILY_WD | SATURDAY | ROSTER_DUTY | DAY),
  target_ref (report id / category), amount > 0, remarks, created_by.
- Assignments per day per person: `fc_mobile_dispatches` (status ≠ CANCELLED,
  case_type DETAILING/BREAKDOWN, day = fc_detailing_jobs.job_date for detailing
  ids else CAST(dispatched_at AS DATE)) ∪ `fc_detailing_jobs.workshop_scopes`
  pairs where `ccrEmail` = employee email (day = job_date). Distinct job ids.
- Roster duty per day: `listDays` + `dayTypeFor` + `rateFor` from the roster
  module for the employee's mobile user id; roster adjustments for the month.

## Server (src/server/timesheet + src/lib/earningsLedger)

- `TimesheetDay` gains `assignedJobs`, `assignedRecoveryJobs`, `assignedJobRefs`,
  `rosterSlot`, `rosterDayType`, `rosterDutyAmount`, `lineDeductions`.
- `autoIncentives.computeAutoIncentives` uses the assignment rule for Daily WD /
  Saturday, adds `breakdownRosterAmount` (RECOVERY) and `deductionsAmount` per
  category (`AutoAmounts` in lib/earningsLedger/types.ts).
- `daySubmissions.getDaySubmissions` becomes `getDayReceipt` → `DayReceipt`
  (lines + deductions + totals). Old `reports` shape kept as a derived view for
  one release if any caller needs it.
- `GET /api/incentives/timesheet/day` returns `DayReceipt`.
- `PUT /api/incentives/timesheet/adjustment` gains `kind: 'deduction'`
  (add: date, targetKind, targetRef, amount, remarks) and `kind: 'deduction-delete'`
  (id). Role `timesheet-edit`, audited.
- `GET /api/incentives/timesheet` payload gains `pulse: EarningsPulse` and the
  new day fields; `mobileAmounts` becomes `AutoAmounts` per category.
- `pushTimesheetUpdated({ email, month })` socket event on any adjustment,
  deduction, incentive-row save, or roster day/rate write for that month.

## UI (src/components/incentives)

- **Earnings Pulse** card above the two incentive tables: month-to-date net,
  chips Detailing · Recovery duty · OT trips · Deductions, projected month end,
  30-day sparkline (existing chart kit / inline SVG), delta vs previous month.
- **Incentive tables**: "Breakdown incentives" auto-fills from
  `breakdownRosterAmount`; every AUTO cell shows net of deductions and opens a
  "Why this amount" popover (rule sentence + evidence days/jobs + link to day).
- **Day rows**: roster slot chip (crown No. 1 / No. 2 / No. 3) and a red
  deduction chip summing the day's deductions.
- **Day receipt** (expanded row): itemised lines with evidence sub-lines,
  Deduct button per line → dialog (amount, reason), struck amounts with reason
  chips, gross / deductions / net footer. Legacy day deduction shown as its own
  line with a "migrate" hint.
- Export: new "Statement" sheet in the Excel time record listing every line
  and deduction for the month.

## Out of scope (phase 2)

Mobile "My Earnings" on the Jobs stats bar; PDF statement.
