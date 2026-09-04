# Management Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace `/dashboards` with `/management-dashboard` (OPERATIONS): Daily Jobs, CCE Productivity, Incentives, Crew Performance tabs + fullscreen TV mode, fed by real `fc_detailing_jobs` / dispatch / ledger data.

**Architecture:** Pure fold functions in `src/lib/managementDashboard/` (tested) ← SQL loaders in `src/server/managementDashboard/` ← 4 GET routes `/api/management-dashboard/*` (zod, read pool, 60 s cache, per-tab catalog module) ← one client page with URL-state filter bar, TanStack queries (60 s refetch + socket invalidation), recharts/SVG charts, kiosk theme via `data-kiosk`.

**Tech Stack:** Next.js 16 App Router, React 19, TanStack Query, recharts 3, mssql raw SQL, zod, vitest, existing chart kit `src/components/charts`.

**Spec:** `docs/superpowers/specs/2026-09-04-management-dashboard-design.md` — source of truth for identities and payload contracts. Read it first.

**Parallel lanes:** A (lib + server + routes + tests), B (page + tabs + charts), C (nav/catalog/seed, TV mode CSS, export, cleanup, redirect). A and B share only `src/lib/managementDashboard/types.ts` — A writes it in Task 1 FIRST and commits before B starts. Integration (Task 12) is done by the coordinator.

---

## Lane A — data

### Task 1: Contracts + filter schema

**Files:**
- Create: `src/lib/managementDashboard/types.ts` — paste the "Payload contracts" block from the spec verbatim (export every interface; add `export const TAB_MODULES = { jobs: 'mgmt-dash-jobs', cce: 'mgmt-dash-cce', incentives: 'mgmt-dash-incentives', crew: 'mgmt-dash-crew' } as const; export type DashTab = keyof typeof TAB_MODULES;` and `partial?: boolean` on `CrewPayload`).
- Create: `src/server/managementDashboard/filters.ts`
- Test: `src/server/managementDashboard/filters.test.ts`

- [ ] Step 1: failing test

```ts
import { describe, expect, it } from 'vitest';
import { parseWindow } from './filters';

const sp = (o: Record<string, string>) => new URLSearchParams(o);

describe('parseWindow', () => {
  it('defaults to the current month, day grain, all categories', () => {
    const w = parseWindow(sp({}), '2026-09-04');
    expect(w).toEqual({ from: '2026-09-01', to: '2026-09-30', grain: 'day', cat: 'all', month: '2026-09' });
  });
  it('month param sets from/to', () => {
    expect(parseWindow(sp({ month: '2026-02' }), '2026-09-04')).toMatchObject({ from: '2026-02-01', to: '2026-02-28', month: '2026-02' });
  });
  it('from/to override month; month becomes the from month', () => {
    expect(parseWindow(sp({ month: '2026-09', from: '2026-07-10', to: '2026-08-05', grain: 'week' }), '2026-09-04'))
      .toEqual({ from: '2026-07-10', to: '2026-08-05', grain: 'week', cat: 'all', month: '2026-07' });
  });
  it('rejects bad grain / cat / order', () => {
    expect(() => parseWindow(sp({ grain: 'year' }), '2026-09-04')).toThrow();
    expect(() => parseWindow(sp({ cat: 'x' }), '2026-09-04')).toThrow();
    expect(() => parseWindow(sp({ from: '2026-09-10', to: '2026-09-01' }), '2026-09-04')).toThrow();
  });
  it('caps a window at 400 days', () => {
    expect(() => parseWindow(sp({ from: '2024-01-01', to: '2026-01-01' }), '2026-09-04')).toThrow();
  });
});
```

- [ ] Step 2: `npx vitest run src/server/managementDashboard/filters.test.ts` → FAIL (module missing)
- [ ] Step 3: implement

