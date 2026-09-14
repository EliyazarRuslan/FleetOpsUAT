# Recovery Tier Incentives Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add two flat, per-SRT, per-month tiered incentives (Outsource Jobs Tier, Replacement Issued Tier) to the RECOVERY table of the Employee Monthly Time Record, auto-filled from the SRT's own breakdown reports.

**Architecture:** Pure tier rules live in `src/lib/earningsLedger/tiers.ts` (constants, like the existing $2/$10/$20/KPI rates). `getTimesheet` adds two per-day counts from `breakdown_reports` (`towing_vendor` non-blank, `replacement_needed = 1`). `computeAutoIncentives` sums them for RECOVERY and pays the flat tier; `autoGross` includes both so month net, Pulse and Excel totals follow automatically. The UI maps two catalogue labels to the new `AutoAmounts` fields and explains them in the "Why this amount" popover. A seed script adds the two labels to `fc_timesheet_incentive_types`.

**Tech Stack:** Next.js 16 / React 19, TypeScript, mssql (raw SQL, parameterised), vitest. Money is DECIMAL(12,2) SGD numbers, never cents.

**Spec:** `docs/superpowers/specs/2026-09-14-recovery-tier-incentives-design.md`

**Worktree:** `/Users/eliyazar/Documents/MX Project/fleetops-recovery-tiers`, branch `feat/recovery-tier-incentives`. Run every command from that directory.

---

## File map

| File | Change | Responsibility |
|------|--------|----------------|
| `src/server/timesheet/incentiveRows.ts` | **Create** (moved code) | `IncentiveRow` DTO + `listIncentiveRows` / `saveIncentiveRows` CRUD on `fc_timesheet_incentive_rows` (split out because `timesheet.ts` sits at the 800-line cap) |
| `src/server/timesheet/timesheet.ts` | Modify | Re-export moved symbols; add `outsourceJobs` / `replacementJobs` to `TimesheetDay`, `DailyAgg`, the breakdown_reports SQL and the day builder |
| `src/lib/earningsLedger/tiers.ts` | **Create** | Tier tables, `TIER_EFFECTIVE_FROM`, `outsourceTierAmount`, `replacementTierAmount` |
| `src/lib/earningsLedger/tiers.test.ts` | **Create** | Boundary tests |
| `src/lib/earningsLedger/types.ts` | Modify | `AutoAmounts` gains `outsourceTierAmount`, `replacementTierAmount` |
| `src/server/timesheet/autoIncentives.ts` | Modify | Compute the two amounts (RECOVERY), include in `autoGross`; `AutoIncentiveExtras.month` |
| `src/server/timesheet/autoIncentives.test.ts` | Modify | New cases + fixture fields |
| `src/server/timesheet/ledgerMonth.ts` | Modify | Pass `month` in extras |
| `src/server/timesheet/pulse.test.ts`, `src/server/timesheet/export.test.ts` | Modify | Fixture fields only (type completeness) |
| `src/components/incentives/time-record/types.ts` | Modify | Client `TimesheetDay` mirror gains the two counts |
| `src/components/incentives/time-record/ledger.helpers.ts` | Modify | Auto keys `outsource` / `replacement`, why-builders |
| `src/components/incentives/time-record/ledger.helpers.test.ts` | Modify | Matching, gross, why rows |
| `scripts/seed-incentive-type-recovery-tiers.ts` | **Create** | Idempotent catalogue seed |

---

### Task 1: Split incentive-row CRUD out of `timesheet.ts`

`src/server/timesheet/timesheet.ts` is exactly 800 lines (project cap). Task 3 adds lines, so move the self-contained incentive-rows block first. Pure move; callers keep importing from `timesheet.ts` via re-exports.

**Files:**
- Create: `src/server/timesheet/incentiveRows.ts`
- Modify: `src/server/timesheet/timesheet.ts:671-759`

- [x] **Step 1: Confirm the current block boundaries**

Run: `grep -n "incentive rows\|^export interface MobileClaimOtTrips" src/server/timesheet/timesheet.ts`
Expected: two lines — the `/* ── Employee Monthly Time Record: incentive rows` banner (≈671) and `export interface MobileClaimOtTrips` (≈761). The block to move is everything from the banner up to (not including) `MobileClaimOtTrips`.

- [x] **Step 2: Create `src/server/timesheet/incentiveRows.ts`**

