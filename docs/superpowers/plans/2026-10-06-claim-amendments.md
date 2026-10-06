# Claim Amendments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a CCR (mobile) or CCE (web) amend a filed detailing claim with a mandatory reason, keep the full revision chain, and make the Command Center card, Incentives day receipt, month grid and Excel all read one effective set of reports.

**Architecture:** `detailing_reports` becomes an append-only ledger: an amendment inserts a new row that `supersedes_report_id` the old one and stamps `superseded_at` on the old row. Every reader filters on `superseded_at IS NULL` through one shared predicate. `fc_runner_submissions` turns into a projection recomputed inside the same transaction; an amendment landing on an APPROVED claim writes a PENDING delta row instead of touching approved money.

**Tech Stack:** Next.js 16 App Router, React 19, TanStack Query, `mssql` (raw SQL, parameterised), zod, vitest. Spec: `docs/superpowers/specs/2026-10-06-claim-amendments-design.md`.

**Conventions you must keep (from AGENTS.md):** money `DECIMAL(12,2)` SGD; SGT wall time via `GETDATE()`; reads via `getReadPool()`, writes via `getPool()`; every SQL value parameterised; identifiers only from constants; `console.error` on swallowed side-effect failures; no drive-by refactors.

**Spec deviation (decided while planning):** `fc_runner_submissions` has a unique index on `(job_id, mobile_user_id)`, so a REJECTED claim cannot get a second PENDING row. An amendment on a REJECTED claim flips the same row back to `PENDING` with recomputed totals and clears `rejection_reason` / `approved_by`; the old rejection stays in `fc_audit_log`.

**Worktree:** `/Users/eliyazar/Documents/MX Project/fleetops-claim-amendments` on branch `feat/claim-amendments`. Run every command from there. `.env.local` is present. Never run a migration against UAT/PROD without the user's explicit sign-off.

---

## File map

| File | Responsibility |
|---|---|
| `scripts/add-claim-amendments.ts` | Idempotent migration: new columns, index, deltas table, `visit_seq` backfill. |
| `src/server/detailing/effectiveReports.ts` | The one place the "effective report" predicate is written. |
| `src/server/claims/tiers.ts` | `sumTiers` moved out of the mobile route so the projection can reuse it. |
| `src/server/claims/projectRunnerClaim.ts` | `computeClaimTotals` + `projectRunnerClaim` (status rules, deltas). |
| `src/server/detailing/amendReport.ts` | `amendDetailingReport`: transaction that inserts the revision, stamps the old row, reprojects, audits. |
| `src/app/api/mobile/detailing-reports/[id]/amend/route.ts` | Mobile amend endpoint (mobile JWT). |
| `src/app/api/detailing/reports/[id]/amend/route.ts` | Web amend endpoint (`incentives:ccr-amend`). |
| `src/app/api/runner/submissions/deltas/[id]/{approve,reject}/route.ts` | Delta approval. |
| `src/server/timesheet/daySubmissions.ts` | Receipt reads effective rows, amendment chain, deltas, visit seq, remarks. |
| `src/lib/earningsLedger/types.ts` | JOB line gains `visitSeq`, `remarks`, `amendments`, `pendingDelta`. |
| `src/components/incentives/time-record/*` | `-NN` labels, amendment sub-rows, delta row with Approve/Reject, job group header. |
| `src/server/timesheet/statement.ts`, `export.ts` | New statement columns. |
| `src/app/api/detailing/[id]/claims/route.ts`, `ClaimAllowanceCard.tsx` | Card shows amended badge + chain, CCE Amend dialog. |
| `src/server/mobile/detailingCard.ts`, `src/lib/mobile/types.ts`, `api/mobile/assignments/route.ts` | Card carries `effectiveReport` per visit. |
| `src/app/m/(app)/assignments/detailing/_components/AmendClaimSheet.tsx`, `page.tsx` | Mobile Amend claim flow. |
| `src/server/detailing/autoClaim.ts` | One auto row per visit, own date, `visit_seq`. |
| `src/app/api/mobile/detailing-reports/route.ts` | Stores `visit_seq`; stops deleting the failed-visit claim; uses shared totals. |

---

## Task 1: Migration script

**Files:**
- Create: `scripts/add-claim-amendments.ts`

- [ ] **Step 1: Write the script**

```ts
/**
 * Idempotent migration for claim amendments (spec 2026-10-06):
 *   detailing_reports        + visit_seq, supersedes_report_id, superseded_at,
 *                              change_reason, amended_by, amended_via
 *                            + filtered index on the effective rows
 *   fc_runner_submissions    + derived_from_report_ids, projected_at, amendment_count
 *   fc_runner_submission_deltas (new) — PENDING top-ups on APPROVED claims
 *
 * --backfill fills visit_seq for existing rows: the n-th report a CCR filed on
 * a job (by submitted_at) gets the n-th of that CCR's workshop pairs; rows
 * with no pairs get a running number. Safe to re-run: only NULLs are touched.
 *
 * Run: npx tsx scripts/add-claim-amendments.ts [--backfill]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });
import { getPool } from '../src/lib/db';

async function main() {
  const pool = await getPool();

  await pool.request().query(`
    IF COL_LENGTH('detailing_reports', 'visit_seq') IS NULL
      ALTER TABLE detailing_reports ADD visit_seq INT NULL;
    IF COL_LENGTH('detailing_reports', 'supersedes_report_id') IS NULL
      ALTER TABLE detailing_reports ADD supersedes_report_id NVARCHAR(100) NULL;
    IF COL_LENGTH('detailing_reports', 'superseded_at') IS NULL
      ALTER TABLE detailing_reports ADD superseded_at DATETIME NULL;
    IF COL_LENGTH('detailing_reports', 'change_reason') IS NULL
      ALTER TABLE detailing_reports ADD change_reason NVARCHAR(500) NULL;
    IF COL_LENGTH('detailing_reports', 'amended_by') IS NULL
      ALTER TABLE detailing_reports ADD amended_by NVARCHAR(255) NULL;
    IF COL_LENGTH('detailing_reports', 'amended_via') IS NULL
      ALTER TABLE detailing_reports ADD amended_via VARCHAR(10) NULL;
  `);
  console.log('[migrate] detailing_reports amendment columns ensured');

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_dr_effective' AND object_id = OBJECT_ID('detailing_reports'))
      CREATE INDEX ix_dr_effective ON detailing_reports (mobile_user_id, detail_date)
        WHERE superseded_at IS NULL;
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'ix_dr_supersedes' AND object_id = OBJECT_ID('detailing_reports'))
      CREATE INDEX ix_dr_supersedes ON detailing_reports (supersedes_report_id)
        WHERE supersedes_report_id IS NOT NULL;
  `);
  console.log('[migrate] detailing_reports indexes ensured');

  await pool.request().query(`
    IF COL_LENGTH('fc_runner_submissions', 'derived_from_report_ids') IS NULL
      ALTER TABLE fc_runner_submissions ADD derived_from_report_ids NVARCHAR(400) NULL;
    IF COL_LENGTH('fc_runner_submissions', 'projected_at') IS NULL
      ALTER TABLE fc_runner_submissions ADD projected_at DATETIME NULL;
    IF COL_LENGTH('fc_runner_submissions', 'amendment_count') IS NULL
      ALTER TABLE fc_runner_submissions ADD amendment_count INT NOT NULL CONSTRAINT DF_rs_amendment_count DEFAULT 0;
  `);
  console.log('[migrate] fc_runner_submissions projection columns ensured');

  await pool.request().query(`
    IF OBJECT_ID('fc_runner_submission_deltas', 'U') IS NULL
    BEGIN
      CREATE TABLE fc_runner_submission_deltas (
        id INT IDENTITY(1,1) PRIMARY KEY,
        submission_id INT NOT NULL,
        report_id NVARCHAR(100) NOT NULL,
        details_delta INT NOT NULL,
        amount_delta DECIMAL(12,2) NOT NULL,
        reason NVARCHAR(500) NOT NULL,
        approval_status VARCHAR(10) NOT NULL CONSTRAINT DF_rsd_status DEFAULT 'PENDING',
        approved_by INT NULL,
        approved_at DATETIME NULL,
        rejection_reason NVARCHAR(500) NULL,
        created_at DATETIME NOT NULL CONSTRAINT DF_rsd_created DEFAULT GETDATE(),
        CONSTRAINT FK_rsd_submission FOREIGN KEY (submission_id) REFERENCES fc_runner_submissions(id),
        CONSTRAINT CK_rsd_status CHECK (approval_status IN ('PENDING','APPROVED','REJECTED'))
      );
      CREATE INDEX ix_rsd_submission ON fc_runner_submission_deltas (submission_id, approval_status);
      CREATE INDEX ix_rsd_report ON fc_runner_submission_deltas (report_id);
      PRINT 'fc_runner_submission_deltas created';
    END
  `);
  console.log('[migrate] fc_runner_submission_deltas ensured');

  if (process.argv.includes('--backfill')) {
    // n-th report by this CCR on this job (submitted_at order) → n-th pair seq
    // of this CCR on the job (workshop_scopes JSON, seq or array position).
    const r = await pool.request().query(`
      ;WITH ranked AS (
        SELECT dr.id, dr.detailing_job_id, dr.mobile_user_id,
               ROW_NUMBER() OVER (PARTITION BY dr.detailing_job_id, dr.mobile_user_id ORDER BY dr.submitted_at, dr.id) AS n
        FROM detailing_reports dr
        WHERE dr.visit_seq IS NULL AND dr.detailing_job_id IS NOT NULL
      ),
      pairs AS (
        SELECT j.id AS job_id,
               LOWER(LTRIM(RTRIM(COALESCE(p.ccrEmail, '')))) AS ccr_email,
               COALESCE(p.seq, p.[key] + 1) AS seq,
               ROW_NUMBER() OVER (PARTITION BY j.id, LOWER(LTRIM(RTRIM(COALESCE(p.ccrEmail, '')))) ORDER BY COALESCE(p.seq, p.[key] + 1)) AS n
        FROM fc_detailing_jobs j
        CROSS APPLY OPENJSON(j.workshop_scopes) WITH (seq INT '$.seq', ccrEmail NVARCHAR(255) '$.ccrEmail', [key] INT '$.key') p
        WHERE ISJSON(j.workshop_scopes) = 1
      )
      UPDATE dr SET visit_seq = COALESCE(pr.seq, ranked.n)
      FROM detailing_reports dr
      JOIN ranked ON ranked.id = dr.id
      LEFT JOIN mobile_users mu ON mu.id = dr.mobile_user_id
      LEFT JOIN pairs pr ON pr.job_id = ranked.detailing_job_id
                        AND pr.ccr_email = LOWER(LTRIM(RTRIM(COALESCE(mu.email, ''))))
                        AND pr.n = ranked.n
    `);
    console.log(`[migrate] visit_seq backfilled on ${r.rowsAffected[0]} rows`);
  }
}
main().then(() => process.exit(0)).catch((e) => { console.error('[migrate] failed:', e); process.exit(1); });
```

Note on `OPENJSON ... [key]`: SQL Server's `OPENJSON` with a `WITH` clause does not expose the array index as `key`; if the `$.key` path returns NULL for every row (it will, pairs have no `key` property), the `COALESCE(p.seq, ...)` falls back correctly because `withPairSeqs` has already persisted `seq` on every pair touched since 2026-08. Leave the expression as written; it is harmless and documents intent.

- [ ] **Step 2: Run against the dev DB (GBWH03V, shared with UAT)**

Run: `npx tsx scripts/add-claim-amendments.ts --backfill`
Expected: four `[migrate] ... ensured` lines and `visit_seq backfilled on N rows`. Re-run once; expected `backfilled on 0 rows`.

- [ ] **Step 3: Commit**

```bash
git add scripts/add-claim-amendments.ts
git commit -m "feat(claims): migration for detailing report amendments and claim deltas"
```

---

## Task 2: Effective-report predicate

**Files:**
- Create: `src/server/detailing/effectiveReports.ts`
- Test: `src/server/detailing/effectiveReports.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { effectiveReportPredicate, EFFECTIVE_REPORT_SQL } from './effectiveReports';