```ts
import { z } from 'zod';
import type { Cat, Grain, Window } from '@/lib/managementDashboard/types';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const schema = z.object({
  month: z.string().regex(MONTH).optional(),
  from: z.string().regex(ISO).optional(),
  to: z.string().regex(ISO).optional(),
  grain: z.enum(['day', 'week', 'month']).default('day'),
  cat: z.enum(['all', 'detailing', 'recovery']).default('all'),
});

export class WindowError extends Error {}

function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Resolve the query string into an inclusive yyyy-mm-dd window. `today` is the SGT date (injectable for tests). */
export function parseWindow(sp: URLSearchParams, today: string): Window {
  const parsed = schema.safeParse(Object.fromEntries(sp.entries()));
  if (!parsed.success) throw new WindowError(parsed.error.issues.map((i) => i.message).join('; '));
  const { grain, cat } = parsed.data;
  const month = parsed.data.month ?? today.slice(0, 7);
  let { from, to } = monthBounds(month);
  if (parsed.data.from || parsed.data.to) {
    from = parsed.data.from ?? from;
    to = parsed.data.to ?? to;
  }
  if (from > to) throw new WindowError('from must be on or before to');
  if (dayDiff(from, to) > 400) throw new WindowError('window may not exceed 400 days');
  return { from, to, grain: grain as Grain, cat: cat as Cat, month: from.slice(0, 7) };
}
```

- [ ] Step 4: test → PASS
- [ ] Step 5: `git add src/lib/managementDashboard/types.ts src/server/managementDashboard/filters.ts src/server/managementDashboard/filters.test.ts && git commit -m "feat(mgmt-dash): payload contracts + window parser"`

### Task 2: Bucket helpers

**Files:** Create `src/lib/managementDashboard/buckets.ts`, test `buckets.test.ts`.

- [ ] Step 1: failing test

```ts
import { describe, expect, it } from 'vitest';
import { bucketKeys, bucketOf, bucketLabel } from './buckets';

describe('buckets', () => {
  it('day keys are every date in the window', () => {
    expect(bucketKeys('2026-09-28', '2026-10-02', 'day')).toEqual(['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02']);
  });
  it('week keys are Monday-start ISO weeks covering the window', () => {
    expect(bucketKeys('2026-09-02', '2026-09-15', 'week')).toEqual(['2026-W36', '2026-W37', '2026-W38']);
    expect(bucketOf('2026-09-06', 'week')).toBe('2026-W36'); // Sunday belongs to the Mon 31 Aug week
  });
  it('month keys', () => {
    expect(bucketKeys('2026-07-15', '2026-09-01', 'month')).toEqual(['2026-07', '2026-08', '2026-09']);
    expect(bucketOf('2026-09-04', 'month')).toBe('2026-09');
  });
  it('labels', () => {
    expect(bucketLabel('2026-09-04', 'day')).toBe('4 Sep');
    expect(bucketLabel('2026-W36', 'week')).toBe('31 Aug–4 Sep');   // Mon–Fri of that week
    expect(bucketLabel('2026-09', 'month')).toBe('Sep 26');
  });
});
```

- [ ] Step 2: run → FAIL
- [ ] Step 3: implement (UTC arithmetic on yyyy-mm-dd strings only; never `new Date(iso)` local). ISO week: Thursday-of-week rule. Export `bucketKeys(from, to, grain): string[]`, `bucketOf(dateIso, grain): string`, `bucketLabel(key, grain): string`, `weekMonday(key): string`.
- [ ] Step 4: PASS · Step 5: commit `feat(mgmt-dash): bucket helpers`

### Task 3: Jobs fold + loader + route

**Files:** Create `src/lib/managementDashboard/identity.ts`, `src/lib/managementDashboard/jobsFold.ts` (+ test), `src/server/managementDashboard/jobs.ts`, `src/server/managementDashboard/cache.ts`, `src/app/api/management-dashboard/jobs/route.ts`.

- [ ] Step 1: `identity.ts` — `categoryOf(ref, slot): 'DETAILING' | 'RECOVERY'` (BREAKDOWN slot or CRSR prefix → RECOVERY). Mirrors `isRecoveryJob` in `src/server/timesheet/assignments.ts`; lib must not import server, so document the mirror in a comment on both.
- [ ] Step 2: test `jobsFold.test.ts` — inputs are `JobSource` rows:

```ts
export interface JobSource {
  id: string; ref: string | null; slot: string | null; status: string | null;
  createdAt: string;   // yyyy-mm-dd (SGT)
  updatedAt: string;   // yyyy-mm-dd
  vehicle: string | null; company: string | null; cce: string | null; crew: string[];
}
```

Cases: (a) `slot='BREAKDOWN'` or `ref='CRSR…'` → recovery; (b) completed counted in the bucket of `updatedAt`, created in bucket of `createdAt`; (c) completionPct = completed/(created−cancelled), 0 when denominator 0; (d) slotHeat rows Mon..Sun × cols `['0930','1130','1330','Breakdown','Other']` counts created jobs; (e) hero: createdToday/completedToday use `today`; openBacklog = all non-terminal jobs passed in regardless of date; completionPctMtd over the window; (f) `cat='recovery'` drops detailing rows before folding; (g) jobsByBucket only when grain='day', capped 200.

- [ ] Step 3: FAIL · Step 4: implement `foldJobs(rows, window, today): DailyJobsPayload` (uses buckets.ts; every bucket key present even when zero).
- [ ] Step 5: PASS
- [ ] Step 6: loader `jobs.ts`:

```sql
SELECT j.id, j.detail_id AS ref, j.time_slot AS slot, j.status,
  CONVERT(varchar(10), j.created_at, 23) AS createdAt,
  CONVERT(varchar(10), j.updated_at, 23) AS updatedAt,
  j.vehicle_number AS vehicle, j.company,
  COALESCE(u.full_name, a.actor_name, j.job_pic) AS cce,
  STRING_AGG(COALESCE(NULLIF(mu.full_name,''), mu.email), '|') AS crew
FROM fc_detailing_jobs j
OUTER APPLY (SELECT TOP 1 actor_email, actor_name FROM fc_detailing_job_actions x WHERE x.job_id = j.id AND x.action = 'JOB_CREATED' ORDER BY x.created_at) a
LEFT JOIN users u ON LOWER(u.email) = LOWER(a.actor_email)
LEFT JOIN fc_mobile_dispatches d ON d.case_type = 'DETAILING' AND d.case_id = j.id AND d.status <> 'CANCELLED'
LEFT JOIN mobile_users mu ON mu.id = d.mobile_user_id
WHERE (j.time_slot IS NULL OR j.time_slot <> 'RETURNS')
  AND (
    (j.created_at >= @from AND j.created_at < DATEADD(day, 1, @to))
    OR (j.status = 'COMPLETED' AND j.updated_at >= @from AND j.updated_at < DATEADD(day, 1, @to))
    OR j.status IN ('PENDING','IN_PROGRESS','WORKSHOP','READY_RETURN') OR j.status IS NULL
  )
GROUP BY j.id, j.detail_id, j.time_slot, j.status, j.created_at, j.updated_at, j.vehicle_number, j.company, u.full_name, a.actor_name, j.job_pic
```

Split `crew` on `|`. Open-backlog rows outside the window are only used for `hero.openBacklog`; the fold must ignore them for buckets (they fall outside `bucketKeys`). `cat` filtering happens in TS via `categoryOf`.

- [ ] Step 7: `cache.ts` — `cached<T>(key: string, load: () => Promise<T>, ttlMs = 60_000): Promise<T>` Map-based; also export `pLimit(n)` helper (`(fn) => Promise`) for bounded concurrency.
- [ ] Step 8: route:

```ts
export async function GET(request: NextRequest) {
  try {
    await requireModuleView(request, TAB_MODULES.jobs, { legacyRoles: ['super_admin', 'branch_manager', 'finance'] });
    const window = parseWindow(request.nextUrl.searchParams, todaySg());
    const data = await cached(`jobs:${JSON.stringify(window)}`, () => loadDailyJobs(window));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (error instanceof WindowError) return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    console.error('[management-dashboard/jobs]', error);
    return NextResponse.json({ success: false, error: 'Failed to load dashboard' }, { status: 500 });
  }
}
```

- [ ] Step 9: curl with a minted cookie `'/api/management-dashboard/jobs?month=2026-08'` → buckets with non-zero counts. Commit `feat(mgmt-dash): daily jobs band`.