```ts
/**
 * Employee Monthly Time Record — the two side-by-side incentive tables' rows
 * (fc_timesheet_incentive_rows), one set per employee-month-category.
 * Split out of timesheet.ts (800-line cap). All money DECIMAL(12,2) SGD.
 */
import sql from 'mssql';
import { getReadPool, getPool } from '@/lib/db';

/** Which of the two side-by-side incentive tables a row belongs to —
 *  DETAILING (CRSVC/CRRTL jobs) or RECOVERY (CRSR / breakdown jobs). */
export type IncentiveCategory = 'DETAILING' | 'RECOVERY';

export interface IncentiveRow {
  seq: number;
  category: IncentiveCategory;
  incentiveType: string;
  amountCcr: number | null;
  amountAdmin: number | null;
}

/** The record sheet's stock incentive types — seeds a blank month. */
export const DEFAULT_INCENTIVE_TYPES = [
  '$12/25 OT Trip',
  'Detailing $2',
  '$10 Daily WD Incentive',
  '$20 Saturday Incentive',
  '$2 Mobile Allowance',
  'KPI Incentive $50',
  'Part-Timer $14/Hr',
] as const;

export async function listIncentiveRows(email: string, month: string): Promise<IncentiveRow[]> {
  const pool = await getReadPool();
  const result = await pool
    .request()
    .input('email', sql.NVarChar(255), email.toLowerCase())
    .input('month', sql.VarChar(7), month)
    .query(`
      SELECT seq, category, incentive_type AS incentiveType,
             amount_ccr AS amountCcr, amount_admin AS amountAdmin
      FROM fc_timesheet_incentive_rows
      WHERE LOWER(email) = @email AND period_month = @month
      ORDER BY category ASC, seq ASC
    `);
  return result.recordset.map((r) => ({
    seq: Number(r.seq),
    category: String(r.category).toUpperCase() === 'RECOVERY' ? 'RECOVERY' : 'DETAILING',
    incentiveType: String(r.incentiveType),
    amountCcr: r.amountCcr == null ? null : Number(r.amountCcr),
    amountAdmin: r.amountAdmin == null ? null : Number(r.amountAdmin),
  }));
}

/** Replace one table's incentive rows wholesale — the editor submits the full
 *  list for its category (workshop/job-scope pattern: rows are added, edited
 *  and removed as a set, so a diff-merge buys nothing). The other category's
 *  rows are untouched. */
export async function saveIncentiveRows(args: {
  email: string;
  month: string;
  category: IncentiveCategory;
  rows: { incentiveType: string; amountCcr: number | null; amountAdmin: number | null }[];
  updatedByUserId?: number;
}): Promise<void> {
  const pool = await getPool();
  const email = args.email.toLowerCase();

  const del = pool
    .request()
    .input('email', sql.NVarChar(255), email)
    .input('month', sql.VarChar(7), args.month)
    .input('cat', sql.NVarChar(20), args.category);
  await del.query(
    'DELETE FROM fc_timesheet_incentive_rows WHERE LOWER(email) = @email AND period_month = @month AND category = @cat',
  );

  for (let i = 0; i < args.rows.length; i++) {
    const row = args.rows[i];
    await pool
      .request()
      .input('email', sql.NVarChar(255), email)
      .input('month', sql.VarChar(7), args.month)
      .input('cat', sql.NVarChar(20), args.category)
      .input('seq', sql.Int, i + 1)
      .input('type', sql.NVarChar(100), row.incentiveType.slice(0, 100))
      .input('ccr', sql.Decimal(12, 2), row.amountCcr)
      .input('admin', sql.Decimal(12, 2), row.amountAdmin)
      .input('uid', sql.Int, args.updatedByUserId ?? null)
      .query(`
        INSERT INTO fc_timesheet_incentive_rows (
          email, period_month, category, seq, incentive_type, amount_ccr, amount_admin, updated_by_user_id
        ) VALUES (@email, @month, @cat, @seq, @type, @ccr, @admin, @uid)
      `);
  }
}
```

Before saving, diff the body of `listIncentiveRows` / `saveIncentiveRows` against the original in `timesheet.ts` — it must be byte-identical apart from the file header. If the original differs from the code above, the original wins.

- [x] **Step 3: Delete the block from `timesheet.ts` and re-export**

Remove everything from the `/* ── Employee Monthly Time Record: incentive rows ─…` banner through the closing `}` of `saveIncentiveRows` (the line before `export interface MobileClaimOtTrips`). In its place put:

```ts
/* ── Employee Monthly Time Record: incentive rows — see ./incentiveRows.ts ── */
export {
  listIncentiveRows,
  saveIncentiveRows,
  DEFAULT_INCENTIVE_TYPES,
  type IncentiveCategory,
  type IncentiveRow,
} from './incentiveRows';
```

- [x] **Step 4: Typecheck, lint, test**

Run: `npx tsc --noEmit && npm run lint && npx vitest run src/server/timesheet`
Expected: all green. `wc -l src/server/timesheet/timesheet.ts` should now print ≈ 720.

- [x] **Step 5: Commit**

```bash
git add src/server/timesheet/incentiveRows.ts src/server/timesheet/timesheet.ts
git commit -m "refactor(timesheet): move incentive-row CRUD to incentiveRows.ts

timesheet.ts sat at the 800-line cap; pure move, callers unchanged via re-exports.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 2: Pure tier rules (`src/lib/earningsLedger/tiers.ts`)

**Files:**
- Create: `src/lib/earningsLedger/tiers.ts`
- Create: `src/lib/earningsLedger/tiers.test.ts`

- [x] **Step 1: Write the failing tests**

`src/lib/earningsLedger/tiers.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  OUTSOURCE_TIERS,
  REPLACEMENT_TIERS,
  TIER_EFFECTIVE_FROM,
  outsourceTierAmount,
  replacementTierAmount,
  tierAmount,
} from './tiers';

const M = '2026-09';

describe('outsourceTierAmount (flat per month, per SRT)', () => {
  it('pays nothing for zero outsource jobs', () => {
    expect(outsourceTierAmount(0, M)).toBe(0);
  });
  it('Tier 3: 1–30 jobs → $8', () => {
    expect(outsourceTierAmount(1, M)).toBe(8);
    expect(outsourceTierAmount(20, M)).toBe(8);
    expect(outsourceTierAmount(30, M)).toBe(8);
  });
  it('Tier 2: 31–40 jobs → $4', () => {
    expect(outsourceTierAmount(31, M)).toBe(4);
    expect(outsourceTierAmount(40, M)).toBe(4);
  });
  it('Tier 1: more than 40 jobs → $2', () => {
    expect(outsourceTierAmount(41, M)).toBe(2);
    expect(outsourceTierAmount(45, M)).toBe(2);
    expect(outsourceTierAmount(400, M)).toBe(2);
  });
});