describe('effectiveReportPredicate', () => {
  it('defaults to the dr alias', () => {
    expect(EFFECTIVE_REPORT_SQL).toBe('dr.superseded_at IS NULL');
  });
  it('accepts another alias', () => {
    expect(effectiveReportPredicate('r')).toBe('r.superseded_at IS NULL');
  });
  it('rejects aliases that are not plain identifiers', () => {
    expect(() => effectiveReportPredicate('dr; DROP')).toThrow(/alias/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/detailing/effectiveReports.test.ts`
Expected: FAIL, cannot find module `./effectiveReports`.

- [ ] **Step 3: Write the module**

```ts
/**
 * "Effective" detailing reports are the rows nobody has amended. An amendment
 * inserts a new row pointing at the old one (supersedes_report_id) and stamps
 * superseded_at on the old row, so the live set is simply the unstamped rows.
 *
 * Every reader of detailing_reports money (day receipt, month grid, auto
 * incentives, claim projection, auto-claim guard) must use this predicate
 * instead of spelling it out, so the rule lives in exactly one place.
 */
const ALIAS = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function effectiveReportPredicate(alias = 'dr'): string {
  if (!ALIAS.test(alias)) throw new Error(`effectiveReportPredicate: bad alias "${alias}"`);
  return `${alias}.superseded_at IS NULL`;
}

export const EFFECTIVE_REPORT_SQL = effectiveReportPredicate('dr');
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/server/detailing/effectiveReports.test.ts`
Expected: 3 passed.

- [ ] **Step 5: Commit**

```bash
git add src/server/detailing/effectiveReports.ts src/server/detailing/effectiveReports.test.ts
git commit -m "feat(claims): shared effective-report predicate"
```

---

## Task 3: Move `sumTiers` to a shared module

**Files:**
- Create: `src/server/claims/tiers.ts`
- Modify: `src/app/api/mobile/detailing-reports/route.ts` (remove the local `sumTiers`, import it)
- Test: `src/server/claims/tiers.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { sumTiers } from './tiers';

const RATES = { major_tier_1: 12, major_tier_2: 25, major_tier_srt: 32, major_tier_3: 40 };

describe('sumTiers', () => {
  it('returns zero for empty input', () => {
    expect(sumTiers(null, RATES)).toEqual({ amount: 0, label: null });
    expect(sumTiers('', RATES)).toEqual({ amount: 0, label: null });
  });
  it('maps a single tier to its rate and slug', () => {
    expect(sumTiers('25', RATES)).toEqual({ amount: 25, label: 'TIER_2' });
  });
  it('sums several tiers and joins the labels', () => {
    const r = sumTiers('12,25', RATES);
    expect(r.amount).toBe(37);
    expect(r.label).toMatch(/TIER_1/);
    expect(r.label).toMatch(/TIER_2/);
  });
  it('falls back to the sent amount when the rate row is missing', () => {
    expect(sumTiers('32', { major_tier_1: 12 }).amount).toBe(32);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/claims/tiers.test.ts`
Expected: FAIL, cannot find module `./tiers`.

- [ ] **Step 3: Move the function**

Open `src/app/api/mobile/detailing-reports/route.ts`, find `function sumTiers(` (around line 370) and cut the whole function (through its closing brace) into the new file, prefixed with `export`:

```ts
/**
 * Mobile sends majorJobClaim as a CSV of tier amounts ("12", "25", "40",
 * SRT-only "32"). Each amount maps to a fc_runner_rates key; a missing rate
 * row falls back to the sent amount so money is never silently dropped.
 */
export function sumTiers(
  raw: string | null,
  rates: Record<string, number>,
): { amount: number; label: string | null } {
  // ...body exactly as it was in the route (do not edit it)...
}
```

Then in the route add `import { sumTiers } from '@/server/claims/tiers';` next to the other `@/server` imports.

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/server/claims/tiers.test.ts src/app/api/mobile/detailing-reports`
Expected: all pass (the route's existing claim tests still pass because behaviour is unchanged). If the fallback test fails, read the body: it must return the sent amount when `rates[key]` is undefined; adjust the test to the actual behaviour only if the body already does something deliberate and documented.

- [ ] **Step 5: Commit**

```bash
git add src/server/claims/tiers.ts src/server/claims/tiers.test.ts src/app/api/mobile/detailing-reports/route.ts
git commit -m "refactor(claims): share sumTiers between the mobile route and the claim projection"
```

---

## Task 4: Claim projection

**Files:**
- Create: `src/server/claims/projectRunnerClaim.ts`
- Test: `src/server/claims/projectRunnerClaim.test.ts`

The projection recomputes `num_details`, `major_claim_tier`, `major_claim_amount`, `trip_allowance_total`, `derived_from_report_ids`, `amendment_count`, `projected_at` on the one `(job_id, mobile_user_id)` claim row from the CCR's effective, non-failed reports. Overtime and expense columns stay owned by the submit route (they are per filed report, not per detail).

- [ ] **Step 1: Write the failing tests**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeClaimTotals, projectRunnerClaim, type ClaimExecutor } from './projectRunnerClaim';

type Call = { query: string; inputs: Record<string, unknown> };

/** Minimal mssql-shaped executor: routes each query text to a recordset and records calls. */
function makeExecutor(route: (q: string, inputs: Record<string, unknown>) => unknown[]) {
  const calls: Call[] = [];
  const executor: ClaimExecutor = {
    request: () => {
      const inputs: Record<string, unknown> = {};
      const req = {
        input(name: string, _type: unknown, value?: unknown) { inputs[name] = value === undefined ? _type : value; return req; },
        query: async (q: string) => { calls.push({ query: q, inputs }); return { recordset: route(q, inputs), rowsAffected: [1] }; },
      };
      return req as unknown as ReturnType<ClaimExecutor['request']>;
    },
  };
  return { executor, calls };
}

const RATES = [{ key_name: 'per_detail', amount_sgd: 2 }, { key_name: 'major_tier_2', amount_sgd: 25 }];
const isRates = (q: string) => q.includes('FROM fc_runner_rates');
const isEffective = (q: string) => q.includes('FROM detailing_reports') && q.includes('superseded_at IS NULL');
const isClaimLookup = (q: string) => q.includes('FROM fc_runner_submissions');
const updateOf = (calls: Call[]) => calls.find((c) => /UPDATE fc_runner_submissions/.test(c.query));
const deltaInsertOf = (calls: Call[]) => calls.find((c) => /INSERT INTO fc_runner_submission_deltas/.test(c.query));

describe('computeClaimTotals', () => {
  it('sums only effective, non-failed reports and counts amendments', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q) ? RATES
      : isEffective(q) ? [
          { id: 'r2', number_of_detail: 2, major_job_claim: '25', total_trip_allowance: 29, supersedes_report_id: 'r1' },
          { id: 'r3', number_of_detail: 1, major_job_claim: null, total_trip_allowance: 2, supersedes_report_id: null },
        ]
      : [],
    );
    const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
    expect(t).toEqual({
      numDetails: 3, majorAmount: 25, majorTierLabel: 'TIER_2', tripTotal: 31,
      reportIds: ['r2', 'r3'], amendmentCount: 1,
    });
    const q = calls.find((c) => isEffective(c.query))!.query;
    expect(q).toMatch(/failed_at IS NULL/);
    expect(q).toMatch(/auto_claimed = 0/);
  });

  it('falls back to auto rows when no real report exists', async () => {
    const { executor } = makeExecutor((q) =>
      isRates(q) ? RATES
      : isEffective(q) && q.includes('auto_claimed = 0') ? []
      : isEffective(q) ? [{ id: 'a1', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: null }]
      : [],
    );
    const t = await computeClaimTotals(executor, { jobId: 'J1', mobileUserId: 'U1' });
    expect(t.numDetails).toBe(2);
    expect(t.reportIds).toEqual(['a1']);
  });
});

describe('projectRunnerClaim', () => {
  const effective = [{ id: 'r2', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: 'r1' }];

  beforeEach(() => vi.clearAllMocks());

  it('PENDING: updates the claim row in place', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q) ? RATES : isEffective(q) ? effective
      : isClaimLookup(q) ? [{ id: 7, approval_status: 'PENDING', num_details: 1, trip_allowance_total: 2 }] : [],
    );
    const r = await projectRunnerClaim(executor, { jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'customer added a car', reportId: 'r2' });
    expect(r).toEqual({ outcome: 'updated', claimId: 7 });
    expect(updateOf(calls)!.inputs).toMatchObject({ id: 7, num_details: 2, trip_total: 4, amendment_count: 1 });
    expect(updateOf(calls)!.query).toMatch(/approval_status = 'PENDING'/);
    expect(deltaInsertOf(calls)).toBeUndefined();
  });

  it('APPROVED: leaves the row and writes a PENDING delta for the difference', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q) ? RATES : isEffective(q) ? effective
      : isClaimLookup(q) ? [{ id: 7, approval_status: 'APPROVED', num_details: 1, trip_allowance_total: 2 }] : [],
    );
    const r = await projectRunnerClaim(executor, { jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'customer added a car', reportId: 'r2' });
    expect(r).toEqual({ outcome: 'delta', claimId: 7 });
    expect(updateOf(calls)).toBeUndefined();
    expect(deltaInsertOf(calls)!.inputs).toMatchObject({ submission_id: 7, report_id: 'r2', details_delta: 1, amount_delta: 2, reason: 'customer added a car' });
  });

  it('REJECTED: reopens the same row as PENDING with the new totals', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q) ? RATES : isEffective(q) ? effective
      : isClaimLookup(q) ? [{ id: 7, approval_status: 'REJECTED', num_details: 1, trip_allowance_total: 2 }] : [],
    );
    const r = await projectRunnerClaim(executor, { jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'x', reportId: 'r2' });
    expect(r).toEqual({ outcome: 'reopened', claimId: 7 });
    expect(updateOf(calls)!.query).toMatch(/approval_status = 'PENDING'/);
    expect(updateOf(calls)!.query).toMatch(/rejection_reason = NULL/);
  });

  it('no claim row yet: inserts one', async () => {
    const { executor, calls } = makeExecutor((q) =>
      isRates(q) ? RATES : isEffective(q) ? effective : [],
    );
    const r = await projectRunnerClaim(executor, { jobId: 'J1', mobileUserId: 'U1', ccrEmail: 'c@gb.com', reason: 'x', reportId: 'r2' });
    expect(r.outcome).toBe('inserted');
    expect(calls.some((c) => /INSERT INTO fc_runner_submissions/.test(c.query))).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/server/claims/projectRunnerClaim.test.ts`
Expected: FAIL, cannot find module.

- [ ] **Step 3: Write the module**

```ts
import { sql } from '@/lib/db';
import { effectiveReportPredicate } from '@/server/detailing/effectiveReports';
import { sumTiers } from './tiers';

/** Anything with an mssql `request()` — a pool or a `{ request: () => new sql.Request(tx) }` wrapper. */
export interface ClaimExecutor { request(): sql.Request }

export interface ClaimTotals {
  numDetails: number;
  majorAmount: number;
  majorTierLabel: string | null;
  tripTotal: number;
  reportIds: string[];
  amendmentCount: number;
}

type ReportRow = {
  id: string;
  number_of_detail: number | null;
  major_job_claim: string | null;
  total_trip_allowance: number | null;
  supersedes_report_id: string | null;
};

const round2 = (n: number) => Number(n.toFixed(2));

async function loadRates(executor: ClaimExecutor): Promise<Record<string, number>> {
  const rates: Record<string, number> = {};
  const r = await executor.request().query<{ key_name: string; amount_sgd: number }>(
    'SELECT key_name, amount_sgd FROM fc_runner_rates WHERE active = 1',
  );
  for (const row of r.recordset) rates[row.key_name] = Number(row.amount_sgd);
  return rates;
}

async function loadEffective(executor: ClaimExecutor, jobId: string, mobileUserId: string, auto: 0 | 1): Promise<ReportRow[]> {
  const r = await executor
    .request()
    .input('job_id', sql.NVarChar(100), jobId)
    .input('mobile_user_id', sql.NVarChar(100), mobileUserId)
    .input('auto', sql.Bit, auto)
    .query<ReportRow>(`
      SELECT dr.id, dr.number_of_detail, dr.major_job_claim, dr.total_trip_allowance, dr.supersedes_report_id
      FROM detailing_reports dr
      WHERE dr.detailing_job_id = @job_id AND dr.mobile_user_id = @mobile_user_id
        AND dr.auto_claimed = ${auto === 0 ? '0' : '1'}
        AND dr.failed_at IS NULL
        AND ${effectiveReportPredicate('dr')}
      ORDER BY dr.submitted_at, dr.id
    `);
  return r.recordset;
}

/**
 * Totals for the CCR's claim on a job from the effective reports. Real
 * (filed) reports win; auto-claimed visit rows only count while no real
 * report exists (same rule the submit route and autoClaim apply). Failed
 * visits are their own TIER_1 claim and never roll in here.
 */
export async function computeClaimTotals(
  executor: ClaimExecutor,
  args: { jobId: string; mobileUserId: string },
): Promise<ClaimTotals> {
  const [rates, real] = await Promise.all([loadRates(executor), loadEffective(executor, args.jobId, args.mobileUserId, 0)]);
  const rows = real.length > 0 ? real : await loadEffective(executor, args.jobId, args.mobileUserId, 1);

  let numDetails = 0;
  let majorAmount = 0;
  let tripTotal = 0;
  const tierSlugs: string[] = [];
  for (const r of rows) {
    numDetails += Number(r.number_of_detail ?? 0);
    const tier = sumTiers(r.major_job_claim, rates);
    majorAmount += tier.amount;
    if (tier.label) tierSlugs.push(tier.label);
    tripTotal +=
      r.total_trip_allowance != null
        ? Number(r.total_trip_allowance)
        : Number(r.number_of_detail ?? 0) * (rates['per_detail'] ?? 0) + tier.amount;
  }
  return {
    numDetails,
    majorAmount: round2(majorAmount),
    majorTierLabel: tierSlugs.length > 0 ? [...new Set(tierSlugs)].join('+').slice(0, 20) : null,
    tripTotal: round2(tripTotal),
    reportIds: rows.map((r) => r.id),
    amendmentCount: rows.filter((r) => r.supersedes_report_id != null).length,
  };
}

export type ProjectionOutcome =
  | { outcome: 'updated' | 'reopened' | 'inserted' | 'delta'; claimId: number };

/**
 * Re-project the (job, CCR) claim row from the effective reports after an
 * amendment. Must run on the same executor (transaction) as the amendment.
 *
 *   PENDING   → totals rewritten in place
 *   REJECTED  → same row back to PENDING with the new totals (unique index
 *               forbids a second row per job+CCR)
 *   APPROVED  → row untouched; a PENDING delta carries the difference
 */
export async function projectRunnerClaim(
  executor: ClaimExecutor,
  args: { jobId: string; mobileUserId: string; ccrEmail: string; reason: string; reportId: string },
): Promise<ProjectionOutcome> {
  const totals = await computeClaimTotals(executor, args);
  const existing = await executor
    .request()
    .input('job_id', sql.NVarChar(100), args.jobId)
    .input('mobile_user_id', sql.NVarChar(100), args.mobileUserId)
    .query<{ id: number; approval_status: string | null; num_details: number | null; trip_allowance_total: number | null }>(
      `SELECT TOP 1 id, approval_status, num_details, trip_allowance_total
       FROM fc_runner_submissions WHERE job_id = @job_id AND mobile_user_id = @mobile_user_id`,
    );
  const claim = existing.recordset[0];
  const derived = JSON.stringify(totals.reportIds).slice(0, 400);

  if (!claim) {
    const ins = await executor
      .request()
      .input('job_id', sql.NVarChar(100), args.jobId)
      .input('mobile_user_id', sql.NVarChar(100), args.mobileUserId)
      .input('ccr_email', sql.VarChar(255), args.ccrEmail)
      .input('num_details', sql.Int, totals.numDetails)
      .input('major_tier', sql.VarChar(20), totals.majorTierLabel)
      .input('major_amount', sql.Decimal(12, 2), totals.majorAmount > 0 ? totals.majorAmount : null)
      .input('trip_total', sql.Decimal(12, 2), totals.tripTotal)
      .input('derived', sql.NVarChar(400), derived)
      .input('amendment_count', sql.Int, totals.amendmentCount)
      .query<{ id: number }>(`
        INSERT INTO fc_runner_submissions (
          token, job_id, num_details, major_claim_tier, major_claim_amount, trip_allowance_total,
          ccr_email, mobile_user_id, source, veh_expense_declared, rpl_expense_declared,
          approval_status, derived_from_report_ids, projected_at, amendment_count
        )
        OUTPUT INSERTED.id
        VALUES (
          NULL, @job_id, @num_details, @major_tier, @major_amount, @trip_total,
          @ccr_email, @mobile_user_id, 'MOBILE', 0, 0,
          'PENDING', @derived, GETDATE(), @amendment_count
        )
      `);
    return { outcome: 'inserted', claimId: ins.recordset[0].id };
  }

  if (claim.approval_status === 'APPROVED') {
    const detailsDelta = totals.numDetails - Number(claim.num_details ?? 0);
    const amountDelta = round2(totals.tripTotal - Number(claim.trip_allowance_total ?? 0));
    await executor
      .request()
      .input('submission_id', sql.Int, claim.id)
      .input('report_id', sql.NVarChar(100), args.reportId)
      .input('details_delta', sql.Int, detailsDelta)
      .input('amount_delta', sql.Decimal(12, 2), amountDelta)
      .input('reason', sql.NVarChar(500), args.reason)
      .query(`
        INSERT INTO fc_runner_submission_deltas (submission_id, report_id, details_delta, amount_delta, reason, approval_status)
        VALUES (@submission_id, @report_id, @details_delta, @amount_delta, @reason, 'PENDING')
      `);
    await executor
      .request()
      .input('id', sql.Int, claim.id)
      .input('amendment_count', sql.Int, totals.amendmentCount)
      .query('UPDATE fc_runner_submissions SET amendment_count = @amendment_count, projected_at = GETDATE() WHERE id = @id');
    return { outcome: 'delta', claimId: claim.id };
  }

  const reopen = claim.approval_status === 'REJECTED';
  await executor
    .request()
    .input('id', sql.Int, claim.id)
    .input('num_details', sql.Int, totals.numDetails)
    .input('major_tier', sql.VarChar(20), totals.majorTierLabel)
    .input('major_amount', sql.Decimal(12, 2), totals.majorAmount > 0 ? totals.majorAmount : null)
    .input('trip_total', sql.Decimal(12, 2), totals.tripTotal)
    .input('ccr_email', sql.VarChar(255), args.ccrEmail)
    .input('derived', sql.NVarChar(400), derived)
    .input('amendment_count', sql.Int, totals.amendmentCount)
    .query(`
      UPDATE fc_runner_submissions
      SET num_details = @num_details,
          major_claim_tier = @major_tier,
          major_claim_amount = @major_amount,
          trip_allowance_total = @trip_total,
          ccr_email = @ccr_email,
          derived_from_report_ids = @derived,
          amendment_count = @amendment_count,
          projected_at = GETDATE(),
          approval_status = 'PENDING'${reopen ? ', approved_by = NULL, approved_at = NULL, rejection_reason = NULL' : ''}
      WHERE id = @id
    `);
  return { outcome: reopen ? 'reopened' : 'updated', claimId: claim.id };
}
```

Note: the test's `amendment_count` update for the APPROVED path is a separate statement so the delta test can assert "no UPDATE touching totals"; the test's `updateOf` matcher only looks for `UPDATE fc_runner_submissions` followed by `num_details`, so change `updateOf` in the test to `/UPDATE fc_runner_submissions\s+SET num_details/` before running.

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/server/claims`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/server/claims/projectRunnerClaim.ts src/server/claims/projectRunnerClaim.test.ts
git commit -m "feat(claims): project the runner claim row from effective reports with delta support"
```

---

## Task 5: Submit route uses the shared totals + stores `visit_seq` + stops deleting the failed-visit claim

**Files:**
- Modify: `src/app/api/mobile/detailing-reports/route.ts` (`insertMobileClaim` summing block, zod schema, report insert, AUTO cleanup)
- Modify: `src/server/mobile/detailingReportStore.ts` (`OPTIONAL_FIELDS`)
- Test: `src/app/api/mobile/detailing-reports/route.test.ts`

- [ ] **Step 1: Add failing tests**

Append to the existing `describe` that covers the claim mirror (the one with "sums every report this CCR filed on the job"):

```ts
    it('ignores superseded reports when mirroring the claim', async () => {
      const pool = makeRoutedPool((q) =>
        isClaimLookup(q) ? [{ id: 7, approval_status: 'PENDING' }]
        : isFiledReports(q) ? [{ id: 'r2', number_of_detail: 2, major_job_claim: null, total_trip_allowance: 4, supersedes_report_id: 'r1' }]
        : [],
      );
      m.getPool.mockResolvedValue(pool);
      expect((await POST(reportReq(CLAIM_PAYLOAD))).status).toBe(200);
      const filedQuery = pool.queries.find((q: string) => isFiledReports(q))!;
      expect(filedQuery).toMatch(/superseded_at IS NULL/);
      expect(updateOf(pool)!.inputs).toMatchObject({ num_details: 2 });
    });

    it('stores the visit seq on the report', async () => {
      m.getPool.mockResolvedValue(makeRoutedPool(() => []));
      expect((await POST(reportReq({ ...CLAIM_PAYLOAD, visitSeq: 2 }))).status).toBe(200);
      expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ visitSeq: 2 }) }));
    });

    it('does not delete the failed-visit claim when the form is filed', async () => {
      const pool = makeRoutedPool(() => []);
      m.getPool.mockResolvedValue(pool);
      await POST(reportReq(CLAIM_PAYLOAD));
      const cleanup = pool.queries.find((q: string) => /DELETE FROM fc_runner_submissions/.test(q))!;
      expect(cleanup).toMatch(/source = 'AUTO'/);
      expect(cleanup).toMatch(/NOT EXISTS/);
      expect(cleanup).toMatch(/failed_at IS NOT NULL/);
    });
