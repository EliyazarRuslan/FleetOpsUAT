# Earnings Ledger Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Itemised, explainable, per-line-deductible Employee Monthly Time Record linked to the Breakdown Roster (Recovery only), with Daily WD / Saturday driven by CCE assignments.

**Architecture:** Shared DTOs + pure rules in `src/lib/earningsLedger/` (done). Server: extend `src/server/timesheet/timesheet.ts` day aggregation with assignments, roster duty and deductions; rewrite `daySubmissions.ts` into a receipt builder; extend `autoIncentives.ts`. New table via `scripts/add-timesheet-line-deductions.ts` (done, not yet run). UI: Earnings Pulse header, receipt table with per-line deductions, AUTO popovers, roster chips. Export: Statement sheet.

**Tech Stack:** Next.js 16, React 19, TanStack Query, mssql raw SQL, zod, vitest, existing UI kit.

Spec: `docs/superpowers/specs/2026-09-04-earnings-ledger-design.md`. Foundation already written — use it, do not redefine: `src/lib/earningsLedger/types.ts` (`LedgerLine`, `LedgerDeduction`, `DayReceipt`, `AutoAmounts`, `EarningsPulse`, `LedgerTargetKind`), `src/lib/earningsLedger/rules.ts` (`qualifiesDailyWd`, `qualifiesSaturday`, `receiptTotals`, `lineDeductions`, `projectMonthEnd`) with tests.

Roster helpers available: `listDays(from,to)` (`src/server/breakdownRoster/days.ts`), `listRates()`, `listAdjustments(month)`, `loadHolidaySet(from,to)`, `rateFor(rates, slot, dayType, date, userId)` + `dayTypeFor(date, holidays)` (`src/lib/breakdownRoster/{payout,rotation}.ts`).

---

### Task A — Server: assignments, roster duty, deductions, receipt, auto amounts

Files: `src/server/timesheet/timesheet.ts`, `src/server/timesheet/autoIncentives.ts` (+test), `src/server/timesheet/daySubmissions.ts` (→ receipt builder; keep the file name, export `getDayReceipt`), new `src/server/timesheet/assignments.ts`, new `src/server/timesheet/deductions.ts`, new `src/server/timesheet/rosterDuty.ts`, new `src/server/timesheet/pulse.ts`, `src/app/api/incentives/timesheet/route.ts`, `src/app/api/incentives/timesheet/day/route.ts`, `src/app/api/incentives/timesheet/adjustment/route.ts`, `src/server/events.ts` (add `pushTimesheetUpdated`).