describe('replacementTierAmount (flat per month, per SRT)', () => {
  it('pays nothing for zero replacements', () => {
    expect(replacementTierAmount(0, M)).toBe(0);
  });
  it('Tier 4: 1–60 units → $48', () => {
    expect(replacementTierAmount(1, M)).toBe(48);
    expect(replacementTierAmount(60, M)).toBe(48);
  });
  it('Tier 3: 61–65 units → $42', () => {
    expect(replacementTierAmount(61, M)).toBe(42);
    expect(replacementTierAmount(65, M)).toBe(42);
  });
  it('Tier 2: 66–75 units → $36', () => {
    expect(replacementTierAmount(66, M)).toBe(36);
    expect(replacementTierAmount(75, M)).toBe(36);
  });
  it('Tier 1: more than 75 units → $32', () => {
    expect(replacementTierAmount(76, M)).toBe(32);
    expect(replacementTierAmount(200, M)).toBe(32);
  });
});

describe('effective date', () => {
  it('starts at 2026-01', () => {
    expect(TIER_EFFECTIVE_FROM).toBe('2026-01');
  });
  it('months before 2026-01 pay $0 regardless of count', () => {
    expect(outsourceTierAmount(10, '2025-12')).toBe(0);
    expect(replacementTierAmount(10, '2025-12')).toBe(0);
  });
  it('2026-01 itself pays', () => {
    expect(outsourceTierAmount(10, '2026-01')).toBe(8);
    expect(replacementTierAmount(10, '2026-01')).toBe(48);
  });
});

describe('tierAmount', () => {
  it('ignores negative or non-integer counts by flooring to zero', () => {
    expect(tierAmount(OUTSOURCE_TIERS, -3)).toBe(0);
    expect(tierAmount(REPLACEMENT_TIERS, Number.NaN)).toBe(0);
  });
  it('tables are ordered by ascending upper bound with an open last tier', () => {
    for (const table of [OUTSOURCE_TIERS, REPLACEMENT_TIERS]) {
      const bounds = table.map((t) => t.upTo);
      expect(bounds.at(-1)).toBe(Infinity);
      expect([...bounds].sort((a, b) => a - b)).toEqual(bounds);
    }
  });
});
```

- [x] **Step 2: Run the tests to confirm they fail**

Run: `npx vitest run src/lib/earningsLedger/tiers.test.ts`
Expected: FAIL — `Cannot find module './tiers'`.

- [x] **Step 3: Implement `src/lib/earningsLedger/tiers.ts`**

```ts
/**
 * Earnings Ledger — Recovery tier incentives (RECOVERY table only).
 *
 * Two flat, per-SRT, per-month amounts tiered by that SRT's own monthly count.
 * Fewer outsourced tows / replacements → higher tier. Rates from the "From 1
 * Jan 26" rate sheet. Kept in lib (no server imports) like rates.ts so pure
 * rules, server aggregators and the UI share one source. All money SGD.
 * Spec: docs/superpowers/specs/2026-09-14-recovery-tier-incentives-design.md
 */

/** First payroll month (yyyy-mm) these tiers apply to; earlier months pay $0. */
export const TIER_EFFECTIVE_FROM = '2026-01';

/** One band: any count ≤ `upTo` (and above the previous band) pays `amount`. */
export interface TierBand {
  readonly upTo: number;
  readonly amount: number;
}

/** A. Outsource jobs (breakdown reports with a towing vendor). */
export const OUTSOURCE_TIERS: readonly TierBand[] = [
  { upTo: 30, amount: 8 },
  { upTo: 40, amount: 4 },
  { upTo: Infinity, amount: 2 },
];

/** B. Replacement vehicles issued (breakdown reports with replacement needed). */
export const REPLACEMENT_TIERS: readonly TierBand[] = [
  { upTo: 60, amount: 48 },
  { upTo: 65, amount: 42 },
  { upTo: 75, amount: 36 },
  { upTo: Infinity, amount: 32 },
];

/** Flat amount for a monthly count; 0 when nothing was counted. */
export function tierAmount(table: readonly TierBand[], count: number): number {
  const n = Number.isFinite(count) ? Math.max(Math.floor(count), 0) : 0;
  if (n === 0) return 0;
  return table.find((band) => n <= band.upTo)?.amount ?? 0;
}

const inForce = (month: string): boolean => month >= TIER_EFFECTIVE_FROM;

/** Outsource Jobs Tier for the month, or 0 before the effective month. */
export function outsourceTierAmount(count: number, month: string): number {
  return inForce(month) ? tierAmount(OUTSOURCE_TIERS, count) : 0;
}

/** Replacement Issued Tier for the month, or 0 before the effective month. */
export function replacementTierAmount(count: number, month: string): number {
  return inForce(month) ? tierAmount(REPLACEMENT_TIERS, count) : 0;
}

/** "≤ 30 → $8 · 31–40 → $4 · > 40 → $2" — for the "why this amount" rule sentence. */
export function describeTiers(table: readonly TierBand[]): string {
  return table
    .map((band, i) => {
      const prev = i === 0 ? 0 : table[i - 1].upTo;
      const range = band.upTo === Infinity ? `> ${prev}` : i === 0 ? `≤ ${band.upTo}` : `${prev + 1}–${band.upTo}`;
      return `${range} → $${band.amount}`;
    })
    .join(' · ');
}
```

- [x] **Step 4: Run the tests**

Run: `npx vitest run src/lib/earningsLedger/tiers.test.ts`
Expected: PASS (all cases).

- [x] **Step 5: Add a `describeTiers` test**

Append to `tiers.test.ts`:

```ts
import { describeTiers } from './tiers';

describe('describeTiers', () => {
  it('renders the outsource bands', () => {
    expect(describeTiers(OUTSOURCE_TIERS)).toBe('≤ 30 → $8 · 31–40 → $4 · > 40 → $2');
  });
  it('renders the replacement bands', () => {
    expect(describeTiers(REPLACEMENT_TIERS)).toBe('≤ 60 → $48 · 61–65 → $42 · 66–75 → $36 · > 75 → $32');
  });
});
```

(Merge the `describeTiers` name into the existing import at the top rather than adding a second import line.)

Run: `npx vitest run src/lib/earningsLedger/tiers.test.ts`
Expected: PASS.

- [x] **Step 6: Commit**

```bash
git add src/lib/earningsLedger/tiers.ts src/lib/earningsLedger/tiers.test.ts
git commit -m "feat(incentives): pure tier rules for outsource jobs and replacements

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 3: Count outsource / replacement jobs per day in `getTimesheet`