```

If `makeRoutedPool` does not expose `queries`, extend it in the test file: push every query text into a `queries: string[]` array on the returned object (look at how `updateOf` already walks recorded calls and mirror that).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/app/api/mobile/detailing-reports/route.test.ts`
Expected: the three new tests FAIL.

- [ ] **Step 3: Implement**

(a) In `insertMobileClaim`, delete everything from `const rates: Record<string, number> = {};` through `const majorTierLabel = ...;` and replace with:

```ts
  const totals = await computeClaimTotals(pool, { jobId: args.jobId, mobileUserId: args.mobileUserId });
  const { numDetails, majorAmount, majorTierLabel, tripTotal } = totals;
```

Add the import `import { computeClaimTotals } from '@/server/claims/projectRunnerClaim';`. Add to both the UPDATE `SET` list and the INSERT column/value lists:

```sql
          derived_from_report_ids = @derived,
          amendment_count = @amendment_count,
          projected_at = GETDATE(),
```
and on the request builder:
```ts
    .input('derived', sql.NVarChar(400), JSON.stringify(totals.reportIds).slice(0, 400))
    .input('amendment_count', sql.Int, totals.amendmentCount)
```
(INSERT: columns `derived_from_report_ids, projected_at, amendment_count` with values `@derived, GETDATE(), @amendment_count`.)

(b) zod schema (around line 87): add `visitSeq: z.number().int().min(0).max(99).optional(),`. In the `createDetailingReport` data object add `...(data.visitSeq != null ? { visitSeq: data.visitSeq } : {}),`.

(c) `src/server/mobile/detailingReportStore.ts` `OPTIONAL_FIELDS`: add `['visitSeq', 'visit_seq', 'int'],`.

(d) AUTO cleanup SQL: replace

```sql
          DELETE FROM fc_runner_submissions
          WHERE job_id = @job AND mobile_user_id = @user
            AND source = 'AUTO' AND approval_status = 'PENDING';
```
with
```sql
          -- The failed-visit TIER_1 claim stands on its own (failedVisitClaim.ts):
          -- only drop the AUTO claim when no failed-visit row backs it.
          DELETE FROM fc_runner_submissions
          WHERE job_id = @job AND mobile_user_id = @user
            AND source = 'AUTO' AND approval_status = 'PENDING'
            AND NOT EXISTS (
              SELECT 1 FROM detailing_reports f
              WHERE f.detailing_job_id = @job AND f.mobile_user_id = @user
                AND f.auto_claimed = 1 AND f.failed_at IS NOT NULL
            );
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/app/api/mobile/detailing-reports src/server/claims`
Expected: all pass.

- [ ] **Step 5: Mobile sends `visitSeq`**

In `src/app/m/(app)/assignments/detailing/page.tsx`, in `reportPayload` (the object starting `clientReportId,`) add `visitSeq: card?.assignedPairSeq ?? undefined,` — find the variable that holds the loaded card (grep `assignedPairSeq` in the page; it is read from the card returned by `loadDetailingCard`). If the card variable is named differently, use that name.

- [ ] **Step 6: Lint, typecheck, commit**

Run: `npm run lint && npx tsc --noEmit`
Expected: clean.

```bash
git add src/app/api/mobile/detailing-reports/route.ts src/app/api/mobile/detailing-reports/route.test.ts src/server/mobile/detailingReportStore.ts "src/app/m/(app)/assignments/detailing/page.tsx"
git commit -m "feat(claims): submit route mirrors effective totals, stores visit_seq, keeps failed-visit claims"
```

---

## Task 6: `amendDetailingReport`

**Files:**
- Create: `src/server/detailing/amendReport.ts`
- Test: `src/server/detailing/amendReport.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  getPool: vi.fn(),
  projectRunnerClaim: vi.fn(),
  logAudit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/db', async () => {
  const sql = (await vi.importActual<typeof import('mssql')>('mssql'));
  return { getPool: m.getPool, sql };
});
vi.mock('@/server/claims/projectRunnerClaim', () => ({ projectRunnerClaim: m.projectRunnerClaim }));
vi.mock('@/server/audit', () => ({ logAudit: m.logAudit }));

import { amendDetailingReport, AmendError } from './amendReport';

type Call = { query: string; inputs: Record<string, unknown> };

function makePool(route: (q: string, inputs: Record<string, unknown>) => unknown[]) {
  const calls: Call[] = [];
  const tx = { begin: vi.fn(), commit: vi.fn(), rollback: vi.fn().mockResolvedValue(undefined) };
  const request = () => {
    const inputs: Record<string, unknown> = {};
    const req = {
      input(name: string, _t: unknown, v?: unknown) { inputs[name] = v === undefined ? _t : v; return req; },
      query: async (q: string) => { calls.push({ query: q, inputs }); return { recordset: route(q, inputs), rowsAffected: [1] }; },
    };
    return req;
  };
  // amendReport builds `new sql.Transaction(pool)` and `new sql.Request(tx)`; the
  // mocked mssql classes are real, so hand back a pool whose request() is ours
  // and patch the Transaction prototype to use it.
  return { pool: { request } as never, tx, calls };
}

const TARGET = {
  id: 'r1', detailing_job_id: 'J1', mobile_user_id: 'U1', number_of_detail: 1, major_job_claim: null,
  total_trip_allowance: 2, visit_seq: 1, detail_date: new Date('2026-10-05'), superseded_at: null, auto_claimed: 0,
};
const isTarget = (q: string) => /SELECT .* FROM detailing_reports/.test(q) && q.includes('UPDLOCK');
const isColumns = (q: string) => q.includes('INFORMATION_SCHEMA.COLUMNS');
const isRates = (q: string) => q.includes('FROM fc_runner_rates');
const isDedupe = (q: string) => q.includes('client_report_id = @client_report_id');
const COLUMNS = ['id','detailing_job_id','mobile_user_id','number_of_detail','major_job_claim','total_trip_allowance','remarks','visit_seq','detail_date','submitted_at','created_at','updated_at','supersedes_report_id','superseded_at','change_reason','amended_by','amended_via','client_report_id','auto_claimed'].map((c) => ({ COLUMN_NAME: c }));

describe('amendDetailingReport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.projectRunnerClaim.mockResolvedValue({ outcome: 'updated', claimId: 7 });
  });

  it('inserts the revision, stamps the target, reprojects and audits — all on one transaction', async () => {
    const { pool, calls } = makePool((q) =>
      isTarget(q) ? [TARGET] : isColumns(q) ? COLUMNS : isRates(q) ? [{ key_name: 'per_detail', amount_sgd: 2 }] : isDedupe(q) ? [] : [{ id: 'r2' }],
    );
    m.getPool.mockResolvedValue(pool);
    const r = await amendDetailingReport({
      reportId: 'r1',
      actor: { kind: 'MOBILE', mobileUserId: 'U1', email: 'yusni@gb.com' },
      patch: { numberOfDetail: 2 },
      changeReason: 'customer added a second car',
    });
    expect(r).toMatchObject({ reportId: expect.any(String), previous: { numberOfDetail: 1 }, current: { numberOfDetail: 2, totalTripAllowance: 4 }, projection: { outcome: 'updated' } });
    const insert = calls.find((c) => /INSERT INTO detailing_reports/.test(c.query))!;
    expect(insert.inputs).toMatchObject({ target: 'r1', number_of_detail: 2, total_trip_allowance: 4, change_reason: 'customer added a second car', amended_by: 'yusni@gb.com', amended_via: 'MOBILE' });
    expect(insert.query).toMatch(/supersedes_report_id/);
    expect(insert.query).not.toMatch(/\[id\],\s*\[id\]/); // id, submitted_at, created_at, updated_at are not copied
    const stamp = calls.find((c) => /UPDATE detailing_reports\s+SET superseded_at = GETDATE\(\)/.test(c.query))!;
    expect(stamp.inputs).toMatchObject({ id: 'r1' });
    expect(m.projectRunnerClaim).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ jobId: 'J1', mobileUserId: 'U1', reason: 'customer added a second car' }));
    expect(m.logAudit).toHaveBeenCalledWith(expect.objectContaining({ recordTable: 'detailing_reports', recordId: 'r1', oldValue: '1', newValue: '2' }));
  });

  it('409 when the target was already superseded', async () => {
    const { pool } = makePool((q) => (isTarget(q) ? [{ ...TARGET, superseded_at: new Date() }] : []));
    m.getPool.mockResolvedValue(pool);
    await expect(amendDetailingReport({ reportId: 'r1', actor: { kind: 'WEB', userId: 3, email: 'cce@gb.com' }, patch: { numberOfDetail: 2 }, changeReason: 'late correction' }))
      .rejects.toMatchObject({ status: 409 } satisfies Partial<AmendError>);
  });

  it('403 when a mobile user amends another CCR\'s report', async () => {
    const { pool } = makePool((q) => (isTarget(q) ? [TARGET] : []));
    m.getPool.mockResolvedValue(pool);
    await expect(amendDetailingReport({ reportId: 'r1', actor: { kind: 'MOBILE', mobileUserId: 'U2', email: 'x@gb.com' }, patch: { numberOfDetail: 2 }, changeReason: 'late correction' }))
      .rejects.toMatchObject({ status: 403 });
  });

  it('404 when the report does not exist', async () => {
    const { pool } = makePool(() => []);
    m.getPool.mockResolvedValue(pool);
    await expect(amendDetailingReport({ reportId: 'nope', actor: { kind: 'WEB', userId: 3, email: 'cce@gb.com' }, patch: { numberOfDetail: 2 }, changeReason: 'late correction' }))
      .rejects.toMatchObject({ status: 404 });
  });

  it('returns the existing amendment on a repeated clientReportId', async () => {
    const { pool, calls } = makePool((q) => (isDedupe(q) ? [{ id: 'r2', number_of_detail: 2, total_trip_allowance: 4, supersedes_report_id: 'r1' }] : []));
    m.getPool.mockResolvedValue(pool);
    const r = await amendDetailingReport({ reportId: 'r1', actor: { kind: 'MOBILE', mobileUserId: 'U1', email: 'y@gb.com' }, patch: { numberOfDetail: 2 }, changeReason: 'late correction', clientReportId: 'c-1' });
    expect(r.reportId).toBe('r2');
    expect(r.deduped).toBe(true);
    expect(calls.some((c) => /INSERT INTO detailing_reports/.test(c.query))).toBe(false);
  });

  it('rolls back when the projection throws', async () => {
    const { pool, tx } = makePool((q) => (isTarget(q) ? [TARGET] : isColumns(q) ? COLUMNS : isRates(q) ? [] : [{ id: 'r2' }]));
    m.getPool.mockResolvedValue(pool);
    m.projectRunnerClaim.mockRejectedValue(new Error('boom'));
    await expect(amendDetailingReport({ reportId: 'r1', actor: { kind: 'WEB', userId: 3, email: 'cce@gb.com' }, patch: { numberOfDetail: 2 }, changeReason: 'late correction' })).rejects.toThrow('boom');
    expect(tx.rollback).toHaveBeenCalled();
  });
});
```