### Task 4: CCE fold + loader + route

**Files:** `src/lib/managementDashboard/cceFold.ts` (+test), `src/server/managementDashboard/cce.ts`, `src/app/api/management-dashboard/cce/route.ts`.

- [ ] Test cases: creator fallback (`cce` null → 'Unassigned'); `manpower[]` one entry per bucket with `activeCce` = distinct creators with ≥1 job, `avgPerCce` = jobs/activeCce (0 when none), 1 dp; leaderboard `avgPerActiveDay` = month/activeDays; `today` uses `today`; `spark` = last 30 days counts (day grain regardless of window grain, ending at `window.to`); matrix rows = leaderboard order, cols = bucket keys; `dispatched` = count of dispatches by that CCE's `users.id`.
- [ ] Loader SQL: same job base as Task 3 (created rows only, no backlog clause; also select `a.actor_email AS cceEmail`) + second query `SELECT d.dispatched_by_user_id, u.full_name, COUNT(*) n FROM fc_mobile_dispatches d LEFT JOIN users u ON u.id = d.dispatched_by_user_id WHERE d.dispatched_at >= @from AND d.dispatched_at < DATEADD(day,1,@to) AND d.status <> 'CANCELLED' GROUP BY d.dispatched_by_user_id, u.full_name`; join to leaderboard rows by name.
- [ ] Route identical shape to Task 3 with module `TAB_MODULES.cce`. Commit `feat(mgmt-dash): CCE productivity band`.

### Task 5: Crew fold + loader + route

**Files:** `src/lib/managementDashboard/crewFold.ts` (+test), `src/server/managementDashboard/crew.ts`, `src/app/api/management-dashboard/crew/route.ts`.

- [ ] Fold input per crew: `{ mobileUserId, name, assigned: {date, jobId, recovery}[], completed: {date, jobId, recovery}[], failedJobIds: string[], workedDays: number, otHours: number }`. Output `CrewRow[]` ranked by completed desc, then completionPct desc, ties share rank; `completionTrend` per bucket over all crew (completed ÷ assigned in bucket).
- [ ] Loader: `listTimesheetEmployees(window.month)` for the crew list (active `mobile_users`); per crew (pLimit 6): `loadAssignedJobsByDay(id, email, from, to)`; completions SQL:

```sql
SELECT DISTINCT jobId, d FROM (
  SELECT COALESCE(bc.source_detailing_job_id, d.case_id) AS jobId, CONVERT(varchar(10), d.completed_at, 23) AS d
  FROM fc_mobile_dispatches d LEFT JOIN breakdown_cases bc ON d.case_type='BREAKDOWN' AND bc.id = d.case_id
  WHERE d.mobile_user_id = @uid AND d.status = 'COMPLETED' AND d.completed_at >= @from AND d.completed_at < DATEADD(day,1,@to)
  UNION ALL
  SELECT dr.detailing_job_id, CONVERT(varchar(10), COALESCE(dr.detail_date, CAST(dr.submitted_at AS date)), 23)
  FROM detailing_reports dr WHERE dr.mobile_user_id = @uid AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS date)) BETWEEN @from AND @to
  UNION ALL
  SELECT COALESCE(bc.source_detailing_job_id, br.breakdown_case_id), CONVERT(varchar(10), COALESCE(br.activation_date, CAST(br.submitted_at AS date)), 23)
  FROM breakdown_reports br LEFT JOIN breakdown_cases bc ON bc.id = br.breakdown_case_id
  WHERE br.mobile_user_id = @uid AND COALESCE(br.activation_date, CAST(br.submitted_at AS date)) BETWEEN @from AND @to
) t
```

Recovery flag for completions: look up the job's `detail_id`/`time_slot` via one extra query over the distinct job ids (or `LEFT JOIN fc_detailing_jobs` inside each branch) and apply `categoryOf`. Failed: one query `SELECT id FROM fc_detailing_jobs WHERE status='FAILED' AND updated_at >= @from AND updated_at < DATEADD(day,1,@to)`, intersect with each crew's assigned ids in TS. `workedDays` / `otHours`: only when the window is the whole `month` → `getTimesheet(id, month)` totals (`workedDays`, `ot15+ot20`); otherwise 0 and `partial: true`.
- [ ] Route with `TAB_MODULES.crew`. Commit `feat(mgmt-dash): crew performance band`.