**Files:**
- Modify: `src/server/timesheet/timesheet.ts` (`TimesheetDay` ≈ line 61–69, `DailyAgg` ≈ 174–200, breakdown SQL ≈ 295–310, breakdown loop ≈ 400–409, day builder ≈ 479–483)
- Modify: `src/components/incentives/time-record/types.ts` (client `TimesheetDay` mirror)
- Modify fixtures: `src/server/timesheet/autoIncentives.test.ts`, `src/server/timesheet/pulse.test.ts`, `src/server/timesheet/export.test.ts`, `src/components/incentives/time-record/ledger.helpers.test.ts`

No unit test drives SQL here (the module talks to mssql directly and has no query test harness); correctness is checked by `tsc`, by the existing timesheet tests still passing, and by the manual dev check in Task 8.

- [x] **Step 1: Extend the server `TimesheetDay`**

In `src/server/timesheet/timesheet.ts`, directly after the `recoveryFormDetails: number;` line inside `export interface TimesheetDay`, add:

```ts
  /** Breakdown reports that day with a towing vendor filled — the job was
   *  outsourced to a tow. Feeds the RECOVERY "Outsource Jobs Tier". */
  outsourceJobs: number;
  /** Breakdown reports that day with replacement_needed = 1 — a replacement
   *  vehicle was issued. Feeds the RECOVERY "Replacement Issued Tier". */
  replacementJobs: number;
```

- [x] **Step 2: Extend `DailyAgg` and `emptyAgg`**

In `interface DailyAgg`, after `recoveryFormDetails: number;` add:

```ts
  outsourceJobs: number;
  replacementJobs: number;
```

In `const emptyAgg = (): DailyAgg => ({ … })`, after `recoveryFormDetails: 0,` add:

```ts
  outsourceJobs: 0,
  replacementJobs: 0,
```

- [x] **Step 3: Extend the breakdown_reports aggregation SQL**

In the `breakdown_reports br` query inside `getTimesheet`, after the line `COUNT(*) AS jobs,` add:

```sql
          SUM(CASE WHEN NULLIF(LTRIM(RTRIM(br.towing_vendor)), '') IS NOT NULL THEN 1 ELSE 0 END) AS outsourceJobs,
          SUM(CASE WHEN br.replacement_needed = 1 THEN 1 ELSE 0 END) AS replacementJobs,
```

- [x] **Step 4: Fold the counts into the aggregate**

In the `for (const r of breakdown.recordset)` loop, after `a.breakdownJobs += Number(r.jobs) || 0;` add:

```ts
    a.outsourceJobs += Number(r.outsourceJobs) || 0;
    a.replacementJobs += Number(r.replacementJobs) || 0;
```

- [x] **Step 5: Emit them on the day**

In the `daysOut.push({ … })` object, after `recoveryFormDetails: a.recoveryFormDetails,` add:

```ts
      outsourceJobs: a.outsourceJobs,
      replacementJobs: a.replacementJobs,
```

- [x] **Step 6: Mirror on the client type**

In `src/components/incentives/time-record/types.ts`, inside `export interface TimesheetDay`, find `recoveryFormDetails: number;` and add after it:

```ts
  /** Breakdown reports with a towing vendor (outsourced tow) — Outsource Jobs Tier. */
  outsourceJobs: number;
  /** Breakdown reports with replacement_needed — Replacement Issued Tier. */
  replacementJobs: number;
```

If that interface has no `recoveryFormDetails` field, add the two lines right after `recoveryFormJobs: number;` instead.

- [x] **Step 7: Update every full-object `TimesheetDay` fixture**

