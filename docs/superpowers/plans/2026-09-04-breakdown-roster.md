# Breakdown Roster Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the "Breakdown Rooster" workbook with a FleetOps module: daily Main / Standby 2 / Standby 3 roster, effective-dated rate card, monthly payout report, and roster-derived "No. 1 SRT" everywhere the app uses it.

**Architecture:** Pure domain core already exists and is tested (`src/lib/breakdownRoster/{types,rotation,payout}.ts`). Server layer wraps it with raw-SQL data access over three new `fc_breakdown_roster_*` tables (script `scripts/add-breakdown-roster-tables.ts`, written). Web APIs under `/api/breakdown-roster/*` gated by the new `breakdown-roster` module in the access catalog. UI = one dashboard page with Roster / Rates / Payout tabs; Command Center crown button and mobile lead access read the roster.

**Tech Stack:** Next.js 16 App Router, React 19, TanStack Query, mssql raw SQL via `getPool()`/`getReadPool()`, zod at boundaries, vitest, existing UI kit (`Button`, `Select`, `Dialog`, `SaveBar`, `EmptyState`, `StatusBadge`).

Spec: `docs/superpowers/specs/2026-09-04-breakdown-roster-design.md`. Read it first.

---

## Already done (do not redo)

- `src/lib/breakdownRoster/types.ts` — all DTOs. Use these names verbatim: `RosterDay`, `RosterDayInput`, `RosterRate`, `RosterRateInput`, `RosterAdjustment`, `RosterCrewMember`, `PayoutReport`, `PayoutRow`, `RosterSlotsToday`, `RosterSlot`, `DayType`, `SLOT_LABEL`, `SLOT_SHORT`, `DAY_TYPE_LABEL`.
- `src/lib/breakdownRoster/rotation.ts` — `dayTypeFor`, `dutyWeekStart`, `dateRange`, `monthRange`, `generateRotation`, `mergeGenerated`.
- `src/lib/breakdownRoster/payout.ts` — `rateFor`, `computePayout` (pure; tested against the Jan 26 workbook totals).
- `scripts/add-breakdown-roster-tables.ts` — DDL + rate seed. Run by the lead only (needs DB sign-off).

## File structure (new)

```
src/server/breakdownRoster/
  crew.ts          loadCrew(): RosterCrewMember[] — active mobile_users with srt role (reuse SQL_HAS_SRT_ROLE + the join in api/mobile/srt-roster)
  days.ts          listDays(from,to) / upsertDays(inputs, byUserId) / generateMonth(...)
  rates.ts         listRates() / replaceRates(inputs, byUserId)   (whole-list PUT, seq = id order)
  adjustments.ts   listAdjustments(month) / addAdjustment / deleteAdjustment
  holidays.ts      loadHolidaySet(from,to): Set<string> from fc_public_holidays
  payout.ts        buildPayout(month): PayoutReport — composes days/rates/holidays/adjustments/crew → computePayout
  slots.ts         slotsForDate(dateSg): RosterSlotsToday — used by lead derivation, CC button, mobile
src/app/api/breakdown-roster/
  route.ts                 GET ?from&to → { days, crew, holidays }
  days/route.ts            PUT { days: RosterDayInput[] }
  generate/route.ts        POST { month, startWednesday, order:[id,id,id], overwrite?:boolean }
  rates/route.ts           GET / PUT { rates: RosterRateInput[] }
  adjustments/route.ts     GET ?month / POST / DELETE ?id
  payout/route.ts          GET ?month → PayoutReport
  today/route.ts           GET → RosterSlotsToday
src/app/(dashboard)/breakdown-roster/
  page.tsx                 tabs shell (client), reads ?tab=roster|rates|payout
  loading.tsx              PageSkeleton
  _components/RosterGrid.tsx, RosterToolbar.tsx, GenerateMonthDialog.tsx,
               RatesTab.tsx, PayoutTab.tsx, AdjustmentDialog.tsx
  _lib/useRosterMonth.ts, useRosterStaging.ts, rosterGrid.helpers.ts (+ tests)
src/components/command-center/RosterTodayButton.tsx   replaces SrtLeadButton on the Breakdown Jobs header
scripts/import-breakdown-roster-xlsb.ts               one-off history import
```