The transaction mock: `amendReport.ts` must take the executor through a small seam so this test can intercept it. Export `runInTransaction` from the module as shown in Step 3 and in the test replace `vi.mock('@/lib/db', ...)` with one that also returns a fake `sql.Transaction` class whose `begin/commit/rollback` are the `tx` spies and whose `new sql.Request(tx)` returns `pool.request()`. The cleanest version:

```ts
vi.mock('@/lib/db', () => {
  class Transaction { constructor(public pool: { request: () => unknown }) {} begin = txSpies.begin; commit = txSpies.commit; rollback = txSpies.rollback; }
  class Request { constructor(tx: { pool: { request: () => unknown } }) { return tx.pool.request() as never; } }
  return { getPool: m.getPool, sql: { Transaction, Request, NVarChar: () => 'nvarchar', Int: 'int', Decimal: () => 'decimal', Bit: 'bit', VarChar: () => 'varchar', DateTime: 'datetime', MAX: 'max' } };
});
```
with `const txSpies = vi.hoisted(() => ({ begin: vi.fn(), commit: vi.fn(), rollback: vi.fn().mockResolvedValue(undefined) }));` and `makePool` returning `tx: txSpies`. This mirrors how `detailing-reports/route.test.ts` already fakes `sql.Transaction` (see its `vi.mock('@/lib/db', ...)` block) — copy that shape.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/server/detailing/amendReport.test.ts`
Expected: FAIL, cannot find module.

- [ ] **Step 3: Write the module**

```ts
import { randomUUID } from 'crypto';
import { getPool, sql } from '@/lib/db';
import { logAudit } from '@/server/audit';
import { projectRunnerClaim, type ClaimExecutor, type ProjectionOutcome } from '@/server/claims/projectRunnerClaim';
import { sumTiers } from '@/server/claims/tiers';

/**
 * Amend a filed detailing report's claim figures.
 *
 * Nothing is overwritten: a new detailing_reports row is inserted as a copy of
 * the target with the patch applied and `supersedes_report_id` pointing back;
 * the target gets `superseded_at`. The (job, CCR) claim row is re-projected
 * on the same transaction (PENDING → rewritten, APPROVED → PENDING delta,
 * REJECTED → reopened). Spec: docs/superpowers/specs/2026-10-06-claim-amendments-design.md
 */

export type AmendActor =
  | { kind: 'MOBILE'; mobileUserId: string; email: string }
  | { kind: 'WEB'; userId: number; email: string; fullName?: string };

export interface AmendPatch {
  numberOfDetail: number;
  /** Tier CSV as the mobile form sends it ("12", "25", "40", "32"); undefined keeps the target's. */
  majorJobClaim?: string | null;
  /** undefined keeps the target's remarks. */
  remarks?: string | null;
}

export interface AmendInput {
  reportId: string;
  actor: AmendActor;
  patch: AmendPatch;
  changeReason: string;
  /** Mobile idempotency key; a repeat returns the existing amendment. */
  clientReportId?: string;
}

export interface AmendResult {
  reportId: string;
  supersededReportId: string;
  previous: { numberOfDetail: number; majorJobClaim: string | null; totalTripAllowance: number };
  current: { numberOfDetail: number; majorJobClaim: string | null; totalTripAllowance: number };
  projection: ProjectionOutcome | null;
  deduped: boolean;
}

export class AmendError extends Error {
  constructor(message: string, public readonly status: 403 | 404 | 409) {
    super(message);
    this.name = 'AmendError';
  }
}

type TargetRow = {
  id: string;
  detailing_job_id: string | null;
  mobile_user_id: string;
  number_of_detail: number | null;
  major_job_claim: string | null;
  total_trip_allowance: number | null;
  visit_seq: number | null;
  superseded_at: Date | null;
  auto_claimed: number | boolean | null;
};

/** Columns never copied onto the revision row. */
const NOT_COPIED = new Set([
  'id', 'submitted_at', 'created_at', 'updated_at',
  'number_of_detail', 'major_job_claim', 'total_trip_allowance', 'remarks',
  'supersedes_report_id', 'superseded_at', 'change_reason', 'amended_by', 'amended_via',
  'client_report_id', 'auto_claimed',
]);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

let columnCache: string[] | null = null;

/** Copyable column names from the catalog, cached per process. Identifiers come from sys catalog, never from input. */
async function copyableColumns(executor: ClaimExecutor): Promise<string[]> {
  if (columnCache) return columnCache;
  const r = await executor.request().query<{ COLUMN_NAME: string }>(
    "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'detailing_reports'",
  );
  columnCache = r.recordset.map((c) => c.COLUMN_NAME).filter((c) => IDENT.test(c) && !NOT_COPIED.has(c));
  return columnCache;
}

/** Test seam. */
export function resetColumnCache(): void { columnCache = null; }

async function perDetailRate(executor: ClaimExecutor): Promise<{ rates: Record<string, number>; perDetail: number }> {
  const r = await executor.request().query<{ key_name: string; amount_sgd: number }>(
    'SELECT key_name, amount_sgd FROM fc_runner_rates WHERE active = 1',
  );
  const rates: Record<string, number> = {};
  for (const row of r.recordset) rates[row.key_name] = Number(row.amount_sgd);
  return { rates, perDetail: rates['per_detail'] ?? 0 };
}

export async function amendDetailingReport(input: AmendInput): Promise<AmendResult> {
  const pool = await getPool();

  if (input.clientReportId) {
    const dup = await pool
      .request()
      .input('client_report_id', sql.NVarChar(100), input.clientReportId)
      .query<{ id: string; number_of_detail: number; major_job_claim: string | null; total_trip_allowance: number; supersedes_report_id: string }>(
        `SELECT TOP 1 id, number_of_detail, major_job_claim, total_trip_allowance, supersedes_report_id
         FROM detailing_reports WHERE client_report_id = @client_report_id AND supersedes_report_id IS NOT NULL`,
      );
    const d = dup.recordset[0];
    if (d) {
      return {
        reportId: d.id, supersededReportId: d.supersedes_report_id, deduped: true, projection: null,
        previous: { numberOfDetail: 0, majorJobClaim: null, totalTripAllowance: 0 },
        current: { numberOfDetail: d.number_of_detail, majorJobClaim: d.major_job_claim, totalTripAllowance: Number(d.total_trip_allowance) },
      };
    }
  }

  const tx = new sql.Transaction(pool);
  await tx.begin();
  const executor: ClaimExecutor = { request: () => new sql.Request(tx) };
  try {
    const targetRes = await executor
      .request()
      .input('id', sql.NVarChar(100), input.reportId)
      .query<TargetRow>(`
        SELECT id, detailing_job_id, mobile_user_id, number_of_detail, major_job_claim,
               total_trip_allowance, visit_seq, superseded_at, auto_claimed
        FROM detailing_reports WITH (UPDLOCK, ROWLOCK)
        WHERE id = @id
      `);
    const target = targetRes.recordset[0];
    if (!target) throw new AmendError('Report not found', 404);
    if (target.superseded_at) throw new AmendError('This report was already amended — reload and amend the latest version', 409);
    if (input.actor.kind === 'MOBILE' && target.mobile_user_id !== input.actor.mobileUserId) {
      throw new AmendError('You can only amend your own report', 403);
    }
    if (!target.detailing_job_id) throw new AmendError('Report is not linked to a job', 409);

    const majorJobClaim = input.patch.majorJobClaim === undefined ? target.major_job_claim : input.patch.majorJobClaim;
    const { rates, perDetail } = await perDetailRate(executor);
    const totalTripAllowance = Number((input.patch.numberOfDetail * perDetail + sumTiers(majorJobClaim, rates).amount).toFixed(2));

    const columns = await copyableColumns(executor);
    const newId = randomUUID();
    const cols = columns.map((c) => `[${c}]`).join(', ');
    const insertReq = executor
      .request()
      .input('new_id', sql.NVarChar(100), newId)
      .input('target', sql.NVarChar(100), target.id)
      .input('number_of_detail', sql.Int, input.patch.numberOfDetail)
      .input('major_job_claim', sql.NVarChar(50), majorJobClaim)
      .input('total_trip_allowance', sql.Decimal(12, 2), totalTripAllowance)
      .input('change_reason', sql.NVarChar(500), input.changeReason)
      .input('amended_by', sql.NVarChar(255), input.actor.email)
      .input('amended_via', sql.VarChar(10), input.actor.kind)
      .input('client_report_id', sql.NVarChar(100), input.clientReportId ?? null);
    const remarksSql = input.patch.remarks === undefined ? '[remarks]' : '@remarks';
    if (input.patch.remarks !== undefined) insertReq.input('remarks', sql.NVarChar(2000), input.patch.remarks);
    await insertReq.query(`
      INSERT INTO detailing_reports (
        [id], ${cols}, [number_of_detail], [major_job_claim], [total_trip_allowance], [remarks],
        [supersedes_report_id], [change_reason], [amended_by], [amended_via], [client_report_id], [auto_claimed],
        [submitted_at], [created_at], [updated_at]
      )
      SELECT @new_id, ${cols}, @number_of_detail, @major_job_claim, @total_trip_allowance, ${remarksSql},
             @target, @change_reason, @amended_by, @amended_via, @client_report_id, 0,
             GETDATE(), GETDATE(), GETDATE()
      FROM detailing_reports WHERE id = @target
    `);

    await executor
      .request()
      .input('id', sql.NVarChar(100), target.id)
      .query('UPDATE detailing_reports SET superseded_at = GETDATE() WHERE id = @id AND superseded_at IS NULL');

    const projection = await projectRunnerClaim(executor, {
      jobId: target.detailing_job_id,
      mobileUserId: target.mobile_user_id,
      ccrEmail: input.actor.kind === 'MOBILE' ? input.actor.email : await ccrEmailFor(executor, target.mobile_user_id),
      reason: input.changeReason,
      reportId: newId,
    });

    await tx.commit();

    logAudit({
      userId: input.actor.kind === 'WEB' ? input.actor.userId : 0,
      userEmail: input.actor.email,
      userName: input.actor.kind === 'WEB' ? input.actor.fullName || input.actor.email : input.actor.email,
      action: 'UPDATE',
      module: 'incentives',
      recordTable: 'detailing_reports',
      recordId: target.id,
      fieldName: 'number_of_detail',
      oldValue: String(target.number_of_detail ?? 0),
      newValue: String(input.patch.numberOfDetail),
      summary: `Amended claim on report ${target.id} → ${newId} (${input.actor.kind}): ${input.changeReason}`,
    }).catch((e) => console.error('[amendReport] audit failed:', e));

    return {
      reportId: newId,
      supersededReportId: target.id,
      deduped: false,
      previous: {
        numberOfDetail: Number(target.number_of_detail ?? 0),
        majorJobClaim: target.major_job_claim,
        totalTripAllowance: Number(target.total_trip_allowance ?? 0),
      },
      current: { numberOfDetail: input.patch.numberOfDetail, majorJobClaim, totalTripAllowance },
      projection,
    };
  } catch (err) {
    await tx.rollback().catch((e) => console.error('[amendReport] rollback failed:', e));
    throw err;
  }
}

async function ccrEmailFor(executor: ClaimExecutor, mobileUserId: string): Promise<string> {
  const r = await executor
    .request()
    .input('id', sql.NVarChar(100), mobileUserId)
    .query<{ email: string | null }>('SELECT email FROM mobile_users WHERE id = @id');
  return r.recordset[0]?.email ?? '';
}
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/server/detailing/amendReport.test.ts`
Expected: 6 passed. If the first test's `COLUMNS` route is hit before `isTarget`, check the matcher order: the target SELECT contains `UPDLOCK`, the catalog query contains `INFORMATION_SCHEMA`.

- [ ] **Step 5: Commit**

```bash
git add src/server/detailing/amendReport.ts src/server/detailing/amendReport.test.ts
git commit -m "feat(claims): amendDetailingReport — append-only revision with claim reprojection"
```

---

## Task 7: Amend endpoints + permission

**Files:**
- Create: `src/app/api/mobile/detailing-reports/[id]/amend/route.ts`
- Create: `src/app/api/detailing/reports/[id]/amend/route.ts`
- Modify: `src/lib/accessCatalog/finance.ts` (incentives actions)
- Modify: `scripts/seed-access-control-v2.ts` (grant map)
- Test: `src/app/api/mobile/detailing-reports/[id]/amend/route.test.ts`, `src/app/api/detailing/reports/[id]/amend/route.test.ts`

- [ ] **Step 1: Catalog + seed**

In `src/lib/accessCatalog/finance.ts`, inside the `incentives` module's `actions` array, after `ccr-reject`, add:

```ts
    { key: 'ccr-amend', label: 'Amend CCR Claim', sensitive: true },
```

In `scripts/seed-access-control-v2.ts`, next to `'incentives::ccr-reject'`, add:

```ts
  'incentives::ccr-amend': ['super_admin', 'branch_manager', 'cce'],