Run: `grep -rln "lineDeductions: 0" src`
Expected list: `pulse.test.ts`, `export.test.ts`, `autoIncentives.test.ts`, `ledger.helpers.test.ts`. In each, add `outsourceJobs: 0, replacementJobs: 0,` to the fixture object right after `recoveryFormDetails: 0,` (keep the file's one-per-line or packed style).

- [x] **Step 8: Typecheck and run the timesheet + component tests**

Run: `npx tsc --noEmit && npx vitest run src/server/timesheet src/components/incentives`
Expected: PASS, no type errors. If `tsc` reports another `TimesheetDay` literal missing the fields, add them there too.

- [x] **Step 9: Commit**

```bash
git add src/server/timesheet/timesheet.ts src/components/incentives/time-record/types.ts src/server/timesheet/*.test.ts src/components/incentives/time-record/ledger.helpers.test.ts
git commit -m "feat(timesheet): count outsource and replacement breakdown jobs per day

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 4: Auto amounts — `outsourceTierAmount` / `replacementTierAmount`

**Files:**
- Modify: `src/lib/earningsLedger/types.ts` (`AutoAmounts`)
- Modify: `src/server/timesheet/autoIncentives.ts`
- Modify: `src/server/timesheet/autoIncentives.test.ts`
- Modify: `src/server/timesheet/ledgerMonth.ts`
- Modify fixtures: `src/server/timesheet/pulse.test.ts:22`, `src/components/incentives/time-record/ledger.helpers.test.ts:20-28`

- [x] **Step 1: Write the failing tests**

In `src/server/timesheet/autoIncentives.test.ts`, inside `describe('computeAutoIncentives', …)`, add:

```ts
  it('Outsource Jobs Tier: flat $ from the month’s towing-vendor reports, RECOVERY only', () => {
    const days = [
      day({ date: '2026-09-01', breakdownJobs: 3, outsourceJobs: 2 }),
      day({ date: '2026-09-02', breakdownJobs: 1, outsourceJobs: 1 }),
    ];
    const out = computeAutoIncentives(days, NO_TRIPS, { ...extras(), month: '2026-09' });
    expect(out.recovery.outsourceTierAmount).toBe(8); // 3 jobs → ≤30 → $8
    expect(out.detailing.outsourceTierAmount).toBe(0);
  });

  it('Outsource Jobs Tier steps down as the month’s count grows', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => day({ date: `2026-09-${String((i % 28) + 1).padStart(2, '0')}`, outsourceJobs: 1 }));
    expect(computeAutoIncentives(many(35), NO_TRIPS, { ...extras(), month: '2026-09' }).recovery.outsourceTierAmount).toBe(4);
    expect(computeAutoIncentives(many(45), NO_TRIPS, { ...extras(), month: '2026-09' }).recovery.outsourceTierAmount).toBe(2);
  });

  it('Replacement Issued Tier: flat $ from the month’s replacement_needed reports, RECOVERY only', () => {
    const days = [day({ replacementJobs: 4 }), day({ date: '2026-09-04', replacementJobs: 2 })];
    const out = computeAutoIncentives(days, NO_TRIPS, { ...extras(), month: '2026-09' });
    expect(out.recovery.replacementTierAmount).toBe(48); // 6 units → ≤60 → $48
    expect(out.detailing.replacementTierAmount).toBe(0);
  });

  it('tiers pay $0 for months before 2026-01 and when nothing was counted', () => {
    const days = [day({ outsourceJobs: 5, replacementJobs: 5 })];
    const old = computeAutoIncentives(days, NO_TRIPS, { ...extras(), month: '2025-12' });
    expect(old.recovery.outsourceTierAmount).toBe(0);
    expect(old.recovery.replacementTierAmount).toBe(0);
    const none = computeAutoIncentives([day({})], NO_TRIPS, { ...extras(), month: '2026-09' });
    expect(none.recovery.outsourceTierAmount).toBe(0);
    expect(none.recovery.replacementTierAmount).toBe(0);
  });
```

Add this helper next to `NO_TRIPS` at the top of the file:

```ts
const extras = () => ({ recoveryRosterAmount: 0, deductions: { detailing: 0, recovery: 0 }, month: '2026-09' });
```

Then update the existing `autoGross / autoNet` test so the literal carries the new fields and the expectations include them:

```ts
    const a = {
      otTripAmount: 12, detailingAmount: 4, dailyWdAmount: 10, saturdayAmount: 0, kpiAmount: 0,
      breakdownRosterAmount: 30, outsourceTierAmount: 8, replacementTierAmount: 48, deductionsAmount: 5,
    };
    expect(autoGross(a)).toBe(112);
    expect(autoNet(a)).toBe(107);
    expect(autoNet({ ...a, deductionsAmount: 999 })).toBe(0);
```

Every other call to `computeAutoIncentives` in this file that passes an extras object must also carry `month: '2026-09'` (search for `recoveryRosterAmount:` in the test file and add `month` to each literal). Calls that omit extras entirely stay as they are.

- [x] **Step 2: Run the tests to confirm they fail**

Run: `npx vitest run src/server/timesheet/autoIncentives.test.ts`
Expected: FAIL — type/undefined errors on `outsourceTierAmount`, `autoGross` expecting 112 but getting 56.

- [x] **Step 3: Extend `AutoAmounts`**

In `src/lib/earningsLedger/types.ts`, inside `export interface AutoAmounts`, after `breakdownRosterAmount: number;` add:

```ts
  /** RECOVERY only: flat Outsource Jobs Tier for the month (towing-vendor reports). 0 for DETAILING. */
  outsourceTierAmount: number;
  /** RECOVERY only: flat Replacement Issued Tier for the month (replacement_needed reports). 0 for DETAILING. */
  replacementTierAmount: number;
```

- [x] **Step 4: Implement in `autoIncentives.ts`**

Add to the imports:

```ts
import { outsourceTierAmount, replacementTierAmount } from '@/lib/earningsLedger/tiers';
```

Extend `AutoIncentiveExtras`:

```ts
export interface AutoIncentiveExtras {
  /** Σ roster duty allowance (+ roster adjustments) for the month — RECOVERY only. */
  recoveryRosterAmount: number;
  /** Σ deductions attached to each category's lines (positive $). */
  deductions: { detailing: number; recovery: number };
  /** Payroll month yyyy-mm — gates the Recovery tier incentives (effective 2026-01). */
  month: string;
}

const NO_EXTRAS: AutoIncentiveExtras = {
  recoveryRosterAmount: 0,
  deductions: { detailing: 0, recovery: 0 },
  month: '',
};
```

(An empty month compares below `'2026-01'`, so the default pays no tier — callers that want tiers must pass the month; `loadLedgerMonth` does.)

In `computeForCategory`, after `const monthJobs = …` add:

```ts
  const outsourceCount = days.reduce((s, d) => s + (d.outsourceJobs ?? 0), 0);
  const replacementCount = days.reduce((s, d) => s + (d.replacementJobs ?? 0), 0);
  const isRecovery = cat === 'RECOVERY';
```

and in the returned object, after `breakdownRosterAmount: …,` add:

```ts
    outsourceTierAmount: isRecovery ? outsourceTierAmount(outsourceCount, extras.month) : 0,
    replacementTierAmount: isRecovery ? replacementTierAmount(replacementCount, extras.month) : 0,