Access catalog: add module `breakdown-roster` (label "Breakdown Roster", group 'operations', navHref '/breakdown-roster') with actions `edit`, `generate`, `manage-rates` (sensitive), `adjust` (sensitive), `export`. Nav entry in `src/components/layout/nav-config.ts` under the Operations group, roles `['super_admin','branch_manager','cce','customer_service','recovery_team']`. Legacy role fallbacks for write actions: `['super_admin','branch_manager','cce']`; `manage-rates` super_admin only.

Conventions: money DECIMAL(12,2) as numbers on the wire; dates yyyy-mm-dd strings in SGT; every mutation logs via `logActionAudit` from `@/server/audit` (see `src/app/api/detailing/[id]/attachments/route.ts` for the call shape); zod on every body; parameterised SQL only.

---

### Task 1: Server data access (`src/server/breakdownRoster/*`)

Files: create the seven modules above + `src/server/breakdownRoster/payout.test.ts` (mock `@/lib/db` like `src/app/api/detailing/route.test.ts` does).

- [ ] `crew.ts`: SELECT mu.id AS userId, COALESCE(NULLIF(LTRIM(RTRIM(u.full_name)),''), NULLIF(LTRIM(RTRIM(mu.full_name)),''), mu.email) AS name, mu.email, mu.active FROM mobile_users mu LEFT JOIN users u ON LOWER(u.email)=LOWER(mu.email) WHERE mu.active=1 AND (srt role predicate on u OR mu.role='srt') ORDER BY name. Copy the role predicate from `src/app/api/mobile/srt-roster/route.ts` rather than inventing one.
- [ ] `days.ts`: `listDays(from, to)` → `RosterDay[]` (dates as yyyy-mm-dd via `CONVERT(varchar(10), roster_date, 23)`); `upsertDays(inputs, byUserId)` → MERGE per row (`source='PLAN'`, `updated_by_user_id`); `generateMonth({month, startWednesday, order, overwrite, byUserId})` → uses `monthRange`, `generateRotation`, `mergeGenerated(listDays(...), generated, overwrite)` then `upsertDays`; returns `{ written: number }`.
- [ ] `rates.ts`: `listRates()` ordered slot, day_type, effective_from; `replaceRates(inputs, byUserId)` → DELETE all + INSERT (whole-list edit, same pattern as incentive-types PUT). Validate no overlapping general rates for the same slot/dayType (throw with a clear message).
- [ ] `adjustments.ts`: list/add/delete. `period_month` must match `^\d{4}-\d{2}$`.
- [ ] `holidays.ts`: `SELECT CONVERT(varchar(10), holiday_date, 23) AS d FROM fc_public_holidays WHERE holiday_date BETWEEN @from AND @to` → Set.
- [ ] `payout.ts`: `buildPayout(month)` → `computePayout({ month, ...monthRange(month), days, rates, holidays, adjustments, crew })`.
- [ ] `slots.ts`: `slotsForDate(dateSg = todaySg())` → `{ date, dutyWeekStart: dutyWeekStart(date), main, standby2, standby3 }` resolving ids through `loadCrew()`.
- [ ] Tests: `payout.test.ts` mocks the pool and asserts `buildPayout` wires monthRange + holiday set (one holiday → SUNPH) — keep it small; the engine itself is already tested.
- [ ] Run `npx tsc --noEmit`, `npx eslint src/server/breakdownRoster`, `npx vitest run src/server/breakdownRoster`.

### Task 2: Web APIs + access catalog + nav

Files: the seven routes listed, `src/lib/accessCatalog/core.ts` (new module entry), `src/components/layout/nav-config.ts` (Operations entry, icon: any 24×24 path string like the neighbours, label "Breakdown Roster").

