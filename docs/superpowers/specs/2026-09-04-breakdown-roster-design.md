# Breakdown Roster module — design (2026-09-04)

Replaces the "Breakdown Rooster 2026.xlsb" workbook: who is Main / Standby 2 /
Standby 3 each day, the duty-allowance rate card, and the monthly payout. The
roster becomes the source of truth for "No. 1 SRT" — CCE no longer nominates
a week lead by hand.

## 1. Scope

In: roster calendar (view + edit + month generator), rate card with effective
dates, payout report + Excel export, No. 1/2/3 derived from the roster
everywhere it is used today (Command Center crown, mobile lead access, lead
actions), one-off import of the workbook history (Jan 2024 → Sep 2026).

Out (v1): the per-job tier incentives on the "Incentive Tier" sheet (they
already live in Incentive Rules / timesheet), automatic dispatch ordering by
roster position, payroll export beyond xlsx.

## 2. Domain rules (from the workbook)

- One roster row per calendar date: `main`, `standby2`, `standby3` (nullable —
  Standby 3 is off Sat/Sun), free-text `remarks`.
- Duty week is Wednesday → Tuesday. Rotation each Wednesday: Main ← Standby 2,
  Standby 2 ← Standby 3, Standby 3 ← Main.
- Day type for pay: WEEKDAY (Mon–Fri), SAT, SUNPH (Sunday or any date in
  `fc_public_holidays`). No more typing `Thursday(PH)`.
- Allowance = Σ over dates of rate(role, dayType, effectiveOn=date). Shared
  duty ("Farhan/Ken") is not supported going forward — one person per slot;
  history import keeps the first name and puts the pair in remarks.
- Adjustments (payout error recovery etc.) are explicit rows per person per
  month with a reason, not hidden cells.
- Payroll month = calendar month. (The workbook's sheets are calendar months
  too — an earlier read of the file was off by one day from a timezone
  artefact; no alternative window is needed.)

## 3. Data

All new tables are raw `fc_*` via an idempotent script (`scripts/add-breakdown-roster-tables.ts`).

```
fc_breakdown_roster_days
  roster_date      DATE PRIMARY KEY
  main_user_id     NVARCHAR(100) NULL   -- mobile_users.id
  standby2_user_id NVARCHAR(100) NULL
  standby3_user_id NVARCHAR(100) NULL
  remarks          NVARCHAR(500) NULL
  source           VARCHAR(10) NOT NULL DEFAULT 'PLAN'  -- PLAN | IMPORT
  updated_by_user_id INT NULL, updated_at DATETIME2 DEFAULT GETDATE()

fc_breakdown_roster_rates
  id INT IDENTITY PK
  slot            TINYINT NOT NULL      -- 1 main, 2 standby2, 3 standby3
  day_type        VARCHAR(8) NOT NULL   -- WEEKDAY | SAT | SUNPH
  amount          DECIMAL(12,2) NOT NULL
  effective_from  DATE NOT NULL
  effective_to    DATE NULL
  user_id         NVARCHAR(100) NULL    -- optional per-person override (Jan 26 "1st – Ken $35")
  note NVARCHAR(200) NULL, updated_by_user_id INT NULL, updated_at DATETIME2

fc_breakdown_roster_adjustments
  id INT IDENTITY PK
  period_month    CHAR(7) NOT NULL      -- 'YYYY-MM'
  user_id         NVARCHAR(100) NOT NULL
  amount          DECIMAL(12,2) NOT NULL  -- signed
  reason          NVARCHAR(300) NOT NULL
  created_by_user_id INT, created_at DATETIME2
```