```

Run the catalog's own test if one exists: `npx vitest run src/lib/accessCatalog`. Expected: pass.

- [ ] **Step 2: Write the failing mobile route test**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  getMobileUserFromRequest: vi.fn(),
  amendDetailingReport: vi.fn(),
}));
vi.mock('@/lib/mobile-auth', () => ({ getMobileUserFromRequest: m.getMobileUserFromRequest }));
vi.mock('@/server/detailing/amendReport', async () => {
  const actual = await vi.importActual<typeof import('@/server/detailing/amendReport')>('@/server/detailing/amendReport');
  return { ...actual, amendDetailingReport: m.amendDetailingReport };
});

import { POST } from './route';
import { AmendError } from '@/server/detailing/amendReport';

const req = (body: unknown) =>
  new NextRequest('http://localhost/api/mobile/detailing-reports/r1/amend', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const params = Promise.resolve({ id: 'r1' });
const USER = { id: 'U1', email: 'yusni@gb.com', fullName: 'Yusni' };

describe('POST /api/mobile/detailing-reports/[id]/amend', () => {
  beforeEach(() => { vi.clearAllMocks(); m.getMobileUserFromRequest.mockResolvedValue(USER); });

  it('401 without a mobile session', async () => {
    m.getMobileUserFromRequest.mockResolvedValue(null);
    expect((await POST(req({ numberOfDetail: 2, changeReason: 'customer added a car' }), { params })).status).toBe(401);
  });

  it('400 when the reason is too short', async () => {
    const res = await POST(req({ numberOfDetail: 2, changeReason: 'typo' }), { params });
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
  });

  it('amends as the mobile user and returns the result', async () => {
    m.amendDetailingReport.mockResolvedValue({ reportId: 'r2', supersededReportId: 'r1', deduped: false, previous: { numberOfDetail: 1 }, current: { numberOfDetail: 2 }, projection: { outcome: 'updated', claimId: 7 } });
    const res = await POST(req({ numberOfDetail: 2, changeReason: 'customer added a car', clientReportId: 'c-1' }), { params });
    expect(res.status).toBe(200);
    expect(m.amendDetailingReport).toHaveBeenCalledWith(expect.objectContaining({
      reportId: 'r1', actor: { kind: 'MOBILE', mobileUserId: 'U1', email: 'yusni@gb.com' }, patch: expect.objectContaining({ numberOfDetail: 2 }), changeReason: 'customer added a car', clientReportId: 'c-1',
    }));
    expect((await res.json()).data.reportId).toBe('r2');
  });

  it('maps AmendError to its status', async () => {
    m.amendDetailingReport.mockRejectedValue(new AmendError('already amended', 409));
    expect((await POST(req({ numberOfDetail: 2, changeReason: 'customer added a car' }), { params })).status).toBe(409);
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run "src/app/api/mobile/detailing-reports/[id]/amend"`
Expected: FAIL, cannot find `./route`.

- [ ] **Step 4: Write the mobile route**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getMobileUserFromRequest } from '@/lib/mobile-auth';
import { amendDetailingReport, AmendError } from '@/server/detailing/amendReport';

export const amendSchema = z.object({
  numberOfDetail: z.number().int().min(1).max(20),
  majorJobClaim: z.string().max(20).nullable().optional(),
  remarks: z.string().max(2000).nullable().optional(),
  changeReason: z.string().trim().min(10, 'Reason must be at least 10 characters').max(500),
  clientReportId: z.string().uuid().optional(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const mobileUser = await getMobileUserFromRequest(request);
    if (!mobileUser) return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });

    const { id } = await params;
    const parsed = amendSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const { numberOfDetail, majorJobClaim, remarks, changeReason, clientReportId } = parsed.data;

    const result = await amendDetailingReport({
      reportId: id,
      actor: { kind: 'MOBILE', mobileUserId: mobileUser.id, email: mobileUser.email },
      patch: { numberOfDetail, majorJobClaim, remarks },
      changeReason,
      clientReportId,
    });
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    if (err instanceof AmendError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    console.error('[mobile amend] failed:', err);
    return NextResponse.json({ success: false, error: 'Amendment failed' }, { status: 500 });
  }
}
```

Check the mobile user shape returned by `getMobileUserFromRequest` (`src/lib/mobile-auth.ts`): it must expose `id` and `email`; the submit route uses `mobileUser.id` / `mobileUser.email`, so it does.

- [ ] **Step 5: Web route + test**

Test `src/app/api/detailing/reports/[id]/amend/route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireModuleAction: vi.fn(), amendDetailingReport: vi.fn() }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/detailing/amendReport', async () => {
  const actual = await vi.importActual<typeof import('@/server/detailing/amendReport')>('@/server/detailing/amendReport');
  return { ...actual, amendDetailingReport: m.amendDetailingReport };
});
import { POST } from './route';

const req = (body: unknown) => new NextRequest('http://localhost/api/detailing/reports/r1/amend', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const params = Promise.resolve({ id: 'r1' });

describe('POST /api/detailing/reports/[id]/amend', () => {
  beforeEach(() => { vi.clearAllMocks(); m.requireModuleAction.mockResolvedValue({ userId: 3, email: 'cce@gb.com', fullName: 'CCE One' }); });

  it('requires incentives:ccr-amend', async () => {
    m.amendDetailingReport.mockResolvedValue({ reportId: 'r2' });
    await POST(req({ numberOfDetail: 2, changeReason: 'customer added a car' }), { params });
    expect(m.requireModuleAction).toHaveBeenCalledWith(expect.anything(), 'incentives', 'ccr-amend', expect.objectContaining({ legacyRoles: expect.arrayContaining(['cce']) }));
  });

  it('amends as a WEB actor', async () => {
    m.amendDetailingReport.mockResolvedValue({ reportId: 'r2' });
    const res = await POST(req({ numberOfDetail: 2, changeReason: 'customer added a car' }), { params });
    expect(res.status).toBe(200);
    expect(m.amendDetailingReport).toHaveBeenCalledWith(expect.objectContaining({ actor: { kind: 'WEB', userId: 3, email: 'cce@gb.com', fullName: 'CCE One' } }));
  });
});
```

Route `src/app/api/detailing/reports/[id]/amend/route.ts`:

```ts
import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { amendDetailingReport, AmendError } from '@/server/detailing/amendReport';
import { amendSchema } from '@/app/api/mobile/detailing-reports/[id]/amend/route';
import type { Role } from '@/types/auth';

const AMEND_ROLES: Role[] = ['super_admin', 'branch_manager', 'cce'];

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'incentives', 'ccr-amend', { legacyRoles: AMEND_ROLES });
    const { id } = await params;
    const parsed = amendSchema.omit({ clientReportId: true }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const { numberOfDetail, majorJobClaim, remarks, changeReason } = parsed.data;
    const result = await amendDetailingReport({
      reportId: id,
      actor: { kind: 'WEB', userId: user.userId, email: user.email, fullName: user.fullName },
      patch: { numberOfDetail, majorJobClaim, remarks },
      changeReason,
    });
    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    if (err instanceof AmendError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    console.error('[detailing amend] failed:', err);
    return NextResponse.json({ success: false, error: 'Amendment failed' }, { status: 500 });
  }
}
```

If importing a schema from a route file trips the Next route-module export rule (`npm run lint` complains about a non-handler export), move `amendSchema` to `src/server/detailing/amendSchema.ts` and import it in both routes.

- [ ] **Step 6: Run tests, lint, typecheck**

Run: `npx vitest run "src/app/api/mobile/detailing-reports/[id]/amend" "src/app/api/detailing/reports/[id]/amend" && npm run lint && npx tsc --noEmit`
Expected: all pass, clean.

- [ ] **Step 7: Commit**

```bash
git add src/app/api/mobile/detailing-reports/\[id\]/amend src/app/api/detailing/reports/\[id\]/amend src/lib/accessCatalog/finance.ts scripts/seed-access-control-v2.ts
git commit -m "feat(claims): mobile and web amend endpoints behind incentives:ccr-amend"
```

---

## Task 8: Delta approve / reject endpoints

**Files:**
- Create: `src/app/api/runner/submissions/deltas/[id]/approve/route.ts`, `.../reject/route.ts`
- Test: `src/app/api/runner/submissions/deltas/[id]/approve/route.test.ts`

- [ ] **Step 1: Failing test**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireModuleAction: vi.fn(), getPool: vi.fn(), logActionAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/server/audit', () => ({ logActionAudit: m.logActionAudit }));
vi.mock('@/lib/db', async () => ({ getPool: m.getPool, sql: (await vi.importActual<typeof import('mssql')>('mssql')).default }));
import { POST } from './route';

const req = () => new NextRequest('http://localhost/x', { method: 'POST' });
const params = Promise.resolve({ id: '5' });

describe('POST /api/runner/submissions/deltas/[id]/approve', () => {
  beforeEach(() => { vi.clearAllMocks(); m.requireModuleAction.mockResolvedValue({ userId: 3, email: 'f@gb.com' }); });

  it('approves a PENDING delta', async () => {
    const calls: { q: string; inputs: Record<string, unknown> }[] = [];
    m.getPool.mockResolvedValue({ request: () => { const inputs: Record<string, unknown> = {}; const r = { input(n: string, _t: unknown, v?: unknown) { inputs[n] = v === undefined ? _t : v; return r; }, query: async (q: string) => { calls.push({ q, inputs }); return { rowsAffected: [1], recordset: [] }; } }; return r; } });
    const res = await POST(req(), { params });
    expect(res.status).toBe(200);
    expect(calls[0].q).toMatch(/UPDATE fc_runner_submission_deltas/);
    expect(calls[0].q).toMatch(/approval_status = 'APPROVED'/);
    expect(calls[0].q).toMatch(/WHERE id = @id AND approval_status = 'PENDING'/);
    expect(calls[0].inputs).toMatchObject({ id: 5, uid: 3 });
  });

  it('409 when not PENDING', async () => {
    m.getPool.mockResolvedValue({ request: () => { const r = { input() { return r; }, query: async () => ({ rowsAffected: [0], recordset: [] }) }; return r; } });
    expect((await POST(req(), { params })).status).toBe(409);
  });
});
```

- [ ] **Step 2: Run to verify fails**

Run: `npx vitest run "src/app/api/runner/submissions/deltas"`
Expected: FAIL, cannot find module.

- [ ] **Step 3: Write both routes**

`approve/route.ts`:

```ts
import { NextRequest, NextResponse } from 'next/server';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logActionAudit } from '@/server/audit';
import type { Role } from '@/types/auth';

const APPROVER_ROLES: Role[] = ['super_admin', 'branch_manager', 'finance'];

/** Approve the PENDING top-up an amendment created on an already-APPROVED claim. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  try {
    const user = await requireModuleAction(request, 'incentives', 'ccr-approve', { legacyRoles: APPROVER_ROLES });
    const { id } = await params;
    const did = parseInt(id, 10);
    if (!Number.isFinite(did) || did <= 0) return NextResponse.json({ success: false, error: 'Invalid id' }, { status: 400 });

    const pool = await getPool();
    const result = await pool.request().input('id', sql.Int, did).input('uid', sql.Int, user.userId).query(`
      UPDATE fc_runner_submission_deltas
      SET approval_status = 'APPROVED', approved_by = @uid, approved_at = GETDATE(), rejection_reason = NULL
      WHERE id = @id AND approval_status = 'PENDING'
    `);
    if (result.rowsAffected[0] === 0) return NextResponse.json({ success: false, error: 'Delta not found or not PENDING' }, { status: 409 });

    logActionAudit(user, { action: 'UPDATE', module: 'incentives', recordTable: 'fc_runner_submission_deltas', recordId: String(did), summary: `Approved claim delta ${did}` })
      .catch((e) => console.error('[delta approve] audit failed:', e));
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    return NextResponse.json({ success: false, error: err instanceof Error ? err.message : 'Approve failed' }, { status: 500 });
  }
}
```

`reject/route.ts`: same file with `'ccr-reject'`, body `{ reason: string }` parsed with `z.object({ reason: z.string().trim().min(1).max(500) })`, SQL `SET approval_status = 'REJECTED', approved_by = @uid, approved_at = GETDATE(), rejection_reason = @reason`, summary `Rejected claim delta ${did}: ${reason}`.

- [ ] **Step 4: Run tests, commit**

Run: `npx vitest run "src/app/api/runner/submissions/deltas"`
Expected: pass.

```bash
git add src/app/api/runner/submissions/deltas
git commit -m "feat(claims): approve / reject endpoints for claim deltas"
```

---

## Task 9: Readers filter on effective rows

**Files:**
- Modify: `src/server/timesheet/daySubmissions.ts` (`loadReports`), `src/server/timesheet/timesheet.ts` (month aggregation ~line 262), `src/server/detailing/autoClaim.ts` (real-report guard)
- Test: `src/server/timesheet/daySubmissions.test.ts`, `src/server/timesheet/timesheet.test.ts` (create if absent, minimal query-text assertion)

- [ ] **Step 1: Failing assertions**

In `daySubmissions.test.ts` `getDayReceipt (mocked pool)` block, record the detailing query text: change the mocked `query` to push `text` into a shared `queries: string[]` array declared in the `describe`, then add:

```ts
  it('reads only effective (un-superseded) reports', async () => {
    await getDayReceipt('mu-1', 'ccr@gb.com', DATE);
    const q = queries.find((t) => t.includes('FROM detailing_reports'))!;
    expect(q).toMatch(/dr\.superseded_at IS NULL/);
  });
```

- [ ] **Step 2: Run to verify fails**

Run: `npx vitest run src/server/timesheet/daySubmissions.test.ts`
Expected: new test FAILS.

- [ ] **Step 3: Implement**

`daySubmissions.ts` `loadReports` detailing query: add `AND ${EFFECTIVE_REPORT_SQL}` after the date predicate, importing `import { EFFECTIVE_REPORT_SQL } from '@/server/detailing/effectiveReports';`.

`timesheet.ts` month aggregation (the `SUM(COALESCE(dr.number_of_detail, 1)) AS detailCount` query): add `AND ${EFFECTIVE_REPORT_SQL}` to its `WHERE`. Grep the file for any other `FROM detailing_reports dr` and add the predicate there too (each one that sums money).

`autoClaim.ts` real-report guard: change its query to

```sql
      SELECT TOP 1 id FROM detailing_reports dr
      WHERE dr.detailing_job_id = @job AND dr.mobile_user_id = @user AND dr.auto_claimed = 0
        AND ${effectiveReportPredicate('dr')}
```
(the full per-visit rewrite of autoClaim is Task 15; this step only stops a superseded real report from blocking auto-claims).

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/server/timesheet src/server/detailing`
Expected: pass.

- [ ] **Step 5: Commit**

```bash
git add src/server/timesheet/daySubmissions.ts src/server/timesheet/daySubmissions.test.ts src/server/timesheet/timesheet.ts src/server/detailing/autoClaim.ts
git commit -m "feat(claims): receipt, month grid and auto-claim guard read effective reports only"
```

---

## Task 10: Receipt carries visit seq, remarks, amendment chain, pending delta

**Files:**
- Modify: `src/lib/earningsLedger/types.ts`
- Modify: `src/server/timesheet/daySubmissions.ts` (`loadReports`, `buildDayReceipt`, `attachDeductions`)
- Test: `src/server/timesheet/daySubmissions.test.ts`

- [ ] **Step 1: Types**

In `types.ts` add before `LedgerLine`:

```ts
/** One hop of a report's amendment chain, newest first on the line. */
export interface LineAmendment {
  fromDetails: number;
  toDetails: number;
  by: string | null;
  at: string; // ISO
  reason: string;
  via: 'MOBILE' | 'WEB' | null;
}