### Task 6: Incentives fold + loader + route

**Files:** `src/lib/managementDashboard/incentivesFold.ts` (+test), `src/server/managementDashboard/incentives.ts`, `src/app/api/management-dashboard/incentives/route.ts`.

- [ ] Fold input: `{ month, crew: { mobileUserId, name, detailing, recovery, rosterDuty, deductions, monthToDate, projected }[], trend: { month, total, detailing, recovery }[], prevMonthTotal }` → `IncentivesPayload` (crew sorted total desc; `total = detailing + recovery` — recovery already includes roster duty net of deductions, do NOT add rosterDuty again; `rosterShare = Σ rosterDuty / Σ total`, 0-safe; `tiles.totalMtd = Σ monthToDate`, `projectedMonthEnd = Σ projected`).
- [ ] Loader: employees via `listTimesheetEmployees(month)`; per crew (pLimit 4): `loadLedgerMonth(id, month)` → `autoNet(auto.detailing)`, `autoNet(auto.recovery)`, `rosterDuty = auto.recovery.breakdownRosterAmount`, `deductions = auto.detailing.deductionsAmount + auto.recovery.deductionsAmount`, and `buildPulse(timesheet.days, auto, month, futureRosterDuty(timesheet.days), null)` (from `src/server/timesheet/pulse.ts`) for `monthToDate` / `projectedMonthEnd`. Skip crew whose `loadLedgerMonth` returns null. Trend: the 5 previous months via the same loader, two nets only, cached 5 min (`cached(key, load, 300_000)`). Ignore `cat`/`grain`.
- [ ] Route with `TAB_MODULES.incentives`. Commit `feat(mgmt-dash): incentives band`.

---

## Lane B — UI (starts after Task 1 is committed)

### Task 7: Page shell, URL state, filter bar, queries

**Files:**
- Create `src/app/(dashboard)/management-dashboard/page.tsx`, `loading.tsx` (copy pattern from breakdown-roster), `_lib/dashUrl.ts`, `_lib/useDashQuery.ts`, `_lib/format.ts`, `_components/DashTabStrip.tsx`, `_components/DashFilterBar.tsx`, `_components/LiveDot.tsx`, `_components/HeroTiles.tsx`.
- Move: `isValidMonth`, `shiftMonth`, `fmtMonthLabel` from `src/app/(dashboard)/breakdown-roster/_lib/rosterUrl.ts` → new `src/lib/monthUtils.ts`; `rosterUrl.ts` re-exports them (one line) so roster imports keep working. Move `breakdown-roster/_components/MonthPicker.tsx` → `src/components/ui/MonthPicker.tsx` and update the two roster imports.

- [ ] `dashUrl.ts`: `DASH_TABS = [{key:'jobs',label:'Daily Jobs',module:TAB_MODULES.jobs,description:'Jobs created, completed and cancelled per day'}, {key:'cce',label:'CCE Productivity',…}, {key:'incentives',label:'Incentives',…}, {key:'crew',label:'Crew Performance',…}]`, `resolveTab/resolveGrain/resolveCat/resolveMonth`, `buildDashUrl(state)`, `toQuery(state)` → `?month=&grain=&cat=&from=&to=` (omit empties). State type `DashState = { tab: DashTab; month: string; grain: Grain; cat: Cat; from?: string; to?: string; tv: boolean }`.
- [ ] `useDashQuery<T>(tab, state)`: `useQuery({ queryKey: ['management-dashboard', tab, toQuery(state)], queryFn: fetch `/api/management-dashboard/${tab}${toQuery}` with `res.ok` check before `.json()`, refetchInterval: 60_000, staleTime: 30_000 })`.
- [ ] `page.tsx`: PageHeader eyebrow "Operations", title "Management Dashboard"; `useModulePermissions` ×4 (fixed list); visible tabs = `canView`; if none → `EmptyState` "No dashboard sections granted". Header actions slot renders `ExportMenu` + `TvButton` (Lane C components — import them; if Lane C not merged yet, stub as `null`). Active tab component switch. Wrap in `Suspense`. If `state.tv` → render `<TvMode …>` (Lane C) instead of the normal body.
- [ ] `DashFilterBar`: `MonthPicker`, grain segmented (Day/Week/Month), cat chips (All/Detailing/Recovery; disabled + title "Incentives always show both categories" on incentives tab), From/To `<input type=date>` pair with "Clear" when set, `LiveDot` (pulsing gold dot + "Live · HH:mm" from `dataUpdatedAt`).
- [ ] `HeroTiles`: props `tiles: { label; value: string; sub?: string; delta?: { value: number; suffix?: string; goodWhenUp?: boolean }; accent?: 'gold' | 'green' | 'red' | 'neutral' }[]`; renders `Panel tone="dark"` band, 4 figures white-on-charcoal, gold accent bar, delta chip green/red.
- [ ] Commit `feat(mgmt-dash): page shell + filter bar`.

