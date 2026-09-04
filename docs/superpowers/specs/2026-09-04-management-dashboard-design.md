# Management Dashboard — Design

**Date:** 2026-09-04 · **Status:** approved by user · **Replaces:** `/dashboards` (Module J Wave 0/1)

## Goal

One management-grade dashboard under OPERATIONS that answers four questions from the real
FleetOps job data, live, with a wallboard (TV) mode:

1. What jobs (Detailing + Recovery) were created / completed / cancelled each day?
2. How productive is each CCE (jobs created per day and per month)?
3. How much incentive does each CCR/SRT earn per month (Finance)?
4. How does each CCR/SRT perform on completed jobs?

The old `/dashboards` page read the legacy `jobs` table (5 rows) and is retired.

## Decisions (with user)

| Question | Decision |
|---|---|
| Old Dashboards page | Replaced entirely. Page, 4 API routes, 4 catalog modules removed. `/dashboards` redirects to `/management-dashboard`. |
| Access | `super_admin`, `branch_manager`, `finance`. Each tab is its own catalog module so Access Control can grant one tab (e.g. Jobs to CCE) later. |
| Time grain | Default current month, one point per day; Week / Month toggle for longer ranges; custom From–To. |
| TV mode | Yes. Fullscreen kiosk, charcoal + gold, auto-cycles the 4 tabs every 20 s, live refresh. |
| Layout | One page, 4 tabs (approach A). |

## Nav + access

- Nav: `{ href: '/management-dashboard', label: 'Management Dashboard', group: 'operations' }` after Breakdown Roster; roles `super_admin`, `branch_manager`, `finance`. Remove the `/dashboards` nav item.
- Catalog (`src/lib/accessCatalog/operations.ts`), group `operations`, `navHref: '/management-dashboard'`, `fields: []`, action `export`:
  - `mgmt-dash-jobs` — "Management Dashboard · Daily Jobs"
  - `mgmt-dash-cce` — "Management Dashboard · CCE Productivity"
  - `mgmt-dash-incentives` — "Management Dashboard · Incentives"
  - `mgmt-dash-crew` — "Management Dashboard · Crew Performance"
- Remove `dashboards-management|traffic|workshop|admin` from `admin.ts`.
- Seed `scripts/seed-management-dashboard-permissions.ts` (idempotent MERGE like the roster seed): view + export → `branch_manager`, `finance`. `super_admin` implicit. Also deletes the 4 old `dashboards-*` module rows from `fc_field_permissions`.
- Tabs hide when `useModulePermissions(module).canView` is false; page shows EmptyState if none visible.
- `src/app/(dashboard)/dashboards/page.tsx` → `redirect('/management-dashboard')` (server component). Export types `management` → removed; new export types below.

## Filter bar (URL state, one provider)

`?tab=jobs|cce|incentives|crew&month=YYYY-MM&grain=day|week|month&cat=all|detailing|recovery&from=&to=`

- `month` default `monthSg()`. When `from`/`to` given they win over `month`.
- `grain` default `day`. Buckets: day = `CAST(created_at AS date)`; week = Monday-start ISO week (label "4–8 May" style = Mon–Fri of that week); month = `yyyy-MM`.
- `cat` filters every band except Incentives (which always shows both categories; the chip is disabled there).
- Live indicator: TanStack `refetchInterval: 60_000` on every tab query + invalidate on socket `job:created`, `job:updated`, `detailing:added`, `breakdown:new`, `breakdown:updated`, `timesheet:updated` (extend `useSocketEvents.ts` to invalidate `['management-dashboard']` prefix).

## Data identities (locked)