/** PENDING top-up created when a claim was amended after approval. */
export interface LinePendingDelta {
  id: number;
  detailsDelta: number;
  amountDelta: number;
  reason: string;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
}
```

and on the `JOB` member add after `failure?`:

```ts
      /** Stable visit number on the job (-01, -02 …); null on legacy rows. */
      visitSeq?: number | null;
      /** CCR remarks from the effective report. */
      remarks?: string | null;
      amendments?: LineAmendment[];
      pendingDelta?: LinePendingDelta | null;
```

- [ ] **Step 2: Failing test**

In `daySubmissions.test.ts` mocked-pool block, extend the detailing recordset row `101` with `visitSeq: 1, remarks: 'customer waited', supersedesReportId: 'r0', changeReason: 'customer added a car', amendedBy: 'yusni@gb.com', amendedVia: 'MOBILE', submittedAt: new Date('2026-09-10T07:00:00Z')`, route a query containing `WITH chain` to `[{ id: '101', prev_id: 'r0', prev_details: 1, number_of_detail: 3, amended_by: 'yusni@gb.com', amended_via: 'MOBILE', change_reason: 'customer added a car', submitted_at: new Date('2026-09-10T07:00:00Z') }]`, route a query containing `FROM fc_runner_submission_deltas` to `[{ id: 9, report_id: '101', details_delta: 2, amount_delta: 4, reason: 'customer added a car', approval_status: 'PENDING' }]`, and route `supersede` lookups (`superseded_at IS NOT NULL`) to `[{ old_id: 'r0', new_id: '101' }]`. Then:

```ts
  it('carries visit seq, remarks, the amendment chain and the pending delta on the line', async () => {
    const r = await getDayReceipt('mu-1', 'ccr@gb.com', DATE);
    const line = r.lines.find((l) => l.kind === 'JOB' && l.id === '101')!;
    expect(line.kind === 'JOB' && line.visitSeq).toBe(1);
    expect(line.kind === 'JOB' && line.remarks).toBe('customer waited');
    expect(line.kind === 'JOB' && line.amendments).toEqual([
      { fromDetails: 1, toDetails: 3, by: 'yusni@gb.com', at: '2026-09-10T07:00:00.000Z', reason: 'customer added a car', via: 'MOBILE' },
    ]);
    expect(line.kind === 'JOB' && line.pendingDelta).toEqual({ id: 9, detailsDelta: 2, amountDelta: 4, reason: 'customer added a car', approvalStatus: 'PENDING' });
  });

  it('a deduction targeting a superseded report follows the chain to the live line', async () => {
    m.listDeductions.mockResolvedValue([ded({ targetRef: 'r0', amount: 4 })]);
    const r = await getDayReceipt('mu-1', 'ccr@gb.com', DATE);
    const line = r.lines.find((l) => l.kind === 'JOB' && l.id === '101')!;
    expect(line.deductions.map((d) => d.amount)).toEqual([4]);
    expect(r.lines.some((l) => l.kind === 'JOB' && l.id === 'r0')).toBe(false);
  });
```

- [ ] **Step 3: Run to verify fails**

Run: `npx vitest run src/server/timesheet/daySubmissions.test.ts`
Expected: the two new tests FAIL.

- [ ] **Step 4: Implement**

In `loadReports`, extend the detailing SELECT:

```sql
          dr.visit_seq AS visitSeq,
          dr.remarks AS remarks,
          dr.supersedes_report_id AS supersedesReportId,
```

After the two report queries, run two more (same `pool`, same `@id`, `@date`):

```ts
  const effectiveIds = detailing.recordset.map((r) => String(r.id));
  const [chain, deltas, aliases] = effectiveIds.length === 0
    ? [[], [], []]
    : await Promise.all([
        pool.request().input('id', sql.NVarChar(100), mobileUserId).input('date', sql.Date, date).query<ChainRow>(`
          ;WITH chain AS (
            SELECT cur.id AS line_id, cur.id, cur.supersedes_report_id, cur.number_of_detail, cur.amended_by, cur.amended_via, cur.change_reason, cur.submitted_at, 0 AS depth
            FROM detailing_reports cur
            WHERE cur.mobile_user_id = @id AND cur.superseded_at IS NULL AND cur.supersedes_report_id IS NOT NULL
              AND COALESCE(cur.detail_date, CAST(cur.submitted_at AS DATE)) = @date
            UNION ALL
            SELECT c.line_id, p.id, p.supersedes_report_id, p.number_of_detail, p.amended_by, p.amended_via, p.change_reason, p.submitted_at, c.depth + 1
            FROM chain c JOIN detailing_reports p ON p.id = c.supersedes_report_id
          )
          SELECT line_id, id, supersedes_report_id AS prev_id, number_of_detail, amended_by, amended_via, change_reason, submitted_at, depth
          FROM chain ORDER BY line_id, depth
        `).then((r) => r.recordset),
        pool.request().input('id', sql.NVarChar(100), mobileUserId).input('date', sql.Date, date).query<DeltaRow>(`
          SELECT d.id, d.report_id, d.details_delta, d.amount_delta, d.reason, d.approval_status
          FROM fc_runner_submission_deltas d
          JOIN detailing_reports dr ON dr.id = d.report_id
          WHERE dr.mobile_user_id = @id AND dr.superseded_at IS NULL
            AND COALESCE(dr.detail_date, CAST(dr.submitted_at AS DATE)) = @date
        `).then((r) => r.recordset),
        pool.request().input('id', sql.NVarChar(100), mobileUserId).input('date', sql.Date, date).query<{ old_id: string; new_id: string }>(`
          ;WITH live AS (
            SELECT id FROM detailing_reports WHERE mobile_user_id = @id AND superseded_at IS NULL
              AND COALESCE(detail_date, CAST(submitted_at AS DATE)) = @date
          ), chain AS (
            SELECT l.id AS new_id, r.supersedes_report_id AS old_id FROM live l JOIN detailing_reports r ON r.id = l.id WHERE r.supersedes_report_id IS NOT NULL
            UNION ALL
            SELECT c.new_id, p.supersedes_report_id FROM chain c JOIN detailing_reports p ON p.id = c.old_id WHERE p.supersedes_report_id IS NOT NULL
          )
          SELECT old_id, new_id FROM chain WHERE old_id IS NOT NULL
        `).then((r) => r.recordset),
      ]);
```

with

```ts
type ChainRow = { line_id: string; id: string; prev_id: string | null; number_of_detail: number | null; amended_by: string | null; amended_via: string | null; change_reason: string | null; submitted_at: Date | null; depth: number };
type DeltaRow = { id: number; report_id: string; details_delta: number; amount_delta: number; reason: string; approval_status: 'PENDING' | 'APPROVED' | 'REJECTED' };
```

Build the amendments per line: group `chain` by `line_id`; sorted by `depth`, each row at depth `d` (the amended row) paired with the row at depth `d+1` (what it replaced) gives one `LineAmendment { fromDetails: next.number_of_detail ?? 0, toDetails: row.number_of_detail ?? 0, by: row.amended_by, at: isoOrNull(row.submitted_at) ?? '', reason: row.change_reason ?? '', via: row.amended_via as 'MOBILE'|'WEB'|null }`; stop at the row whose `prev_id` is null. Attach `amendments`, `pendingDelta` (first delta with `approval_status === 'PENDING'` for that `report_id`, else null), `visitSeq: r.visitSeq == null ? null : Number(r.visitSeq)`, `remarks: str(r.remarks)` on the mapped report.

Change `loadReports` to return `{ reports, aliases: new Map(aliases.map((a) => [a.old_id, a.new_id])) }`, thread `aliases` into `DayReceiptInputs` as `supersededIds?: ReadonlyMap<string, string>`, and in `attachDeductions` resolve `const ref = d.targetKind === 'JOB' && d.targetRef && input.supersededIds?.get(d.targetRef) ? input.supersededIds.get(d.targetRef)! : d.targetRef;` before `lineFor`. Update `getDayReceipt` to pass both. Keep `buildDayReceipt` pure.

- [ ] **Step 5: Run tests, lint, typecheck**

Run: `npx vitest run src/server/timesheet && npx tsc --noEmit`
Expected: pass.

- [ ] **Step 6: Commit**

```bash
git add src/lib/earningsLedger/types.ts src/server/timesheet/daySubmissions.ts src/server/timesheet/daySubmissions.test.ts
git commit -m "feat(claims): day receipt lines carry visit seq, remarks, amendment chain and pending delta"
```

---

## Task 11: Receipt UI — `-NN` label, amendment sub-rows, delta row, job grouping

**Files:**
- Modify: `src/components/incentives/time-record/DayReceiptRows.tsx` (`JobLineRow`)
- Create: `src/components/incentives/time-record/DayReceiptAmendmentRows.tsx`
- Modify: `src/components/incentives/time-record/DayReceiptTable.tsx`
- Modify: `src/components/incentives/time-record/types.ts` (export new types; add `putDeltaDecision`)
- Test: `src/components/incentives/time-record/DayReceiptAmendmentRows.test.tsx`

- [ ] **Step 1: Failing render test**

```tsx
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DayReceiptAmendmentRows } from './DayReceiptAmendmentRows';
import type { LedgerLine } from './types';

const line: Extract<LedgerLine, { kind: 'JOB' }> = {
  kind: 'JOB', id: '101', category: 'DETAILING', jobRef: 'CRSVC00310', vehicleNumber: 'SMR9039G', startTime: '14:32',
  otStart: null, otEnd: null, numDetails: 2, majorClaimAmount: 0, detailAmount: 4, tripAllowance: 4, amount: 4, deductions: [],
  visitSeq: 1, remarks: 'customer waited',
  amendments: [{ fromDetails: 1, toDetails: 2, by: 'Yusni', at: '2026-10-05T06:37:00.000Z', reason: 'customer added a second car', via: 'MOBILE' }],
  pendingDelta: { id: 9, detailsDelta: 1, amountDelta: 2, reason: 'customer added a second car', approvalStatus: 'PENDING' },
};