### Task 8: Daily Jobs tab

**Files:** `_components/DailyJobsTab.tsx`, `_components/PerformanceOverviewChart.tsx`, `_components/DayTable.tsx`, `_components/JobRowsList.tsx`, `_lib/dailyJobs.helpers.ts`.

- [ ] `PerformanceOverviewChart` (recharts `ComposedChart`, `ResponsiveContainer`, height 320): stacked `Bar`s `createdDetailing` (CAT_PALETTE[1]) + `createdRecovery` (CAT_PALETTE[0]) with `LabelList` total on top; right `YAxis` 0–100 %; `Line`s `completionPct` (CHART.emerald), `failedPct` (CHART.red), `cancelledPct` (CHART.neutral) with small `LabelList` `%` values (formatter 1 dp, hide 0). Custom tooltip card. `figure role="img" aria-label`. Colours via CSS vars only (kiosk-safe).
- [ ] `DailyJobsTab`: hero (Created today, Completed today, Open backlog, Completion % MTD with delta vs prev month) → `SectionHeader eyebrow="Volume" title="Performance Overview"` + chart → two-column: `HeatGrid` slot heat (`Panel title="Created by weekday × slot"`) and `DayTable`.
- [ ] `DayTable`: rows per bucket (label, D, R, created, completed, cancelled, failed, open, completion % with inline bar); row toggle button (day grain only, when `jobsByBucket[key]` has rows) expands `JobRowsList` (ref, vehicle, company, CCE, crew chips, `StatusBadge`). `aria-expanded` on the button.
- [ ] Skeleton while loading (`CardSkeleton`), `EmptyState` on error with retry. Commit `feat(mgmt-dash): daily jobs tab`.

### Task 9: CCE + Crew tabs

**Files:** `_components/CceTab.tsx`, `_components/ManpowerChart.tsx`, `_components/CceLeaderboard.tsx`, `_components/Sparkline.tsx`, `_components/CrewTab.tsx`, `_components/CrewLeaderboard.tsx`, `_components/RankChip.tsx`.

- [ ] `ManpowerChart`: ComposedChart bars `activeCce` (CHART.sky) labelled, line `avgPerCce` (CHART.primaryLight) labelled 1 dp; title "Manpower vs Productivity".
- [ ] `CceLeaderboard`: table — rank, name, month jobs (bold), today (gold chip if >0), avg/active day, dispatched, `Sparkline` (inline SVG polyline 30 pts, 96×24). Rank 1 row gets `border-l-4 border-[var(--color-primary)]`.
- [ ] `CceTab`: hero (Jobs this month, Active CCE today, Avg jobs/CCE, Top CCE) → ManpowerChart → leaderboard + `HeatGrid` matrix (rows CCE, cols bucket labels).
- [ ] `CrewLeaderboard`: rank (`RankChip` gold/silver/bronze filled circle with number, neutral after 3), name, assigned, completed, completion % (inline bar, green ≥ 90, amber ≥ 75, red below), D/R split mini stacked bar, avg/worked day, OT hrs, failed (red if >0). Sort control on completed / completion %.
- [ ] `CrewTab`: hero (Completed, Assigned, Completion %, Top performer) → `GroupedBar` completed Detailing vs Recovery per crew → `LineChart` completion trend → leaderboard. If `partial`, note "Worked days / OT shown for full-month windows only".
- [ ] Commit `feat(mgmt-dash): CCE + crew tabs`.