| Concept | Rule |
|---|---|
| Job | Row of `fc_detailing_jobs` with `time_slot <> 'RETURNS'` (or NULL). |
| Recovery job | `time_slot = 'BREAKDOWN'` OR `detail_id LIKE 'CRSR%'` (same as `isRecoveryJob` in `src/server/timesheet/assignments.ts`). Else Detailing. |
| Created | `created_at` (SGT wall time, per timezone convention). |
| Completed | `status = 'COMPLETED'`, dated by `updated_at` (table has no `completed_at`; documented caveat — a later status edit moves the date). |
| Cancelled / Failed / Open | `status IN ('CANCELLED')`, `('FAILED')`, everything else non-completed (`PENDING`, `IN_PROGRESS`, `WORKSHOP`, `READY_RETURN`, NULL). |
| Completion % | completed ÷ (created − cancelled) for the bucket, 0 when denominator 0. |
| CCE creator | `fc_detailing_job_actions` row `action='JOB_CREATED'` → `actor_email` → `users.full_name` (fallback `actor_name`). Jobs without such a row (before 2026-07-30) fall back to `job_pic`. Display name = `users.full_name` for the email, else the raw string. |
| CCE headcount per day | Distinct CCE creators with ≥1 job created that day. |
| Crew (CCR/SRT) | `mobile_users` with `active = 1`. Name from `full_name`, fallback email. |
| Assigned to crew | Non-cancelled `fc_mobile_dispatches` ∪ `workshop_scopes` pair with the crew's email — reuse `loadAssignments`/`foldAssignments` from `src/server/timesheet/assignments.ts` for the month. |
| Completed by crew | `fc_mobile_dispatches.status = 'COMPLETED'` (date `completed_at`) ∪ `detailing_reports` (`detail_date`) ∪ `breakdown_reports` (`activation_date`) for that `mobile_user_id`, distinct by job id. |
| Failed by crew | Assigned job whose job status is `FAILED`. |
| Incentive $ per crew-month | `loadLedgerMonth(mobileUserId, month)` → `autoNet(auto.detailing)`, `autoNet(auto.recovery)`, `timesheet.totals.rosterDuty + rosterAdjustments`, `timesheet.totals.deductions`. Never recomputed here — same figures as the Incentives page. |

All amounts SGD `DECIMAL(12,2)` semantics (plain numbers rounded to 2 dp in TS). All SQL parameterised; bucket expressions built from constants only.

## Server layout

```
src/lib/managementDashboard/
  types.ts        — payload contracts (below)
  buckets.ts      — bucketKeys(from,to,grain), weekLabel(), bucketOf(dateIso, grain)  [pure, tested]
  jobsFold.ts     — foldJobs(rows, grain) → DailyJobsPayload bands                    [pure, tested]
  cceFold.ts      — foldCce(rows, grain) → CcePayload                                   [pure, tested]
  crewFold.ts     — foldCrew(assigned, completed, failed) → CrewPayload                 [pure, tested]
  incentivesFold.ts — foldIncentives(ledgerMonths[]) → IncentivesPayload               [pure, tested]
src/server/managementDashboard/
  filters.ts      — zod schema + resolveWindow(): {from,to,grain,cat,month}
  cache.ts        — 60 s in-process Map cache keyed by resolved filters (pattern from old management route)
  jobs.ts         — loadJobRows(window,cat) SQL → foldJobs
  cce.ts          — loadCceRows(window,cat) SQL (jobs LEFT JOIN job_actions JOIN users) → foldCce
  crew.ts         — per active crew: assignments + completions + failed → foldCrew
  incentives.ts   — Promise.all(loadLedgerMonth) over active crew (concurrency 6) for month + previous 5 months (trend) → foldIncentives
src/app/api/management-dashboard/{jobs,cce,incentives,crew}/route.ts
  GET → requireModuleView(request, 'mgmt-dash-<tab>') → parse → cached load → { success, data }
```

Error handling: `AuthError` → its status; zod fail → 400 `{ success:false, error }`; anything else → `console.error('[management-dashboard/<tab>]', e)` + 500.

## Payload contracts (`src/lib/managementDashboard/types.ts`)