describe('DayReceiptAmendmentRows', () => {
  it('shows the chain, the remarks and the pending delta with approve/reject for editors', () => {
    const onDecide = vi.fn();
    render(<table><tbody><DayReceiptAmendmentRows line={line} canDecide onDecide={onDecide} deciding={false} /></tbody></table>);
    expect(screen.getByText(/amended 1 → 2/i)).toBeInTheDocument();
    expect(screen.getByText(/customer added a second car/)).toBeInTheDocument();
    expect(screen.getByText(/remarks: customer waited/i)).toBeInTheDocument();
    expect(screen.getByText(/\+1 detail · \$2\.00/)).toBeInTheDocument();
    screen.getByRole('button', { name: /approve delta/i }).click();
    expect(onDecide).toHaveBeenCalledWith(9, 'approve');
  });
  it('hides the decision buttons without rights', () => {
    render(<table><tbody><DayReceiptAmendmentRows line={line} canDecide={false} onDecide={() => {}} deciding={false} /></tbody></table>);
    expect(screen.queryByRole('button', { name: /approve delta/i })).toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify fails**

Run: `npx vitest run src/components/incentives/time-record/DayReceiptAmendmentRows.test.tsx`
Expected: FAIL, cannot find module.

- [ ] **Step 3: Write the component**

```tsx
'use client';

import { fmtSgTime } from '@/lib/sgTime';
import { RECEIPT_COLUMNS } from './DayReceiptRows';
import { fmtMoney } from './ledger.helpers';
import type { LedgerLine } from './types';

type JobLine = Extract<LedgerLine, { kind: 'JOB' }>;

const SUB = 'border-t border-dashed border-[var(--color-warm-border)] bg-[var(--color-cream)]/40 px-2 py-1 pl-6 text-xs';

/**
 * Evidence under an amended job line: every hop of the revision chain (who,
 * when, old → new, why), the CCR's remarks, and — when the claim was already
 * approved — the PENDING top-up the approver signs separately.
 */
export function DayReceiptAmendmentRows({
  line, canDecide, deciding, onDecide,
}: {
  line: JobLine;
  canDecide: boolean;
  deciding: boolean;
  onDecide: (deltaId: number, decision: 'approve' | 'reject') => void;
}) {
  const amendments = line.amendments ?? [];
  const delta = line.pendingDelta;
  if (amendments.length === 0 && !line.remarks && !delta) return null;
  return (
    <>
      {amendments.map((a, i) => (
        <tr key={`${line.id}-amend-${i}`}>
          <td className={SUB} colSpan={RECEIPT_COLUMNS}>
            <span aria-hidden className="mr-1 text-[var(--color-primary-dark)]">↳</span>
            <span className="font-semibold text-charcoal">amended {a.fromDetails} → {a.toDetails}</span>
            {a.by && <span className="text-neutral-600"> · {a.by}</span>}
            <span className="text-neutral-500"> · {fmtSgTime(a.at)}</span>
            {a.via && <span className="ml-1 rounded-sm bg-neutral-100 px-1 py-px text-3xs uppercase text-neutral-500">{a.via}</span>}
            <span className="mx-1.5 text-neutral-300">·</span>
            <span className="italic text-neutral-700">“{a.reason}”</span>
          </td>
        </tr>
      ))}
      {line.remarks && (
        <tr key={`${line.id}-remarks`}>
          <td className={SUB} colSpan={RECEIPT_COLUMNS}>
            <span aria-hidden className="mr-1 text-neutral-400">↳</span>
            <span className="text-neutral-600">remarks: {line.remarks}</span>
          </td>
        </tr>
      )}
      {delta && (
        <tr key={`${line.id}-delta`} className="text-xs">
          <td className={`${SUB} font-semibold text-charcoal`} colSpan={RECEIPT_COLUMNS - 2}>
            <span aria-hidden className="mr-1 text-[var(--color-warning)]">↳</span>
            {delta.detailsDelta > 0 ? '+' : ''}{delta.detailsDelta} detail · {fmtMoney(Math.abs(delta.amountDelta))}
            <span className="ml-2 rounded-sm bg-[var(--color-warning)]/10 px-1.5 py-px text-3xs font-bold uppercase tracking-[var(--tracking-label)] text-[var(--color-warning)]">
              {delta.approvalStatus}
            </span>
            <span className="ml-2 italic font-normal text-neutral-600">“{delta.reason}”</span>
          </td>
          <td className={`${SUB} text-right`} colSpan={2}>
            {canDecide && delta.approvalStatus === 'PENDING' && (
              <span className="inline-flex gap-2">
                <button type="button" disabled={deciding} onClick={() => onDecide(delta.id, 'approve')} aria-label="Approve delta"
                  className="interactive rounded-sm px-1.5 py-px text-3xs font-bold uppercase tracking-[var(--tracking-label)] text-[var(--color-success)] hover:bg-[var(--color-success)]/10 disabled:opacity-50">
                  Approve
                </button>
                <button type="button" disabled={deciding} onClick={() => onDecide(delta.id, 'reject')} aria-label="Reject delta"
                  className="interactive rounded-sm px-1.5 py-px text-3xs font-bold uppercase tracking-[var(--tracking-label)] text-[var(--color-danger)] hover:bg-red-50 disabled:opacity-50">
                  Reject
                </button>
              </span>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
```

- [ ] **Step 4: Wire it in**

`DayReceiptRows.tsx` `JobLineRow`: replace `{line.jobRef ?? '—'}` with

```tsx
        {line.jobRef ?? '—'}
        {line.visitSeq != null && line.visitSeq > 0 && (
          <span className="text-neutral-400">-{String(line.visitSeq).padStart(2, '0')}</span>
        )}
        {(line.amendments?.length ?? 0) > 0 && (
          <span className="ml-1.5 rounded-sm bg-[var(--color-primary)]/15 px-1 py-px text-3xs font-bold uppercase text-[var(--color-primary-dark)]" title="This claim was amended">
            Amended
          </span>
        )}
```

`DayReceiptTable.tsx`: add a mutation

```ts
  const deltaMutation = useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: 'approve' | 'reject' }) => putDeltaDecision(id, decision),
    onSuccess: () => {
      toast.success('Delta updated');
      void queryClient.invalidateQueries({ queryKey: ['timesheet'] });
      void queryClient.invalidateQueries({ queryKey: ['timesheet-day'] });
      void queryClient.invalidateQueries({ queryKey: ['job-claims'] });
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Update failed'),
  });
```

pass `deltaMutation` into `LineWithDeductions` and render `<DayReceiptAmendmentRows line={line} canDecide={canEdit} deciding={deltaMutation.isPending} onDecide={(id, decision) => deltaMutation.mutate({ id, decision })} />` right after `<DayReceiptFailureRow … />`. (`canEdit` already gates on `incentives:timesheet-edit`; the API gates the decision on `ccr-approve` / `ccr-reject`, so a 403 surfaces as a toast.) Add a job group header: before the `receipt.lines.map`, compute `const multiVisit = new Set(receipt.lines.filter((l) => l.kind === 'JOB' && l.jobRef).map((l) => (l as JobLine).jobRef).filter((ref, i, arr) => arr.indexOf(ref) !== i))`; when a JOB line's `jobRef` is in `multiVisit` and it is the first line with that ref, render before it:

```tsx
<tr key={`group-${line.jobRef}`} className="bg-neutral-50">
  <td className={`${TD} font-mono text-2xs font-semibold text-neutral-500`} colSpan={RECEIPT_COLUMNS}>{line.jobRef} · {count} visits</td>
</tr>
```

`types.ts` in `time-record`: re-export `LineAmendment`, `LinePendingDelta` from `@/lib/earningsLedger/types` and add

```ts
export async function putDeltaDecision(id: number, decision: 'approve' | 'reject', reason = 'Rejected by approver'): Promise<void> {
  const res = await fetch(`/api/runner/submissions/deltas/${id}/${decision}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: decision === 'reject' ? JSON.stringify({ reason }) : undefined,
  });
  const body = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
  if (!res.ok || body.success === false) throw new Error(body.error ?? 'Request failed');
}
```

For reject, open the existing `ConfirmDialog` with a reason input the same way `RunnerClaimsTab.tsx` does for claim rejection (copy its `confirmReject` state pattern); the plan's test only exercises approve.

- [ ] **Step 5: Run tests, lint, typecheck, react-doctor**

Run: `npx vitest run src/components/incentives && npm run lint && npx tsc --noEmit && npx -y react-doctor@latest . --score`
Expected: pass, clean, 100.

- [ ] **Step 6: Commit**

```bash
git add src/components/incentives/time-record
git commit -m "feat(claims): receipt shows visit numbers, amendment chain, remarks and pending deltas"
```

---

## Task 12: Statement / Excel columns

**Files:**
- Modify: `src/server/timesheet/statement.ts`, `src/server/timesheet/export.ts`
- Test: `src/server/timesheet/statement.test.ts`

- [ ] **Step 1: Failing test**

Add to `statement.test.ts`:

```ts
  it('line rows carry visit, amendment, reason and remarks columns', () => {
    const receipt = { ...baseReceipt, lines: [{ ...jobLine, visitSeq: 2, remarks: 'customer waited', amendments: [{ fromDetails: 1, toDetails: 2, by: 'Yusni', at: '2026-10-05T06:37:00.000Z', reason: 'second car', via: 'MOBILE' }] }] };
    const [row] = statementRows([day], [receipt]);
    expect(row).toMatchObject({ visit: '02', amended: '1 → 2', changeReason: 'second car', remarks: 'customer waited' });
  });
```

(`baseReceipt`, `jobLine`, `day` are whatever fixtures the file already builds; reuse their names.)

- [ ] **Step 2: Run to verify fails**

Run: `npx vitest run src/server/timesheet/statement.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`STATEMENT_COLUMNS` becomes `['Date', 'Line', 'Category', 'Job / Slot', 'Visit', 'Evidence', 'Gross $', 'Deduction $', 'Reason', 'Net $', 'Amended', 'Change reason', 'Remarks']`. `StatementRow` gains `visit: string; amended: string; changeReason: string; remarks: string;`. In `lineRows` head: `visit: line.kind === 'JOB' && line.visitSeq ? String(line.visitSeq).padStart(2, '0') : ''`, `amended: line.kind === 'JOB' ? (line.amendments ?? []).map((a) => `${a.fromDetails} → ${a.toDetails}`).join('; ') : ''`, `changeReason: line.kind === 'JOB' ? (line.amendments ?? []).map((a) => a.reason).join('; ') : ''`, `remarks: line.kind === 'JOB' ? line.remarks ?? '' : ''`. Deduction rows, legacy row and totals row set all four to `''`.

`export.ts`: extend `STATEMENT_WIDTHS` with four widths (`8, 14, 32, 32`) in column order and `statementCells(row)` to emit `row.visit` after `ref` and `row.amended, row.changeReason, row.remarks` after `net`. Run `npx vitest run src/server/timesheet/export.test.ts` and fix any header snapshot.

- [ ] **Step 4: Run tests, commit**

Run: `npx vitest run src/server/timesheet`
Expected: pass.

```bash
git add src/server/timesheet/statement.ts src/server/timesheet/statement.test.ts src/server/timesheet/export.ts src/server/timesheet/export.test.ts
git commit -m "feat(claims): statement export lists visit, amendments, reasons and remarks"
```

---

## Task 13: Command Center card — amended badge, chain, CCE Amend dialog

**Files:**
- Modify: `src/app/api/detailing/[id]/claims/route.ts`
- Modify: `src/app/(dashboard)/command-center/_components/ClaimAllowanceCard.tsx`
- Create: `src/app/(dashboard)/command-center/_components/AmendClaimDialog.tsx`
- Test: `src/app/api/detailing/[id]/claims/route.test.ts` (create), `AmendClaimDialog.test.tsx`

- [ ] **Step 1: API returns the effective report + chain per claim**

In the claims GET, after the submissions query, for each submission row load its effective real report (`detailing_reports dr WHERE dr.detailing_job_id = @job_id AND dr.mobile_user_id = @mobile_user_id AND dr.auto_claimed = 0 AND dr.failed_at IS NULL AND dr.superseded_at IS NULL ORDER BY dr.visit_seq, dr.submitted_at`) and the chain (same recursive CTE shape as Task 10, keyed by the effective ids), plus deltas (`FROM fc_runner_submission_deltas WHERE submission_id = @id ORDER BY created_at`). Add to the response row:

```ts
      amendmentCount: r.amendment_count ?? 0,
      reports: [{ id, visitSeq, numberOfDetail, majorJobClaim, totalTripAllowance, remarks, amendments: LineAmendment[] }],
      deltas: [{ id, detailsDelta, amountDelta, reason, approvalStatus }],
```

Test: mock `getReadPool` the same way `daySubmissions.test.ts` does and assert the response contains `reports[0].amendments[0].reason` and `deltas[0].approvalStatus`.

- [ ] **Step 2: Card**

In `ClaimAllowanceCard.tsx`:
- extend `ClaimSubmission` with `amendmentCount: number; reports: ClaimReport[]; deltas: ClaimDelta[]` (define both interfaces in the file).
- next to `<StatusBadge status={s.approvalStatus} />`, when `s.amendmentCount > 0` render `<span className="rounded-sm bg-[var(--color-primary)]/15 px-1.5 py-px text-3xs font-bold uppercase text-[var(--color-primary-dark)]" title={chainTitle(s)}>Amended ×{s.amendmentCount}</span>` where `chainTitle` joins every `reports[].amendments[]` as `` `${a.fromDetails} → ${a.toDetails} · ${a.by ?? '?'} · ${fmtAt(a.at)} · ${a.reason}` `` with `\n`.
- under the grid, list deltas: `` {s.deltas.map((d) => <p key={d.id} className="mt-1 text-2xs text-neutral-600">Δ {d.detailsDelta > 0 ? '+' : ''}{d.detailsDelta} detail · {fmtMoney(d.amountDelta)} · <StatusBadge status={d.approvalStatus} size="sm" /> · “{d.reason}”</p>)} ``.
- add an **Amend** button per effective report when the caller may amend. Gate with the existing permission hook used elsewhere in the dashboard for actions (grep `useCanAction` or `usePermission` under `src/lib/access` / `src/components`; call it with `('incentives', 'ccr-amend')`). The button opens `AmendClaimDialog`.
- bump `staleTime` to `10_000` and add `refetchOnWindowFocus: true` so a mobile amendment shows within seconds.

- [ ] **Step 3: Dialog**

`AmendClaimDialog.tsx`: a `Modal` (reuse `@/components/ui/Modal` or the dialog primitive `DeductDialog` uses) with: current value line (`CRSVC00310-01 · 1 detail`), `<select>` 1..20 for No. of detail (default current), `<textarea>` Reason (required, min 10, counter 0/500), Cancel / Save. On save: `POST /api/detailing/reports/${report.id}/amend` with `{ numberOfDetail, changeReason }`; on success toast `Claim updated · ${prev} → ${next} details`, `invalidateQueries(['job-claims', jobId])`, `invalidateQueries(['timesheet-day'])`, close. Errors show inline (409 text from the API verbatim).

Test (`@testing-library/react`, mock `fetch`): renders with current count, disables Save until the reason has 10 chars, posts the right body, calls `onSaved`.

- [ ] **Step 4: Run, lint, typecheck, commit**

Run: `npx vitest run "src/app/api/detailing/[id]/claims" "src/app/(dashboard)/command-center" && npm run lint && npx tsc --noEmit`
Expected: pass.

```bash
git add "src/app/api/detailing/[id]/claims" "src/app/(dashboard)/command-center/_components"
git commit -m "feat(claims): Command Center card shows amendments and lets CCE amend with a reason"
```

---

## Task 14: Mobile — card carries the effective report; Amend claim sheet

**Files:**
- Modify: `src/server/mobile/detailingCard.ts`, `src/lib/mobile/types.ts`, `src/app/api/mobile/assignments/route.ts`
- Create: `src/app/m/(app)/assignments/detailing/_components/AmendClaimSheet.tsx`
- Modify: `src/app/m/(app)/assignments/detailing/page.tsx`
- Modify: `src/lib/offline/queryPersistence.ts` (`QUERY_CACHE_BUSTER` → `'v6'`)
- Test: `AmendClaimSheet.test.tsx`, `src/app/api/mobile/assignments/route.test.ts` (extend if present)

- [ ] **Step 1: Card type**

`src/lib/mobile/types.ts` `DetailingCard`: add

```ts
  /** This CCR's effective (un-amended) filed report for the card's visit; absent on older cached cards. */
  effectiveReport?: {
    id: string;
    visitSeq: number | null;
    numberOfDetail: number;
    majorJobClaim: string | null;
    totalTripAllowance: number;
    /** false once the claim is APPROVED-and-locked or the report is a failed-visit row. */
    amendable: boolean;
    claimStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
  } | null;
```

Mirror the same field on the server `DetailingCard` interface in `src/server/mobile/detailingCard.ts`.

- [ ] **Step 2: Populate it in the assignments route (completed tab only)**

In `src/app/api/mobile/assignments/route.ts`, inside the `completedOnly` branch after the cards are built and `expandCompletedVisits` has run, load once for the caller:

```ts
      const reportsRes = await pool
        .request()
        .input('user', sql.NVarChar(100), mobileUser.id)
        .query<{ id: string; detailing_job_id: string; visit_seq: number | null; number_of_detail: number | null; major_job_claim: string | null; total_trip_allowance: number | null; approval_status: string | null }>(`
          SELECT dr.id, dr.detailing_job_id, dr.visit_seq, dr.number_of_detail, dr.major_job_claim, dr.total_trip_allowance, s.approval_status
          FROM detailing_reports dr
          LEFT JOIN fc_runner_submissions s ON s.job_id = dr.detailing_job_id AND s.mobile_user_id = dr.mobile_user_id
          WHERE dr.mobile_user_id = @user AND dr.auto_claimed = 0 AND dr.failed_at IS NULL AND dr.superseded_at IS NULL
            AND dr.detailing_job_id IN (${completedIds.map((_, i) => `@j${i}`).join(', ')})
        `);
```

(bind each `@j${i}` with `.input(`j${i}`, sql.NVarChar(100), id)` before `.query`; cap at 500 ids, slice beyond). Then for each DETAILING card pick the row with matching `detailing_job_id` and `visit_seq === card.assignedPairSeq` (fallback: the only row for that job when `visit_seq` is null) and set `card.effectiveReport = { id, visitSeq, numberOfDetail: Number(number_of_detail ?? 1), majorJobClaim, totalTripAllowance: Number(total_trip_allowance ?? 0), amendable: true, claimStatus }`; cards with no row get `effectiveReport: null`.

- [ ] **Step 3: Sheet component (failing test first)**

Test:

```tsx
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AmendClaimSheet from './AmendClaimSheet';

describe('AmendClaimSheet', () => {
  it('requires a 10+ char reason and submits the new count', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<AmendClaimSheet open current={{ numberOfDetail: 1 }} onClose={() => {}} onSubmit={onSubmit} submitting={false} error={null} />);
    const save = screen.getByRole('button', { name: /save amendment/i });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/no\. of detail/i), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText(/reason for change/i), { target: { value: 'customer added a second car' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(onSubmit).toHaveBeenCalledWith({ numberOfDetail: 2, changeReason: 'customer added a second car' });
  });
});
```

Component:

```tsx
'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import { NUM_DETAIL_OPTIONS } from './constants';

const MIN_REASON = 10;

/** Bottom sheet: change No. of detail on a filed visit with a mandatory reason. */
export default function AmendClaimSheet({
  open, current, onClose, onSubmit, submitting, error,
}: {
  open: boolean;
  current: { numberOfDetail: number };
  onClose: () => void;
  onSubmit: (patch: { numberOfDetail: number; changeReason: string }) => Promise<void>;
  submitting: boolean;
  error: string | null;
}) {
  const [count, setCount] = useState(String(current.numberOfDetail));
  const [reason, setReason] = useState('');
  if (!open) return null;
  const trimmed = reason.trim();
  const changed = parseInt(count, 10) !== current.numberOfDetail;
  const canSave = changed && trimmed.length >= MIN_REASON && !submitting;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="amend-claim-title" className="fixed inset-0 z-50 flex items-end bg-charcoal/50">
      <div className="w-full rounded-t-2xl bg-[var(--color-surface)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <h2 id="amend-claim-title" className="crm-page-title text-lg">Amend claim</h2>
        <p className="mt-1 text-sm text-neutral-600">Filed as {current.numberOfDetail} detail{current.numberOfDetail === 1 ? '' : 's'}. The change is recorded with your reason for the approver.</p>
        <label htmlFor="amend-count" className="label-th mt-4 block">No. of Detail ($2)</label>
        <select id="amend-count" value={count} onChange={(e) => setCount(e.target.value)} className="mt-1.5 h-11 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm">
          {NUM_DETAIL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <label htmlFor="amend-reason" className="label-th mt-4 block">Reason for change</label>
        <textarea id="amend-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500}
          placeholder="e.g. customer added a second car on site"
          className="mt-1.5 w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm" />
        <p className="mt-1 text-2xs text-neutral-500">{trimmed.length < MIN_REASON ? `${MIN_REASON - trimmed.length} more characters needed` : `${trimmed.length}/500`}</p>
        {error && <p role="alert" className="mt-2 text-sm text-[var(--color-danger)]">{error}</p>}
        <div className="mt-4 flex gap-2">
          <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="button" size="lg" className="flex-1" loading={submitting} disabled={!canSave}
            onClick={() => void onSubmit({ numberOfDetail: parseInt(count, 10), changeReason: trimmed })}>
            Save amendment
          </Button>
        </div>
      </div>
    </div>
  );
}
```

Check `Button`'s prop names (`variant`, `size`, `loading`) against `src/components/ui/Button.tsx` and adjust.

- [ ] **Step 4: Page wiring**

In `page.tsx`: when the card is loaded with `card.effectiveReport?.amendable` and the form is `locked` (completed view), render under the Claim / Allowance section a `<Button variant="secondary" onClick={() => setAmendOpen(true)}>Amend claim</Button>` and the sheet. Submit handler:

```ts
  async function submitAmendment(patch: { numberOfDetail: number; changeReason: string }) {
    const report = card?.effectiveReport;
    if (!report) return;
    setAmendError(null);
    setAmendSubmitting(true);
    try {
      const clientReportId = genId();
      const outcome = await submitOrQueue<{ reportId: string; current: { numberOfDetail: number } }>({
        id: `amend:${report.id}:${clientReportId}`,
        url: `/api/mobile/detailing-reports/${encodeURIComponent(report.id)}/amend`,
        body: { ...patch, clientReportId },
        kind: 'detailing-report-amend',
        conflictOn409: true,
        scope: `detailing:${assignmentId}`,
      });
      if (outcome.status === 'conflict') throw new MobileApiError('This report was already amended — reload and try again', 409);
      setFlash(`Claim updated · ${report.numberOfDetail} → ${patch.numberOfDetail} details`, 'success');
      await queryClient.invalidateQueries({ queryKey: ['assignments'] });
      setAmendOpen(false);
      router.replace(homePath);
    } catch (err) {
      setAmendError(err instanceof MobileApiError ? err.message : 'Amendment failed. Please try again.');
    } finally {
      setAmendSubmitting(false);
    }
  }
```

`genId` comes from `@/lib/mobile/client`. If `submitOrQueue`'s `kind` is a closed union, add `'detailing-report-amend'` to it in `src/lib/offline/submitOrQueue.ts` (and to the queue replay allow-list if one exists; grep `'detailing-report'` there).

- [ ] **Step 5: Bump the persisted cache**

`src/lib/offline/queryPersistence.ts`: `QUERY_CACHE_BUSTER = 'v6'` (card shape changed).

- [ ] **Step 6: Run everything**

Run: `npx vitest run "src/app/m" "src/app/api/mobile/assignments" src/lib/offline && npm run lint && npx tsc --noEmit && npx -y react-doctor@latest . --score`
Expected: pass, clean, 100.

- [ ] **Step 7: Commit**

```bash
git add src/server/mobile/detailingCard.ts src/lib/mobile/types.ts src/app/api/mobile/assignments/route.ts "src/app/m/(app)/assignments/detailing" src/lib/offline
git commit -m "feat(claims): mobile Amend claim sheet on filed visits (offline-safe, reason required)"
```

---

## Task 15: Auto-claim per visit

**Files:**
- Modify: `src/server/detailing/autoClaim.ts`, its two callers (`api/mobile/assignments/[id]/scope-completed/route.ts`, `api/mobile/assignments/[id]/return/route.ts`)
- Test: `src/server/detailing/autoClaim.test.ts`

- [ ] **Step 1: Failing test**

Create (or extend) `autoClaim.test.ts` with a routed-pool mock like Task 4's:

```ts
  it('inserts one auto row per visit with its own date and visit_seq', async () => {
    const { pool, calls } = makePool((q) => q.includes('auto_claimed = 1') && q.includes('visit_seq = @seq') ? [] : q.includes('fc_runner_rates') ? [{ amount_sgd: 2 }] : q.includes('FROM fc_detailing_jobs') ? [{ vehicle_number: 'SMR1', detail_id: 'CRSVC1' }] : q.includes('SUM(number_of_detail)') ? [{ numDetails: 2, tripTotal: 4 }] : []);
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit({ jobId: 'J1', mobileUserId: 'U1', email: 'c@gb.com', fullName: null, visitSeq: 2 });
    const insert = calls.find((c) => /INSERT INTO detailing_reports/.test(c.query))!;
    expect(insert.inputs).toMatchObject({ seq: 2 });
    expect(insert.query).toMatch(/visit_seq/);
    expect(calls.some((c) => /number_of_detail = COALESCE\(number_of_detail, 0\) \+ 1/.test(c.query))).toBe(false);
  });

  it('skips when a real report already exists for this visit', async () => {
    const { pool, calls } = makePool((q) => q.includes('auto_claimed = 0') ? [{ id: 'r1' }] : []);
    m.getPool.mockResolvedValue(pool);
    await autoClaimScopeVisit({ jobId: 'J1', mobileUserId: 'U1', email: 'c@gb.com', fullName: null, visitSeq: 2 });
    expect(calls.some((c) => /INSERT INTO detailing_reports/.test(c.query))).toBe(false);
  });
```

- [ ] **Step 2: Run to verify fails**, then **Step 3: Implement**

- Add `visitSeq: number | null` to the args.
- Real-report guard: `AND (@seq IS NULL OR dr.visit_seq = @seq OR dr.visit_seq IS NULL)` with `.input('seq', sql.Int, args.visitSeq)`, plus the effective predicate from Task 9.
- Replace the "existing auto row → UPDATE +1" block with: look up `SELECT TOP 1 id FROM detailing_reports WHERE detailing_job_id=@job AND mobile_user_id=@user AND auto_claimed=1 AND failed_at IS NULL AND superseded_at IS NULL AND ((@seq IS NULL AND visit_seq IS NULL) OR visit_seq = @seq)`; if found, return (already claimed this visit); else INSERT a new row with `visit_seq = @seq`, `detail_date = CAST(GETDATE() AS DATE)`, `number_of_detail = 1`, `total_trip_allowance = @rate`.
- Totals query for the AUTO claim: add `AND superseded_at IS NULL`.
- Callers: pass `visitSeq` = the pair seq they already resolve (`scope-completed` reads the pair it completes; grep `seq` in each route and pass `pair.seq ?? null`).
- Update the doc comment at the top of the file to describe one row per visit.

- [ ] **Step 4: Run tests, commit**

Run: `npx vitest run src/server/detailing "src/app/api/mobile/assignments"`
Expected: pass.

```bash
git add src/server/detailing/autoClaim.ts src/server/detailing/autoClaim.test.ts "src/app/api/mobile/assignments/[id]"
git commit -m "fix(claims): one auto-claim row per visit with its own date and visit_seq"
```

---

## Task 16: Runner Claims list — Amended filter

**Files:**
- Modify: `src/app/api/runner/submissions/route.ts`, `src/components/incentives/runner-claims/types.ts`, `src/components/incentives/RunnerClaimsTab.tsx`

- [ ] **Step 1:** In the list route's SELECT add `s.amendment_count`, and when `searchParams.get('amended') === '1'` push `'s.amendment_count > 0'` into `where`. Map `amendmentCount: r.amendment_count ?? 0` onto the row.
- [ ] **Step 2:** `ClaimListRow` gains `amendmentCount: number`. In `RunnerClaimsTab.tsx` add a filter chip **Amended** that sets `params.set('amended', '1')` (follow how the existing `status` chip sets params) and, in the details column, render `{row.numDetails}{row.amendmentCount > 0 && <span className="ml-1 text-3xs font-bold uppercase text-[var(--color-primary-dark)]">amended ×{row.amendmentCount}</span>}`.
- [ ] **Step 3:** Run: `npx vitest run src/components/incentives "src/app/api/runner/submissions" && npm run lint && npx tsc --noEmit`. Commit:

```bash
git add src/app/api/runner/submissions/route.ts src/components/incentives/runner-claims/types.ts src/components/incentives/RunnerClaimsTab.tsx
git commit -m "feat(claims): Amended filter and badge on the Runner Claims list"
```

---

## Task 17: E2E on UAT + rollout

**Files:**
- Create: `tests/e2e/claim-amendment.spec.ts`

- [ ] **Step 1: Spec (credential-gated, read-mostly)**

```ts
import { authedTest, expect, skipWithoutCredentials } from './fixtures';

// Needs a job id with a filed PENDING claim on the target env:
//   E2E_AMEND_JOB_ID=<fc_detailing_jobs.id>
authedTest.describe('claim amendment (web)', () => {
  authedTest.beforeEach(({}, testInfo) => {
    skipWithoutCredentials(testInfo);
    testInfo.skip(!process.env.E2E_AMEND_JOB_ID, 'E2E_AMEND_JOB_ID not set');
  });

  authedTest('amending via the API bumps the card count and the receipt shows the chain', async ({ page }) => {
    const jobId = process.env.E2E_AMEND_JOB_ID!;
    const before = await page.request.get(`/api/detailing/${jobId}/claims`);
    expect(before.ok()).toBe(true);
    const claim = (await before.json()).data[0];
    const report = claim.reports[0];
    const next = report.numberOfDetail >= 20 ? 1 : report.numberOfDetail + 1;

    const res = await page.request.post(`/api/detailing/reports/${report.id}/amend`, {
      data: { numberOfDetail: next, changeReason: `e2e amendment ${new Date().toISOString()}` },
    });
    expect(res.status()).toBe(200);

    const after = await page.request.get(`/api/detailing/${jobId}/claims`);
    const updated = (await after.json()).data[0];
    expect(updated.amendmentCount).toBeGreaterThanOrEqual(claim.amendmentCount + 1);
    expect(updated.reports[0].numberOfDetail).toBe(next);
    expect(updated.reports[0].amendments[0]).toMatchObject({ toDetails: next });
  });
});
```

This writes to the environment's DB (one amendment per run) — run it on UAT only, never on PROD.

- [ ] **Step 2: Gates**

Run: `npm run lint && npx tsc --noEmit && npm test && npx -y react-doctor@latest . --score`
Expected: clean, all green, 100. `npm run build` is gated by CI on this Mac.

- [ ] **Step 3: Commit, push UAT, migrate UAT, verify**

```bash
git add tests/e2e/claim-amendment.spec.ts
git commit -m "test(e2e): claim amendment via the web API"
```

Then (user runs or signs off each): fast-forward `main` in the `fleetops-start-vehicle-choice` worktree, `git push uat main`, rebuild UAT, `npx tsx scripts/add-claim-amendments.ts --backfill` against UAT (same DB as dev, so already applied), `npx tsx scripts/seed-access-control-v2.ts` for the new grant (check its flags first), then:

```bash
E2E_BASE_URL=https://fleetopsuat.goldbell.com.sg:4010 E2E_EMAIL=... E2E_PASSWORD=... E2E_AMEND_JOB_ID=... npx playwright test --workers=1
```

- [ ] **Step 4: PROD** — only with explicit sign-off: push `origin main`, run the migration with `--backfill` and the grant seed on PROD, rebuild.

---

## Self-review

- **Spec coverage:** data model (T1, T2), projection + status rules + deltas (T4, T8), amend flow + endpoints + permission (T6, T7), mobile UI (T14), web card (T13), receipt (T10, T11), statement (T12), runner claims filter (T16), riding-along fixes (T5 failed-visit claim, T15 auto-claim, T9 effective predicate everywhere), tests + rollout (T17). Spec's "fresh PENDING claim on REJECTED" replaced by reopen (documented at top).
- **Placeholders:** none; where the plan asks the engineer to grep (hook name for permissions, `Button` props, `kind` union), the fallback is stated.
- **Type consistency:** `ClaimExecutor` (T4) reused by T6; `LineAmendment` / `LinePendingDelta` (T10) reused by T11–T13; `amendSchema` (T7) shared by both routes; `effectiveReportPredicate` / `EFFECTIVE_REPORT_SQL` (T2) used in T4, T9, T10, T15; `AmendError.status` is `403 | 404 | 409`.