Seed rates (verified against the workbook's own formulas): Feb 2025 1st
40/60/100; Mar 2025 onwards 1st 30/40/100; 2nd 20/30/50 throughout;
**Standby 3 $0 for everyone** — the sheets only ever computed a 3rd-slot row
for trainees, seeded as per-person overrides: Ken $20/weekday Feb 2025 →
Jan 2026 (plus Ken's Jan 2026 1st $35 / 2nd $25), Ali $20/weekday from
May 2026. All editable in the Rates tab.

Crew = active `mobile_users` holding the `srt` role (same predicate as
`SQL_HAS_SRT_ROLE`). Names in the workbook map to accounts via a one-time
mapping in the import script (Yong → Yong Chee Kong, Farhan, Ken, Peter, Ali,
Syahrul, Dinie — unmatched legacy names are stored in remarks only).

## 4. Server

`src/server/breakdownRoster/`
- `rosterDays.ts` — get range, upsert day, generate month (from a start
  Wednesday + ordered crew triple, applying the rotation; never overwrites
  rows with `source='PLAN'` edits unless `overwrite=true`).
- `rates.ts` — rate lookup `rateFor(slot, dayType, date, userId)` (per-person
  override beats general; latest effective_from wins).
- `payout.ts` — pure `computePayout(days, rates, holidays, adjustments, window)`
  → per person: counts by slot×dayType, amounts, adjustments, total. Unit-tested
  against Jan 26 / Sep 25 workbook totals.
- `lead.ts` — `rosterSlotsFor(dateSg)` → { main, standby2, standby3 } with
  names. `resolveLeadAccess` in `srtWeekLead.ts` reads this first; falls back
  to the manual `fc_srt_week_leads` nomination only when the date has no
  roster row (keeps today's behaviour for un-rostered gaps).

APIs (web, module `breakdown-roster`):
- `GET /api/breakdown-roster?from&to` days + crew + holidays
- `PUT /api/breakdown-roster/days` (array of day upserts; action `edit`)
- `POST /api/breakdown-roster/generate` { month, startWednesday, order[3] } (action `generate`)
- `GET/PUT /api/breakdown-roster/rates` (action `manage-rates`, super_admin default)
- `GET/POST/DELETE /api/breakdown-roster/adjustments` (action `adjust`)
- `GET /api/breakdown-roster/payout?month` and
  `/api/export/breakdown-roster-payout` (action `export`)
- `GET /api/breakdown-roster/today` → slots for today (used by the CC button)

Mobile: `GET /api/mobile/srt-lead` gains `slots: { main, standby2, standby3 }`
and `mySlot: 1|2|3|null`; `isMe/canDispatch` now roster-derived.

## 5. UI

Nav: OPERATIONS → **Breakdown Roster** (`/breakdown-roster`), roles
super_admin, branch_manager, cce, customer_service, recovery_team (view).

Page tabs:
1. **Roster** — month grid, one row per date (Day · Date · Main · Standby 2 ·
   Standby 3 · Remarks), Wednesday rows carry a week divider, Sat/Sun and PH
   tinted, today highlighted. Cells are Select dropdowns of the SRT crew
   (inline staged edits + SaveBar, same pattern as availability registers).
   Header: month picker, "Generate month" (start Wednesday + drag-order the
   three crew), "Copy from previous month" rotation continuation.
2. **Rates** — rate card table with effective ranges and per-person overrides.
3. **Payout** — month picker, per-person table (Weekday/Sat/
   Sun-PH counts per slot, amounts, adjustments, total), duty-count block,
   "+ Adjustment" dialog, Export xlsx (registers in the reports registry).

Command Center Breakdown Jobs header: `SrtLeadButton` → **Roster** button
showing "No. 1 SRT: <name>" as today; click opens a popover with today's
No. 1 / No. 2 / No. 3, the rest of the duty week, and "Open roster" link.
Nomination POST is removed from this button (override lives in the module).

Mobile Recovery tab: header shows today's No. 1 / 2 / 3 chips; LeadActions
and Assign gating unchanged, now driven by the roster.

## 6. Import (one-off)

`scripts/import-breakdown-roster-xlsb.ts <file> [--apply]`: reads every
month sheet, maps names, writes `fc_breakdown_roster_days` with
`source='IMPORT'`, parses `Xday(PH)` tags and warns where they disagree with
`fc_public_holidays`, records the workbook's per-month totals in a report so
the payout engine can be diffed against them. Dry-run prints the diff.

## 7. Testing

Unit: rotation generator, dayType classifier (PH set), rateFor precedence,
computePayout (fixtures = Jan 26 and Sep 25 sheets, expected totals from the
workbook: Jan 26 Peter 230 / Yong 760 / Farhan 560 / Ken 750). Route tests
for permission gating. Playwright smoke: roster grid renders and a cell edit
saves.

## 8. Decisions (2026-09-04, with the user)

1. Payroll window: **calendar month** (matches the workbook once the date
   offset was corrected; no toggle).
2. Standby 3 pays **$0 from Jan 2026**, seeded that way. Every rate is
   editable in the Rates tab with an effective-from date, so the business can
   change it without code.
3. Breakdown cases stay a **shared pool pushed to all three** rostered SRTs
   (today's behaviour); only the roster **Main** (No. 1) can assign / hold /
   cancel — the existing lead gating, now driven by the roster.