- [ ] `assignments.ts`: `loadAssignedJobsByDay(mobileUserId, email, from, to)` → `Map<date, { jobIds: Set<string>; recoveryJobIds: Set<string>; jobRefs: string[] }>`. Query 1: `fc_mobile_dispatches d LEFT JOIN fc_detailing_jobs j ON j.id = d.case_id AND d.case_type='DETAILING'` where `d.mobile_user_id=@uid AND d.status <> 'CANCELLED'`, day = `COALESCE(j.job_date, CAST(d.dispatched_at AS DATE))`, recovery when `d.case_type='BREAKDOWN'` or job is CRSR/BREAKDOWN-slot (reuse the same predicate timesheet.ts uses at :215-220). Query 2: `fc_detailing_jobs` rows in the window whose `workshop_scopes` JSON contains the email — do the filter in TS with `normalizeWorkshopScopes` (`src/app/(dashboard)/command-center/_lib/workshopScopes.ts`) over `WHERE job_date BETWEEN @from AND @to AND workshop_scopes LIKE @emailLike` (parameterised `%"ccrEmail":"<email>"%` is acceptable as a prefilter; the TS parse is the truth). Union by job id. Job refs = `detail_id` (fallback id).
- [ ] `rosterDuty.ts`: `loadRosterDutyByDay(mobileUserId, from, to)` → `Map<date, { slot, dayType, amount }>` using listDays/listRates/loadHolidaySet/rateFor/dayTypeFor; plus `rosterAdjustmentsTotal(mobileUserId, month)`.
- [ ] `deductions.ts`: `listDeductions(email, from, to)` → `LedgerDeduction[]` (join users for created_by_name fallback), `addDeduction({email, date, targetKind, targetRef, amount, remarks, byUserId, byName})`, `deleteDeduction(id, email)` (scoped to email so one employee's row cannot be deleted through another's sheet). Validate targetKind ∈ LedgerTargetKind; amount > 0.
- [ ] `timesheet.ts`: add to `TimesheetDay`: `assignedJobs`, `assignedRecoveryJobs`, `assignedJobRefs: string[]`, `rosterSlot: 1|2|3|null`, `rosterDayType`, `rosterDutyAmount`, `lineDeductions` (Σ fc_timesheet_deductions that day, all kinds). Load the three new maps in the existing `Promise.all` and fold in. `TimesheetTotals` gains `deductions`, `rosterDuty`. Mirror in `src/components/incentives/time-record/types.ts`.
- [ ] `autoIncentives.ts`: `computeAutoIncentives(days, otTrips, extras)` where `extras = { recoveryRosterAmount: number; deductions: { detailing: number; recovery: number } }` → returns `AutoAmounts` per category (import from lib/earningsLedger/types). Daily WD = `qualifiesDailyWd(d.weekday, assignedJobsForCategory)`; Saturday likewise. `breakdownRosterAmount` only on recovery. Update `autoIncentives.test.ts` (assigned-but-unsubmitted weekday now pays; submitted-but-unassigned does not; roster amount lands on recovery only; deductions per category).
- [ ] Deduction → category attribution: JOB → the report's category; DAILY_WD/SATURDAY → `targetRef` category; ROSTER_DUTY → RECOVERY; DAY → split? No: DAY counts against DETAILING unless the day has recovery jobs only — keep simple: DAY → DETAILING (document it).
- [ ] `daySubmissions.ts` → `getDayReceipt(mobileUserId, email, date)`: JOB lines from the two report streams (same SQL as today, `amount = majorClaimAmount + detailAmount`), DAILY_WD/SATURDAY lines per category when qualified (evidence = assigned job refs), ROSTER_DUTY line when rostered, attach deductions by (targetKind, targetRef), legacy day deduction from fc_timesheet_adjustments as `dayDeduction`, totals via `receiptTotals`. Unit test with mocked pool (fixture: 2 jobs, 1 deduction, rostered Main weekday).
- [ ] `pulse.ts`: `buildPulse(days, autoAmounts, month, rosterFuture, previousMonthNet)` → `EarningsPulse` using `projectMonthEnd`. Previous month net = call getTimesheet for month−1 and sum (cheap enough) or 0 when absent.
- [ ] Routes: `GET /api/incentives/timesheet` adds `pulse` and returns `mobileAmounts: { detailing: AutoAmounts; recovery: AutoAmounts }`; `GET .../day` returns `DayReceipt` (needs email — resolve from the employee lookup already used); `PUT .../adjustment` union gains `deduction` and `deduction-delete` members, audited (`logActionAudit` with fieldName 'deduction', newValue amount+remarks). Emit `pushTimesheetUpdated({ email, month })` after every mutation in this route; add the helper to `src/server/events.ts` following `pushJobUpdated`.
- [ ] Verify: tsc, eslint, `npx vitest run src/server/timesheet src/app/api/incentives`.

### Task B — Web UI: pulse, receipt, deductions, popovers, chips

Files: `src/components/incentives/TimesheetTab.tsx`, `time-record/{types.ts,DayEditor.tsx,DaySubmissionsTable.tsx (→ DayReceiptTable.tsx),DayRowCells.tsx,IncentiveTable.tsx}`, new `time-record/EarningsPulse.tsx`, `time-record/DeductDialog.tsx`, `time-record/WhyAmountPopover.tsx`, `time-record/RosterSlotChip.tsx`, helpers in `time-record/ledger.helpers.ts` (+tests).