```

Update `autoGross`:

```ts
export function autoGross(a: AutoAmounts): number {
  return round2(
    a.otTripAmount +
      a.detailingAmount +
      a.dailyWdAmount +
      a.saturdayAmount +
      a.kpiAmount +
      a.breakdownRosterAmount +
      a.outsourceTierAmount +
      a.replacementTierAmount,
  );
}
```

Update the header comment block: after the `Breakdown incentives` line add

```
 *   Outsource Jobs Tier     — RECOVERY only: flat $8 / $4 / $2 by the month's count of
 *                             breakdown reports with a towing vendor (≤30 / 31–40 / >40)
 *   Replacement Issued Tier — RECOVERY only: flat $48 / $42 / $36 / $32 by the month's
 *                             replacement_needed reports (≤60 / 61–65 / 66–75 / >75)
```

- [x] **Step 5: Pass the month from `ledgerMonth.ts`**

In `loadLedgerMonth`, change the extras literal to:

```ts
  const split = computeAutoIncentives(timesheet.days, otTrips, {
    recoveryRosterAmount: round2(timesheet.totals.rosterDuty + timesheet.rosterAdjustments),
    deductions: timesheet.deductionsByCategory,
    month,
  });
```

- [x] **Step 6: Fix the two remaining `AutoAmounts` fixtures**

`src/server/timesheet/pulse.test.ts` line ≈22: add `outsourceTierAmount: 0, replacementTierAmount: 0,` after `kpiAmount: 0,`.

`src/components/incentives/time-record/ledger.helpers.test.ts` `amounts()` factory: add `outsourceTierAmount: 0,` and `replacementTierAmount: 0,` after `breakdownRosterAmount: 85,`.

- [x] **Step 7: Run tests and typecheck**

Run: `npx tsc --noEmit && npx vitest run src/server/timesheet src/components/incentives src/lib/earningsLedger`
Expected: PASS.

- [x] **Step 8: Commit**

```bash
git add src/lib/earningsLedger/types.ts src/server/timesheet/autoIncentives.ts src/server/timesheet/autoIncentives.test.ts src/server/timesheet/ledgerMonth.ts src/server/timesheet/pulse.test.ts src/components/incentives/time-record/ledger.helpers.test.ts
git commit -m "feat(incentives): auto-fill Outsource Jobs and Replacement Issued tiers (RECOVERY)

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 5: UI mapping + "Why this amount" (`ledger.helpers.ts`)

**Files:**
- Modify: `src/components/incentives/time-record/ledger.helpers.ts`
- Modify: `src/components/incentives/time-record/ledger.helpers.test.ts`

- [x] **Step 1: Write the failing tests**

In `ledger.helpers.test.ts`, inside `describe('AUTO amount mapping', …)`:

```ts
  it('maps the Recovery tier labels and leaves look-alike catalogue labels alone', () => {
    expect(autoKeyFor('Outsource Jobs Tier')).toBe('outsource');
    expect(autoKeyFor('Replacement Issued Tier')).toBe('replacement');
    expect(autoKeyFor('Replacement Vehicle Handover')).toBeNull();
    expect(autoKeyFor('Outsourced Cleaning')).toBeNull();
  });

  it('tier rows auto-fill from their AutoAmounts fields', () => {
    const a = amounts({ outsourceTierAmount: 8, replacementTierAmount: 48 });
    expect(autoGross('Outsource Jobs Tier', a)).toBe(8);
    expect(autoGross('Replacement Issued Tier', a)).toBe(48);
    expect(autoCell('Outsource Jobs Tier', a)).toEqual({ gross: 8, deduction: 0, net: 8 });
    expect(autoGross('Outsource Jobs Tier', amounts())).toBeNull();
  });
```

Find the existing `describe` that tests `whyAmount` (search `whyAmount(` in the file) and add inside it:

```ts
  it('Outsource Jobs Tier explains the band and lists towing days with refs', () => {
    const days = [
      day({ date: '2026-09-01', breakdownJobs: 2, outsourceJobs: 2, jobRefs: ['CRSR-1', 'CRSR-2'] }),
      day({ date: '2026-09-02', breakdownJobs: 1, outsourceJobs: 0 }),
      day({ date: '2026-09-03', breakdownJobs: 1, outsourceJobs: 1, jobRefs: ['CRSR-3'] }),
    ];
    const why = whyAmount('Outsource Jobs Tier', 'RECOVERY', days);
    expect(why?.rule).toContain('3 outsource jobs so far');
    expect(why?.rule).toContain('≤ 30 → $8 · 31–40 → $4 · > 40 → $2');
    expect(why?.rows.map((r) => [r.date, r.label, r.amount])).toEqual([
      ['2026-09-01', '2 outsource jobs · CRSR-1, CRSR-2', null],
      ['2026-09-03', '1 outsource job · CRSR-3', null],
    ]);
  });

  it('Replacement Issued Tier explains the band and lists replacement days', () => {
    const days = [day({ date: '2026-09-05', replacementJobs: 3, jobRefs: ['CRSR-9'] })];
    const why = whyAmount('Replacement Issued Tier', 'RECOVERY', days);
    expect(why?.rule).toContain('3 replacements so far');
    expect(why?.rule).toContain('≤ 60 → $48 · 61–65 → $42 · 66–75 → $36 · > 75 → $32');
    expect(why?.rows).toEqual([{ date: '2026-09-05', label: '3 replacements · CRSR-9', amount: null }]);
  });
```

- [x] **Step 2: Run the tests to confirm they fail**

Run: `npx vitest run src/components/incentives/time-record/ledger.helpers.test.ts`
Expected: FAIL — `autoKeyFor('Outsource Jobs Tier')` returns null, `whyAmount` returns null.

- [x] **Step 3: Implement the mapping**

In `ledger.helpers.ts`:

Add import:

```ts
import { OUTSOURCE_TIERS, REPLACEMENT_TIERS, describeTiers } from '@/lib/earningsLedger/tiers';
```

Extend the key union:

```ts
export type AutoKey = 'breakdown' | 'otTrip' | 'detailing' | 'dailyWd' | 'saturday' | 'kpi' | 'outsource' | 'replacement';
```