```ts
export type Grain = 'day' | 'week' | 'month';
export type Cat = 'all' | 'detailing' | 'recovery';
export interface Window { from: string; to: string; grain: Grain; cat: Cat; month: string }

export interface JobsBucket {
  key: string; label: string;                 // '2026-09-04' / '2026-W36' / '2026-09'; label '4 Sep' / '1–5 Sep' / 'Sep 26'
  created: number; createdDetailing: number; createdRecovery: number;
  completed: number; cancelled: number; failed: number; open: number;
  completionPct: number; failedPct: number; cancelledPct: number;
}
export interface JobRow {
  id: string; ref: string | null; date: string; slot: string | null; category: 'DETAILING' | 'RECOVERY';
  vehicle: string | null; company: string | null; cce: string | null; crew: string[]; status: string | null;
}
export interface DailyJobsPayload {
  window: Window;
  hero: { createdToday: number; completedToday: number; openBacklog: number; completionPctMtd: number; completionPctPrevMonth: number };
  buckets: JobsBucket[];
  slotHeat: { rows: string[]; cols: string[]; matrix: number[][] };   // rows Mon..Sun, cols 0930/1130/1330/Breakdown/Other
  jobsByBucket: Record<string, JobRow[]>;                              // for row expansion (day grain only; capped 200/bucket)
}

export interface CceRow { name: string; email: string | null; month: number; today: number; avgPerActiveDay: number; activeDays: number; dispatched: number; spark: number[] }
export interface CcePayload {
  window: Window;
  manpower: { key: string; label: string; activeCce: number; jobs: number; avgPerCce: number }[];
  leaderboard: CceRow[];
  matrix: { rows: string[]; cols: string[]; matrix: number[][] };      // CCE × bucket
}

export interface CrewIncentive { mobileUserId: string; name: string; detailing: number; recovery: number; rosterDuty: number; deductions: number; total: number }
export interface IncentivesPayload {
  month: string;
  tiles: { totalMtd: number; projectedMonthEnd: number; prevMonthTotal: number; rosterShare: number; deductions: number };
  crew: CrewIncentive[];                                               // sorted total desc
  split: { detailing: number; recovery: number; rosterDuty: number };
  trend: { month: string; total: number; detailing: number; recovery: number }[];   // 6 months incl. current
}

export interface CrewRow {
  mobileUserId: string; name: string; assigned: number; completed: number; failed: number; completionPct: number;
  detailing: number; recovery: number; workedDays: number; avgPerWorkedDay: number; otHours: number; rank: number;
}
export interface CrewPayload {
  window: Window;
  leaderboard: CrewRow[];
  completionTrend: { key: string; label: string; completionPct: number; completed: number; assigned: number }[];
}
```

`projectedMonthEnd` = `projectMonthEnd` from `src/lib/earningsLedger/rules.ts` applied to the sum (reuse; for a past month equals `totalMtd`). `otHours` from `timesheet.totals.ot15 + ot20`.

## Page layout (`src/app/(dashboard)/management-dashboard/`)

```
page.tsx                       Suspense + Inner: PageHeader "Operations / Management Dashboard", TabStrip, FilterBar, active tab, TV button
_lib/dashUrl.ts                TABS, resolveTab/resolveGrain/resolveCat/resolveMonth, buildDashUrl (mirrors breakdown-roster/_lib/rosterUrl.ts)
_lib/useDashQuery.ts           useQuery(['management-dashboard', tab, window], fetch, refetchInterval 60s)
_lib/format.ts                 money(), pct(), compact date labels
_components/DashTabStrip.tsx   4 tabs, hides tabs without canView
_components/DashFilterBar.tsx  MonthPicker (reuse breakdown-roster MonthPicker), grain toggle, cat chips, From–To, LiveDot
_components/HeroTiles.tsx      StatTile row (4 tiles, delta chip)
_components/PerformanceOverviewChart.tsx  recharts ComposedChart: stacked bars Detailing/Recovery with LabelList counts + lines completion/failed/cancelled % on right axis with % labels (TV photo look)
_components/ManpowerChart.tsx  recharts ComposedChart: bars active CCE + line avg jobs per CCE
_components/DailyJobsTab.tsx   hero + PerformanceOverviewChart + HeatGrid + DayTable (expandable rows → JobRowsList)
_components/DayTable.tsx / JobRowsList.tsx
_components/CceTab.tsx         ManpowerChart + CceLeaderboard (Leaderboard + sparkline) + HeatGrid matrix
_components/IncentivesTab.tsx  tiles + CrewIncentiveBars (stacked horizontal, recharts) + Donut split + AreaTrend 6-month + CrewIncentiveTable (link to /incentives?employee=)
_components/CrewTab.tsx        CrewLeaderboard (rank medals 🥇🥈🥉 as gold/silver/bronze chips, not emoji) + GroupedBar completed per crew + LineChart completion trend
_components/TvMode.tsx         fullscreen container, `data-kiosk` on wrapper, clock, cycle timer bar, keyboard Esc, pause on hover
_components/ExportMenu.tsx     per-tab xlsx via /api/export/mgmt-dash-<tab>?…
```