### Task 10: Incentives tab

**Files:** `_components/IncentivesTab.tsx`, `_components/CrewIncentiveBars.tsx`, `_components/CrewIncentiveTable.tsx`.

- [ ] Hero: Total payout MTD, Projected month-end, Roster duty share (%), Deductions; delta vs prev month on total.
- [ ] `CrewIncentiveBars`: recharts horizontal stacked `BarChart layout="vertical"` per crew: detailing (CAT_PALETTE[1]), recovery excl. roster (`recovery - rosterDuty`, floored 0, CAT_PALETTE[0]), rosterDuty (CHART.primaryLight); value labels `money()`; height `Math.max(240, crew.length*28)`.
- [ ] Right column: `Donut` split (Detailing / Recovery / Roster duty) + `AreaTrend` 6-month (keys total/detailing/recovery, period 'month').
- [ ] `CrewIncentiveTable`: name, Detailing, Recovery, of which roster, Deductions (red), Total (bold), link "Open ledger" → the Incentives page for that employee/month (grep `searchParams.get(` in `src/app/(dashboard)/incentives` for the real param names first).
- [ ] Commit `feat(mgmt-dash): incentives tab`.

---

## Lane C — shell, TV, export, cleanup

### Task 11a: Nav, catalog, seed, redirect, cleanup

- [ ] `src/components/layout/nav-config.ts`: remove `/dashboards` item; add after Breakdown Roster: `{ href: '/management-dashboard', label: 'Management Dashboard', icon: <reuse the old dashboards icon path>, roles: ['super_admin','branch_manager','finance'], group: 'operations' }`.
- [ ] `src/lib/accessCatalog/operations.ts`: append 4 modules per spec. `admin.ts`: delete the 4 `dashboards-*` entries. Run `npx vitest run src/lib/accessCatalog` — fix any test listing modules.
- [ ] `scripts/seed-management-dashboard-permissions.ts`: copy roster seed; MODULE list ×4; grants `[MODULE_READ_FIELD, ['branch_manager','finance']]`, `[actionFieldName('export'), ['branch_manager','finance']]`; then `DELETE FROM fc_field_permissions WHERE module IN ('dashboards-management','dashboards-traffic','dashboards-workshop','dashboards-admin')`. Print counts. **Do not run** — coordinator runs after user sign-off.
- [ ] Replace `src/app/(dashboard)/dashboards/page.tsx` with a server component: `import { redirect } from 'next/navigation'; export default function DashboardsRedirect() { redirect('/management-dashboard'); }`. `git rm -r` `src/app/(dashboard)/dashboards/_components`, `src/app/api/dashboards`, `src/server/dashboards` (checked: no other importers). Staged deletions matter for react-doctor.
- [ ] Grep `docs/SYSTEM-OVERVIEW.md`, `ARCHITECTURE.md` for `/dashboards` and update the line.
- [ ] Commit `refactor(dashboards): retire legacy Dashboards page, add Management Dashboard nav + catalog`.

### Task 11b: TV mode

**Files:** `_components/TvMode.tsx`, `_components/TvButton.tsx`, `_lib/useTvCycle.ts`, `_lib/useFullscreen.ts`, `src/app/globals.css` (append `[data-kiosk]` block).