Add to `AUTO_KEY_MATCHERS` (after the `['kpi', 'kpi'],` entry; specific two-word needles so "Replacement Vehicle Handover"-style labels never auto-fill):

```ts
  ['outsource job', 'outsource'],
  ['replacement issued', 'replacement'],
```

Add to `AUTO_FIELD`:

```ts
  outsource: 'outsourceTierAmount',
  replacement: 'replacementTierAmount',
```

`ROW_DEDUCTION_KIND` is unchanged — the tier rows are month-level like KPI, so their deductions stay on the footer.

- [x] **Step 4: Implement the why-builders**

Add these helpers above `WHY_BUILDERS`:

```ts
function countRows(
  days: readonly TimesheetDay[],
  pick: (d: TimesheetDay) => number,
  noun: string,
): EvidenceRow[] {
  return days.flatMap((d) => {
    const n = pick(d);
    return n === 0 ? [] : [{ date: d.date, label: `${plural(n, noun)}${refsSuffix(d.jobRefs)}`, amount: null }];
  });
}

const outsourceOf = (d: TimesheetDay): number => d.outsourceJobs ?? 0;
const replacementOf = (d: TimesheetDay): number => d.replacementJobs ?? 0;
```

Add two entries to `WHY_BUILDERS`:

```ts
  outsource: (days) => {
    const total = days.reduce((s, d) => s + outsourceOf(d), 0);
    return {
      rule: `Flat monthly amount by this SRT's breakdown reports with a towing vendor (${total} outsource jobs so far): ${describeTiers(OUTSOURCE_TIERS)}. Recovery only, from Jan 2026.`,
      rows: countRows(days, outsourceOf, 'outsource job'),
    };
  },
  replacement: (days) => {
    const total = days.reduce((s, d) => s + replacementOf(d), 0);
    return {
      rule: `Flat monthly amount by this SRT's breakdown reports with a replacement vehicle issued (${total} replacements so far): ${describeTiers(REPLACEMENT_TIERS)}. Recovery only, from Jan 2026.`,
      rows: countRows(days, replacementOf, 'replacement'),
    };
  },
```

Note `plural(3, 'replacement')` → `3 replacements` and `plural(1, 'outsource job')` → `1 outsource job`, matching the tests.

- [x] **Step 5: Run tests, typecheck, lint**

Run: `npx tsc --noEmit && npm run lint && npx vitest run src/components/incentives`
Expected: PASS.

- [x] **Step 6: Commit**

```bash
git add src/components/incentives/time-record/ledger.helpers.ts src/components/incentives/time-record/ledger.helpers.test.ts
git commit -m "feat(incentives): show Recovery tier rows as AUTO with tier evidence

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 6: Catalogue seed script

**Files:**
- Create: `scripts/seed-incentive-type-recovery-tiers.ts`

Pattern copied from `scripts/seed-incentive-type-breakdown.ts`; inserts after "Breakdown incentives" instead of at seq 1.

- [x] **Step 1: Write the script**

```ts
/**
 * Idempotent seed: add the two Recovery tier incentive types the Earnings
 * Ledger auto-fills (IncentiveViewTable → outsourceTierAmount /
 * replacementTierAmount) to the RECOVERY catalogue.
 *
 *   "Outsource Jobs Tier"      — flat $8/$4/$2 by towing-vendor reports per month
 *   "Replacement Issued Tier"  — flat $48/$42/$36/$32 by replacement_needed reports
 *
 * Each label is inserted right after "Breakdown incentives" (or at the end of
 * the RECOVERY list when that row is absent), shifting later rows down one.
 * Present (active or not) → left untouched, reported.
 *
 * Run:  npx tsx scripts/seed-incentive-type-recovery-tiers.ts
 * Safe to re-run: every step is guarded; nothing is deleted or overwritten.
 * Spec: docs/superpowers/specs/2026-09-14-recovery-tier-incentives-design.md
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import sql from 'mssql';
import { getPool } from '../src/lib/db';

const TABLE = 'fc_timesheet_incentive_types';
const CATEGORY = 'RECOVERY';
const ANCHOR = 'Breakdown incentives';
const LABELS = ['Outsource Jobs Tier', 'Replacement Issued Tier'] as const;

async function main() {
  const pool = await getPool();

  const schema = await pool.request().query(`
    SELECT
      CASE WHEN OBJECT_ID('${TABLE}', 'U') IS NULL THEN 0 ELSE 1 END AS hasTable,
      CASE WHEN EXISTS (
        SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('${TABLE}') AND name = 'category'
      ) THEN 1 ELSE 0 END AS hasCategory
  `);
  const { hasTable, hasCategory } = schema.recordset[0] as { hasTable: number; hasCategory: number };
  if (!hasTable) throw new Error(`${TABLE} does not exist — run scripts/add-incentive-timesheet-tables.ts first`);
  if (!hasCategory) throw new Error(`${TABLE}.category is missing — run scripts/add-incentive-types-category.ts first`);

  for (const label of LABELS) {
    const existing = await pool
      .request()
      .input('cat', sql.NVarChar(20), CATEGORY)
      .input('label', sql.NVarChar(100), label)
      .query(`SELECT id, seq, active FROM ${TABLE} WHERE category = @cat AND label = @label`);

    if (existing.recordset.length > 0) {
      const row = existing.recordset[0] as { id: number; seq: number; active: boolean };
      console.log(
        `[seed] "${label}" already present (id ${row.id}, seq ${row.seq}${row.active ? '' : ', INACTIVE — re-enable it in Settings → Incentive types'})`,
      );
      continue;
    }

    // Insert after the anchor row (or after the last RECOVERY row).
    const anchor = await pool
      .request()
      .input('cat', sql.NVarChar(20), CATEGORY)
      .input('anchor', sql.NVarChar(100), ANCHOR)
      .query(`
        SELECT COALESCE(
          (SELECT MAX(seq) FROM ${TABLE} WHERE category = @cat AND label IN (@anchor, 'Outsource Jobs Tier')),
          (SELECT MAX(seq) FROM ${TABLE} WHERE category = @cat),
          0
        ) AS afterSeq
      `);
    const afterSeq = Number((anchor.recordset[0] as { afterSeq: number }).afterSeq);
    const newSeq = afterSeq + 1;

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx)
        .input('cat', sql.NVarChar(20), CATEGORY)
        .input('seq', sql.Int, newSeq)
        .query(`UPDATE ${TABLE} SET seq = seq + 1, updated_at = GETDATE() WHERE category = @cat AND seq >= @seq`);
      await new sql.Request(tx)
        .input('cat', sql.NVarChar(20), CATEGORY)
        .input('label', sql.NVarChar(100), label)
        .input('seq', sql.Int, newSeq)
        .query(`INSERT INTO ${TABLE} (category, label, seq, active) VALUES (@cat, @label, @seq, 1)`);
      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }
    console.log(`[seed] inserted "${label}" as ${CATEGORY} seq ${newSeq}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[seed] failed:', err);
    process.exit(1);
  });