- [ ] GET `/api/breakdown-roster?from&to`: `requireModuleView(request,'breakdown-roster',{legacyRoles:[...VIEW_ROLES]})`; zod `from/to` as `^\d{4}-\d{2}-\d{2}$`, max 62 days span; returns `{ success, data: { days, crew, holidays: string[] } }`.
- [ ] PUT `/api/breakdown-roster/days`: action `edit`; zod array ≤ 62 of `RosterDayInput` (userIds optional strings ≤100, remarks ≤500); every non-null userId must be in `loadCrew()` else 400; `upsertDays`; audit summary `Roster edited: N day(s)`.
- [ ] POST `/api/breakdown-roster/generate`: action `generate`; zod `{ month: ^\d{4}-\d{2}$, startWednesday, order: [id,id,id] distinct, overwrite?: boolean }`; 400 if startWednesday not a Wednesday (catch the core's error); audit.
- [ ] GET/PUT `/api/breakdown-roster/rates`: GET view; PUT action `manage-rates` (legacy super_admin only); zod `RosterRateInput[]` (amount `z.number().nonnegative().multipleOf(0.01)`, slot 1|2|3, dayType enum, dates, effectiveTo ≥ effectiveFrom when present); audit.
- [ ] `/api/breakdown-roster/adjustments`: GET ?month; POST action `adjust` `{ periodMonth, userId, amount (signed, multipleOf 0.01), reason 3–300 }`; DELETE ?id action `adjust`; audit each.
- [ ] GET `/api/breakdown-roster/payout?month`: view; returns `PayoutReport`.
- [ ] GET `/api/breakdown-roster/today`: view (also allow any authenticated web user with view on `detailing` — the CC button lives there); returns `RosterSlotsToday`.
- [ ] Route tests for one route (`days/route.test.ts`): 401 without user, 403 without permission, 400 on bad body, 200 happy path with mocked server modules.
- [ ] tsc, eslint, vitest.

### Task 3: Module page UI

Files: `src/app/(dashboard)/breakdown-roster/**` per the structure above. Mirror `src/app/(dashboard)/replacements/page.tsx` (tabs via `?tab=`, PageHeader eyebrow "Operations", title "Breakdown Roster") and `src/components/vehicle-availability/AvailabilityRegister.tsx` (staged edits + `SaveBar`, `useStagedEdits`).

- [ ] Roster tab: month picker (`<input type="month">` styled like the kit) defaulting to current SGT month; grid rows = every date of the month from `dateRange(monthRange(month))`, one row per date even when no DB row (renders blanks). Columns Day · Date · Main · Standby 2 · Standby 3 · Remarks. Row tints: Wednesday rows get a top border + "Duty week" eyebrow; Sat/Sun and holiday rows tinted `bg-[var(--color-cream)]`; holiday shows a `PH` StatusBadge; today gets a left accent `border-l-2 border-[var(--color-primary)]`. Cells = `Select` of crew (`— none —` option) and a text input for remarks; edits staged, `SaveBar` calls PUT days with only changed dates. Read-only for users without `edit`.
- [ ] Toolbar: "Generate month" → `GenerateMonthDialog`: pick start Wednesday (only Wednesdays selectable; default = first Wednesday of month), three `Select`s for Main / Standby 2 / Standby 3 order (distinct), "Overwrite existing edits" checkbox default off; POST generate then invalidate. "Copy rotation from previous month" = same dialog prefilled with the previous month's last Wednesday order.
- [ ] Rates tab: table of rates grouped by slot with columns Day type · Amount · Effective from · Effective to · Person (blank = everyone) · Note; Edit → rows editable + add row + remove; Save → PUT (whole list). Gate on `manage-rates`.
- [ ] Payout tab: month picker; table one row per person: Weekday/Sat/Sun-PH days per slot (compact `d × $` cells), Duty $, Adjustments $, Total $; footer totals; `missingDates` banner ("3 dates have no roster row: …") in warning tone; "+ Adjustment" (dialog: person, amount signed, reason) and per-row adjustment list with delete; "Export" button → `/api/export/breakdown-roster-payout?month=` (Task 5).
- [ ] Keep every component ≤ 15 cyclomatic / cognitive (react-doctor). Put formatting/grouping helpers in `_lib/rosterGrid.helpers.ts` with tests (e.g. `rowTone(date, holidays)`, `changedDays(staged, original)`).
- [ ] `loading.tsx` uses `PageSkeleton` + 4 `SkeletonBlock`s.
- [ ] tsc, eslint, vitest, `npx -y react-doctor@latest . --diff` clean for your files.

### Task 4: Roster-derived No. 1 SRT (server + Command Center + mobile)

Files: `src/server/recoveries/srtWeekLead.ts` (modify), `src/app/api/mobile/srt-lead/route.ts` (extend response), `src/components/command-center/RosterTodayButton.tsx` (new), `src/app/(dashboard)/command-center/page.tsx:422` (swap `headerAction`), `src/app/m/(app)/recoveries/page.tsx` (header chips), `src/lib/mobile/types.ts` if the lead DTO lives there.

- [ ] `srtWeekLead.ts`: add `resolveLeadFromRoster(dateSg)` → if `slotsForDate(dateSg).main` exists return a `SrtWeekLead` shaped object `{ weekStart: dutyWeekStart(date), mobileUserId, webUserId: null, name, email, assignedBy: 'roster' }`. `getWeekLead()` and `resolveLeadAccess()` try the roster first and fall back to the manual table only when the date has no roster Main. Keep `setWeekLead` (fallback path) untouched. Update `srtWeekLead` tests if present.
- [ ] `/api/mobile/srt-lead` GET: response gains `slots: { main, standby2, standby3 }` (each `{ userId, name } | null`), `mySlot: 1|2|3|null`, `source: 'roster' | 'manual' | null`.
- [ ] `RosterTodayButton`: pill in the same visual spot/style as `SrtLeadButton` (crown icon) reading `/api/breakdown-roster/today`: text "No. 1 SRT: <name>" (or "No roster today" in warning tone). Click → popover (`Dialog` variant modal size sm) listing No. 1 / No. 2 / No. 3 with names, the duty week range (dutyWeekStart → +6 days), and a link "Open Breakdown Roster" to `/breakdown-roster?tab=roster`. No nomination POST. Remove `SrtLeadButton` usage; delete the file if nothing else imports it (grep first).
- [ ] Mobile Recovery tab header: three small chips "No. 1 Yong · No. 2 Ken · No. 3 Farhan" from the extended srt-lead payload, highlighting the caller's own slot. Existing `isMe`/lead-only gating unchanged (now roster-driven server-side).
- [ ] tsc, eslint, vitest (`src/server/recoveries`, `src/app/m`), react-doctor diff.

### Task 5: Export + one-off import

Files: `src/app/api/export/[type]/route.ts` (add case `breakdown-roster-payout`, reads `?month`, builds one sheet "Payout <month>" with columns Person · Mon–Fri 1st/2nd/3rd · Sat 1st/2nd/3rd · Sun/PH 1st/2nd/3rd · Duty $ · Adjustments $ · Total $, plus a second sheet "Roster <month>" with Day · Date · Main · Standby 2 · Standby 3 · Remarks); action `export` on `breakdown-roster`. `scripts/import-breakdown-roster-xlsb.ts` (new).

- [ ] Import script: `npx tsx scripts/import-breakdown-roster-xlsb.ts <file.xlsb> [--apply] [--map=Yong=<mobileUserId>,Farhan=<id>,Ken=<id>,Peter=<id>,Ali=<id>]`. Read every month sheet (skip names containing "Formula" / "Incentive"), rows 3..33: date from column B **using local date parts** (`d.getFullYear()/getMonth()/getDate()` — `toISOString()` shifts SGT dates back a day), Main = C, Standby 2 = D, Standby 3 = E (E when header row says "Standby 3"; the 2024 sheets have only one standby → Standby 2), remarks = F (2024 sheets: E). Names split on `/`; first name fills the slot, the full raw text goes to remarks when it contained `/` or an unmapped name. `Xday(PH)` / `Xday (PH)` in column A → collect as holidays and print any date NOT in `fc_public_holidays`. Dry-run prints per-sheet counts, unmapped names, PH mismatches, and — for 2025-02 onwards — the workbook's per-person totals from N21:O24 next to `computePayout` on the imported month so the lead can eyeball differences. `--apply` upserts `fc_breakdown_roster_days` with `source='IMPORT'` only for dates that have no `PLAN` row.
- [ ] Export route case + a unit test for the sheet-row builder (pure function in `src/server/breakdownRoster/payoutExport.ts`).
- [ ] tsc, eslint, vitest.

---

## Verification (lead, after all tasks)

- `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, `npx -y react-doctor@latest .` = 100.
- Run `scripts/add-breakdown-roster-tables.ts` on dev (sign-off), then the import script dry-run against the workbook, then `--apply`.
- Smoke in browser: /breakdown-roster renders Sep 2026 from the import; Command Center header shows today's No. 1 from the roster; mobile Recovery tab shows the three chips.