Every component < 400 lines; hooks extracted where complexity nears react-doctor limits (learned from ledger sweep).

### Visual direction

Editorial dark-on-cream: cream page, `.card` panels, charcoal hero band for the headline tile row (Panel `tone="dark"`), gold as the single accent for "today"/rank-1. Category colours fixed: Detailing = `CAT_PALETTE[1]` (blue), Recovery = `CAT_PALETTE[0]` (burnt orange); Completion % line = success green, Failed % = danger red, Cancelled % = neutral. Numbers tabular. Chart value labels on (management wants the numbers, like the TV photo). Rank-1 row gets a gold left bar.

### TV mode

- Button "TV mode" top-right → `containerRef.current.requestFullscreen()`; fallback: fixed inset-0 overlay when Fullscreen API missing.
- Wrapper gets `data-kiosk`; `globals.css` adds `[data-kiosk]` overrides: bg `--color-charcoal`, text white, `.card` → `rgba(255,255,255,.06)` surface, larger type scale (`clamp`), hides filter bar + tab strip + sidebar (fullscreen element only contains the dashboard).
- Header strip: Goldbell wordmark, tab title, live clock (SGT), "Live" dot, progress bar for the 20 s cycle.
- Cycle order jobs → cce → incentives → crew, skipping tabs without permission. Hover/focus pauses; Esc / fullscreenchange exit restores tab from URL.
- Queries keep 60 s refetch; socket invalidation applies.

## Export

`/api/export/[type]` gains `mgmt-dash-jobs | mgmt-dash-cce | mgmt-dash-incentives | mgmt-dash-crew` (param export, reads same query params, uses server loaders, module map to the matching `mgmt-dash-*` module + `export` action). Removes `management`. Sheets: buckets table / leaderboard / crew incentive table / crew rows.

## Cleanup (same commit series)

Delete `src/app/(dashboard)/dashboards/_components/**`, `src/app/api/dashboards/**`, `src/server/dashboards/**` (after confirming nothing else imports `period.ts`/`types.ts`), old catalog modules, old nav entry, `management` export type. Keep `src/app/(dashboard)/dashboards/page.tsx` as redirect.

## Testing

- Vitest: `buckets.test.ts` (day/week/month keys, week label Mon–Fri, month edges), `jobsFold.test.ts` (recovery identity, completion % with 0 denominator, slot heat), `cceFold.test.ts` (creator fallback to job_pic, avg per active day), `crewFold.test.ts` (distinct completion union, rank ties), `incentivesFold.test.ts` (split + projection reuse), `filters.test.ts` (zod defaults, from/to override month, invalid grain → 400).
- Gates: `npx tsc --noEmit`, `npm run lint`, `npm test`, `npx react-doctor . --score` = 100, `npm run build` (pm2 stop first).
- Playwright screenshots (local chromium, minted super_admin cookie) of each tab and TV mode at 1440 and 1920.

## Out of scope

Branch filter (no branch column on jobs), mobile "My Earnings", PDF export, per-CCE drill-down page.