```

(The `label IN (@anchor, 'Outsource Jobs Tier')` anchor means the second label lands right after the first one, so the order is Breakdown incentives → Outsource Jobs Tier → Replacement Issued Tier.)

- [x] **Step 2: Typecheck the script**

Run: `npx tsc --noEmit`
Expected: no errors (the repo tsconfig already covers `scripts/`, the same way the existing seed scripts are checked).

- [x] **Step 3: Run against dev (GBWH03V — `.env.local`)**

Run: `npx tsx scripts/seed-incentive-type-recovery-tiers.ts`
Expected output (first run):

```
[seed] inserted "Outsource Jobs Tier" as RECOVERY seq N
[seed] inserted "Replacement Issued Tier" as RECOVERY seq N+1
```

Run again: both lines say `already present`.

Do **not** run against PROD (CRMDB01V) — record it as a go-live step instead (Task 8).

- [x] **Step 4: Commit**

```bash
git add scripts/seed-incentive-type-recovery-tiers.ts
git commit -m "chore(incentives): seed Recovery tier incentive types

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 7: Full verification gate

**Files:** none new.

- [ ] **Step 1: Lint, typecheck, tests**

Run: `npm run lint && npx tsc --noEmit && npm test`
Expected: all green. Fix anything red in the task that introduced it (amend that commit or add a `fix:` commit).

- [ ] **Step 2: Production build**

The PM2 dev server runs from the main checkout and this worktree has its own `.next`, so no stop is needed.

Run: `npm run build`
Expected: build succeeds with no type errors.

- [ ] **Step 3: Manual dev check on one SRT month**

Open `http://localhost:4010/incentives` → Timesheet → pick an SRT with breakdown reports in the current month → RECOVERY table shows "Outsource Jobs Tier" and "Replacement Issued Tier" rows with AUTO amounts; click the amount → popover shows the tier sentence and day rows.

Cross-check the counts with SQL on dev (replace the id/month):

```sql
SELECT
  SUM(CASE WHEN NULLIF(LTRIM(RTRIM(towing_vendor)), '') IS NOT NULL THEN 1 ELSE 0 END) AS outsourceJobs,
  SUM(CASE WHEN replacement_needed = 1 THEN 1 ELSE 0 END) AS replacementJobs
FROM breakdown_reports
WHERE mobile_user_id = '<id>'
  AND CONVERT(varchar(7), COALESCE(activation_date, CAST(submitted_at AS DATE)), 126) = '2026-09';
```

Expected: the popover totals equal these two numbers, and the AUTO amounts equal `outsourceTierAmount` / `replacementTierAmount` for them.

- [ ] **Step 4: Code review pass**

Dispatch `code-reviewer` (and `typescript-reviewer`) on `git diff main...HEAD`. Address CRITICAL/HIGH findings with fix commits.

---

### Task 8: Docs + memory

**Files:**
- Modify: `docs/superpowers/specs/2026-09-14-recovery-tier-incentives-design.md` (only if implementation deviated)
- Memory: `~/.claude/projects/-Users-eliyazar-Documents-MX-Project-fleetops-command-center/memory/module-f-claims-billing-incentives.md`

- [ ] **Step 1: Append to the Module F memory file**

Add a paragraph:

```
**Recovery tier incentives (2026-09-14, spec docs/superpowers/specs/2026-09-14-recovery-tier-incentives-design.md):** two flat per-SRT-per-month RECOVERY rows — "Outsource Jobs Tier" ($8 ≤30 / $4 31–40 / $2 >40 towing-vendor breakdown reports) and "Replacement Issued Tier" ($48 ≤60 / $42 61–65 / $36 66–75 / $32 >75 replacement_needed reports); effective 2026-01; rates are constants in src/lib/earningsLedger/tiers.ts; counts are per-day fields outsourceJobs/replacementJobs on TimesheetDay. Incentive-row CRUD moved to src/server/timesheet/incentiveRows.ts. Dev: `scripts/seed-incentive-type-recovery-tiers.ts` run. PROD go-live: run the same script.
```

- [ ] **Step 2: Add the PROD step to the pending-items memory**

In `fleetops-pending-items.md`, add a bullet: `PROD: run scripts/seed-incentive-type-recovery-tiers.ts (Recovery tier incentive types) — dev done 2026-09-14.`

- [ ] **Step 3: Final commit (if the spec changed)**

```bash
git add docs/superpowers/specs/2026-09-14-recovery-tier-incentives-design.md
git commit -m "docs(incentives): align recovery tier spec with implementation

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

Do not push or merge — the user decides (uat first, then origin, per push-remotes memory).