- [ ] `useFullscreen(ref)`: `{ active, enter(), exit() }`; listens `fullscreenchange`; when the API is missing, `active` toggles a fixed overlay instead.
- [ ] `useTvCycle(count, { intervalMs: 20_000, paused })` → `{ index, progress (0–1, rAF-driven), next() }`.
- [ ] `TvMode` props `{ tabs: { key: DashTab; label: string }[]; render: (tab: DashTab) => ReactNode; onExit: () => void }`: header (wordmark "GOLDBELL FleetOps", tab title, SGT clock via 1 s interval, LiveDot), 2 px gold progress bar, body = `render(tabs[index].key)`, footer "Esc to exit · hover to pause". `onMouseEnter/onFocus` pause. `keydown Escape` → `onExit`. Wrapper `<div data-kiosk className="fixed inset-0 z-50 overflow-auto bg-charcoal p-8 text-white">`.
- [ ] `TvButton`: `Button variant="command"` "TV mode" → `router.replace(buildDashUrl({...state, tv: true}))`; page enters fullscreen on the wrapper when `tv` flips true; `onExit` → `router.replace(buildDashUrl({...state, tv: false}))` + `exit()`.
- [ ] `globals.css`: `[data-kiosk] .card { background: rgba(255,255,255,.06); border-color: rgba(255,255,255,.12); color: #fff } [data-kiosk] .text-charcoal { color: #fff } [data-kiosk] .text-neutral-500, [data-kiosk] .text-neutral-400 { color: rgba(255,255,255,.6) } [data-kiosk] { --color-neutral-200: rgba(255,255,255,.14); font-size: clamp(14px, 1.1vw, 20px) }`. Verify charts stay legible (they use CSS vars).
- [ ] Commit `feat(mgmt-dash): TV mode`.

### Task 11c: Export

- [ ] `src/app/api/export/[type]/route.ts`: remove `'management'` type + `exportManagement` + its module/roles entries; add `'mgmt-dash-jobs' | 'mgmt-dash-cce' | 'mgmt-dash-incentives' | 'mgmt-dash-crew'` to `ExportType` + `ParamExportType`; `TYPE_MODULES` → same-named module; roles `['super_admin','branch_manager','finance']`. In the param branch, `parseWindow(request.nextUrl.searchParams, todaySg())` then call the Lane A loaders (`loadDailyJobs`, `loadCce`, `loadIncentives`, `loadCrew`) and flatten: jobs → `Buckets` sheet + `Jobs` sheet; cce → `Leaderboard` + `Manpower`; incentives → `Crew` + `Trend`; crew → `Leaderboard` + `Completion trend`. Filename `fleetops_${type}_${window.from}_${window.to}.xlsx`.
- [ ] `_components/ExportMenu.tsx`: `Button` "Export to Excel" → `window.location.assign('/api/export/mgmt-dash-'+tab+toQuery(state))`; shown only when `canDo('export')` for the active tab's module.
- [ ] Commit `feat(mgmt-dash): Excel export per tab`.

---

## Task 12: Integration (coordinator)

- [ ] `useSocketEvents.ts`: in the handlers for `job:created`, `job:updated`, `detailing:added`, `breakdown:new`, `breakdown:updated`, `timesheet:updated` add `queryClient.invalidateQueries({ queryKey: ['management-dashboard'] })`.
- [ ] Gates: `npx tsc --noEmit` · `npm run lint` · `npm test` · `npx -y react-doctor@latest . --score` = 100 · `pm2 stop fleetops-web-4010 && npm run build && pm2 restart fleetops-web-4010`.
- [ ] Ask user, then run `npx tsx scripts/seed-management-dashboard-permissions.ts` on dev; restart to flush the 60 s permission cache.
- [ ] Playwright (local chromium, minted super_admin `fleetops_token`): screenshot `/management-dashboard?tab=jobs|cce|incentives|crew&month=2026-08` at 1440×900 and `&tv=1` at 1920×1080; eyeball.
- [ ] Independent review pass (code-reviewer subagent) on the full diff; fix CRITICAL/HIGH.
- [ ] Commits already scoped per task; push only when the user says so.

## Self-review notes

- Spec coverage: nav/access (11a), filter bar (7), identities (3–6 + identity.ts), four tabs (8–10), TV (11b), export (11c), cleanup (11a), tests (1–6), gates (12). ✔
- Types: `Window`, `TAB_MODULES`, `DashTab`, `CrewPayload.partial?` from Task 1 used everywhere.
- Lane B must not import from `src/server/**`; only `@/lib/managementDashboard/types` and `@/lib/managementDashboard/buckets` (for labels).