- [ ] `types.ts`: import `AutoAmounts`, `DayReceipt`, `EarningsPulse` from `@/lib/earningsLedger/types`; `Timesheet.mobileAmounts` typed as `{ detailing: AutoAmounts; recovery: AutoAmounts }`, add `pulse`.
- [ ] `EarningsPulse.tsx`: card (`.card`, gold accent band like the roster grid) — big month-to-date number, four chips, "Projected by <last day>: $X" with a subtle trend arrow vs previous month, 30-bar sparkline (inline SVG, bars = daily net, roster-duty days tinted gold, today marked). No new chart library.
- [ ] `IncentiveTable.tsx`: `autoCcr` gains `'breakdown'` → `breakdownRosterAmount` (test the substring before 'detailing'); AUTO cell renders `net` = auto − category deductions where the label is the deducted line kind (Daily WD / Saturday / Breakdown incentives / OT Trip / Detailing $2); shows "AUTO 10.00 −5.00" when a deduction applies; wrap the AUTO chip in `WhyAmountPopover` (Dialog size sm or a popover) listing rule sentence + evidence (days with slot/jobs) from the timesheet days already in memory.
- [ ] `DayRowCells.tsx`: `RosterSlotChip` (crown for No. 1) next to the day; deduction chip = `lineDeductions + incentiveDeduction`.
- [ ] `DayEditor.tsx` + `DayReceiptTable.tsx`: render `DayReceipt.lines` — JOB lines as today plus DAILY_WD / SATURDAY / ROSTER_DUTY lines with an evidence sub-line; each line has a "Deduct" button (gated by the existing edit permission) → `DeductDialog` (amount, reason) → PUT kind 'deduction'; deductions render under the line as struck `−$x · reason · by · date` with a × (PUT kind 'deduction-delete', ConfirmDialog); footer Gross / Deductions / Net. Keep the legacy day-level deduction fields but relabel "Whole-day deduction (legacy)".
- [ ] Every React function ≤ 15 cyclomatic / cognitive (split components; helpers in `.ts`). No disable comments. Keep autoFocus inside Dialog trees.
- [ ] Verify: tsc, eslint on the dir, `npx vitest run src/components/incentives`, `npx -y react-doctor@latest . --diff --verbose | grep incentives` empty.

### Task C — Export + live refresh + seed

Files: `src/server/timesheet/export.ts` (+test), `src/hooks/useSocketEvents.ts` / `src/components/SocketListener.tsx` (add `timesheet:updated` → invalidate `['timesheet']` and `['timesheet-day']`), `server.ts` socket relay if events need registering, `scripts/seed-incentive-type-breakdown.ts` (ensure RECOVERY catalogue row label "Breakdown incentives" exists — it already does on dev; script is for PROD), docs/MOBILE_API.md untouched.

- [ ] Export: after filling the template sheet, append a worksheet `Statement <MMM YYYY>` with columns Date · Line · Category · Job / Slot · Evidence · Gross $ · Deduction $ · Reason · Net $, one row per receipt line and one per deduction, totals row. Build rows through a pure `statementRows(days, receipts)` in `src/server/timesheet/statement.ts` with a unit test.
- [ ] Socket: find how `job:updated` reaches the client (`useSocketEvents.ts`, `SocketListener.tsx`, `server.ts`) and add `timesheet:updated` the same way; the incentives page invalidates its queries on receipt.
- [ ] Also emit `pushTimesheetUpdated` from the roster module writes (`src/app/api/breakdown-roster/days/route.ts`, `generate`, `rates`, `adjustments`) with `{ email: null, month }` so an open time record for that month refreshes.
- [ ] Verify: tsc, eslint, `npx vitest run src/server/timesheet`.

---

## Lead verification

tsc / lint / full vitest / react-doctor 100 / `npm run build`. Run `scripts/add-timesheet-line-deductions.ts --migrate` on dev (sign-off). Browser: time record for Yong Chee Kong Sep 2026 shows roster chips, Breakdown incentives AUTO, receipt lines, a deduction round-trip.
