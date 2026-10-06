# Claim amendments: revision ledger for detailing claims

**Date:** 2026-10-06 · **Branch:** `feat/claim-amendments` · **Status:** approved design, implementation pending

## Problem

A CCR (Yusni) changed "No. of detail" from 1 to 2 on the mobile detailing form for
CRSVC00310. Command Center's Claim / Allowance card and the Incentives day receipt
still showed 1.

Root cause, from the code:

1. The count is stored twice and never reconciled.
   `detailing_reports.number_of_detail` gets one row per mobile submit and feeds the
   Incentives receipt, month grid and Excel. `fc_runner_submissions.num_details` is
   one row per (job, CCR) holding the **sum** of that CCR's reports and feeds the
   Command Center card and approval.
2. There is no edit path. A second submit for a filed visit is refused by the
   completion lock (409) or deduped on `clientReportId`; "Save" only writes
   `fc_detailing_jobs.mobile_draft`. Had a second submit landed, the claim would
   read 3, not 2, because the projection sums.
3. Nothing records who changed what, when, or why. The approver (Jia Hui) has no
   way to see a change and its reason on the line she is checking.

Riding-along defects found in the same code path:

- `src/server/detailing/autoClaim.ts` increments `number_of_detail` on the first
  auto row, so a later visit's detail lands on the earlier day, and it skips
  entirely once any real report exists.
- `POST /api/mobile/detailing-reports` deletes every `source='AUTO'` PENDING claim
  for the job/CCR, which includes the failed-visit TIER_1 claim.
- Reports do not carry the visit number, so two visits on one job render as two
  identical `CRSVC00310` lines.

## Goals

- One source of truth for the count, read identically by card, receipt, grid, Excel.
- CCR (mobile) and CCE (web) can amend a filed claim with a mandatory reason.
- Full audit chain: old value, new value, who, when, why. Nothing is overwritten.
- Approver sees amendments and CCR remarks inline on the receipt line.
- Money already approved is never silently changed; post-approval amendments
  surface as a PENDING delta the approver signs separately.
- Multi-visit jobs render as `{ref}-{seq}` lines grouped under the job.

## Non-goals

- Moving claims into the workflow engine (`src/server/workflow/`). This design is
  append-only and projection-based so that migration stays open; it is not done here.
- Changing rates, tiers or the failed-visit rules.
- Amending breakdown/recovery reports (RECOVERY lines are $0 today).

## Data model

### `detailing_reports` (new columns, all nullable, idempotent migration)

| Column | Type | Meaning |
|---|---|---|
| `visit_seq` | INT | Pair seq from `workshop_scopes` at submit time. Backfilled. |
| `supersedes_report_id` | NVARCHAR(100), FK → `detailing_reports.id` | Set on an amendment row (report ids are NVARCHAR, not INT). |
| `superseded_at` | DATETIME | Set on the row that was amended. SGT wall time (`GETDATE()`). |
| `change_reason` | NVARCHAR(500) | Required on amendment rows. |
| `amended_by` | NVARCHAR(255) | Email of the amender (mobile user or web user). |
| `amended_via` | VARCHAR(10) | `'MOBILE'` or `'WEB'`. |

**Effective report** = `superseded_at IS NULL`. One shared SQL fragment,
`EFFECTIVE_REPORT_SQL` in `src/server/detailing/effectiveReports.ts`, is the only
place this predicate is written. Readers: `daySubmissions.loadReports`,
`timesheet.ts` month aggregation, `autoIncentives.ts`, `pulse.ts`, Excel export,
`autoClaim.ts` existence check, claim projection.

Index: `ix_dr_effective (mobile_user_id, detail_date) WHERE superseded_at IS NULL`.

### `fc_runner_submissions` becomes a projection

Columns stay. `num_details`, `major_job_claim`, `total_trip_allowance` are
recomputed from the CCR's effective reports for the job, inside the same
transaction as every report insert or amendment, by
`projectRunnerClaim(tx, jobId, mobileUserId)` in `src/server/claims/projectRunnerClaim.ts`.
Failed-visit pay (`failed_at IS NOT NULL` auto rows, written by `failedVisitClaim.ts` onto the same claim row) is a preserved term in the totals, never dropped by a rewrite.
New column `derived_from_report_ids NVARCHAR(400)` (JSON array) for traceability.
`submitted_at` keeps the first submit; new `projected_at DATETIME` records the last
recompute.

Rules by `approval_status`:

| Status before amend | Effect |
|---|---|
| `PENDING` | Projection updated in place. |
| `APPROVED` | Projection untouched. A delta row is written (below). |
| `REJECTED` | The same row is reopened as `PENDING` with recomputed totals; `approved_by`/`rejection_reason` cleared. (A second row per job+CCR is impossible: unique index `ux_rs_job_user`.) The rejection stays in `fc_audit_log`. |

### `fc_runner_submission_deltas` (new)

| Column | Type |
|---|---|
| `id` | INT IDENTITY PK |
| `submission_id` | INT FK → `fc_runner_submissions.id` |
| `report_id` | NVARCHAR(100) FK → `detailing_reports.id` (the amendment row) |
| `details_delta` | INT |
| `amount_delta` | DECIMAL(12,2) SGD |
| `reason` | NVARCHAR(500) NOT NULL |
| `approval_status` | VARCHAR(10) `'PENDING' / 'APPROVED' / 'REJECTED'` |
| `approved_by`, `approved_at`, `rejection_reason` | as on submissions |
| `created_at` | DATETIME default `GETDATE()` |

Approve/reject endpoints mirror `src/app/api/runner/submissions/[id]/approve|reject`
and reuse `requireModuleAction('incentives', 'ccr-approve' | 'ccr-reject')`.

### Migration

`scripts/add-claim-amendments.ts`, guarded with `IF NOT EXISTS` / `COL_LENGTH`.
Backfills `visit_seq` by ordering each (job, CCR)'s reports by `submitted_at` and
matching against `workshop_scopes` pairs for that CCR; falls back to running
number when pairs are missing. Dev first, then UAT, then PROD, each with explicit
sign-off per `AGENTS.md`.

## Amend flow

### Endpoint

`POST /api/mobile/detailing-reports/[id]/amend` (mobile JWT) and
`POST /api/detailing/reports/[id]/amend` (web session, `requireModuleAction('incentives','ccr-amend')`,
a new catalog action granted to CCE roles). Both call one server function
`amendDetailingReport({ reportId, actor, via, patch, reason, clientReportId })` in
`src/server/detailing/amendReport.ts`.

Body (zod): `numberOfDetail` 1..20, `majorJobClaim` tier CSV (same validation as
submit), `remarks` ≤ 2000, `changeReason` 10..500 required, `clientReportId` uuid
for mobile idempotency.

Transaction:

1. Lock the target row (`WITH (UPDLOCK, ROWLOCK)`). 409 if `superseded_at IS NOT NULL`.
2. 403 if the actor is a mobile user and `mobile_user_id` differs.
3. Insert the amendment row: copy of the target with the patch applied,
   `supersedes_report_id = target.id`, `visit_seq = target.visit_seq`,
   `detail_date = target.detail_date`, `change_reason`, `amended_by`, `amended_via`,
   `submitted_at = GETDATE()`.
4. Stamp `superseded_at = GETDATE()` on the target.
5. `projectRunnerClaim(tx, jobId, mobileUserId)` applies the status rules above
   and writes a delta when the claim is `APPROVED`.
6. Audit row via `src/server/audit.ts` (`detailing_report.amended`).

Idempotency: a mobile amend with a `clientReportId` already present returns the
existing amendment row (same contract as submit). The completion lock is not
consulted; an amendment is not a visit.

Auto-claimed rows (`auto_claimed = 1`) can be amended the same way; the amendment
row carries `auto_claimed = 0`.

### Mobile UI

Filed visit card (`/m/assignments/detailing`): new secondary action **Amend claim**
when the visit has an effective report. Opens the
existing `ClaimAllowanceSection` pre-filled from the effective row, plus a
required **Reason for change** textarea. Submit calls the amend endpoint through
the offline queue (same `clientReportId` discipline). Success toast shows
"Claim updated · 1 → 2 details". Bump `QUERY_CACHE_BUSTER` because the card shape
gains `effectiveReport` and `amendable`.

Amend is offered for PENDING, APPROVED and REJECTED claims (REJECTED reopens
the claim).

### Web UI

`ClaimAllowanceCard` (Command Center, Recovery Completed): **Amend** button for
users with `incentives:ccr-amend`. Same fields, same reason rule. The card reads
the projection and shows an ⓘ badge when any contributing report has
`supersedes_report_id`; hover lists the chain (`1 → 2 · Yusni · 05 Oct 14:37 · reason`).
Approvers see the badge but not the button.

## What the approver sees

### Day receipt (`DayReceiptTable`)

- JOB line label becomes `{jobRef}-{visit_seq:02}`. Lines sharing a `jobRef` are
  grouped under a job header with a subtotal; single-visit jobs render as today.
- Under an amended line, muted sub-rows:
  `↳ amended 1 → 2 · Yusni · 05 Oct 14:37 · "customer added second car"` (one per
  hop in the chain, newest first), and `↳ remarks: …` when the effective report has
  remarks.
- Delta claims render as their own line `+1 detail · $2.00 · PENDING` under the job,
  with inline Approve / Reject for users holding `ccr-approve` / `ccr-reject`.
- Deductions keep targeting the report id; a deduction on a superseded row is
  shown on the superseding line (follow the chain) rather than as an orphan.

### Runner Claims list (`ClaimDetailView` and list)

- Filter chip **Amended** and a count badge. Row shows `2 (was 1)` in the details
  column with the reason on hover.

### Excel statement (`statement.ts`)

Three new columns on line rows: `Visit`, `Amended (old → new)`, `Reason`, plus
`Remarks` from the effective report. Day-total sheet unchanged.

### Month grid / auto-incentives

Read effective rows only. Numbers change for any day that has a superseded row
(they stop double counting). Month-level major-claim dollars come from the
frozen `fc_runner_submissions` row; post-approval amendments surface as deltas
on the receipt line and are paid there only once APPROVED (pending or rejected
deltas are netted out of the line).

## Riding-along fixes

- `autoClaim.ts`: each completed visit inserts its own auto row with its own
  `detail_date` and `visit_seq`; no `+1` on an existing row. The "skip if any real
  report exists" check becomes "skip if a real report exists **for this visit_seq**".
- `detailing-reports/route.ts`: the AUTO-claim cleanup excludes claims whose
  `source` is the failed-visit kind (match on the report rows already protected).

## Error handling

- Every endpoint returns the standard `{ success, data, error }` envelope.
- 400 on schema failure with the first zod issue; 403 on actor mismatch or missing
  grant; 404 unknown report; 409 already superseded or claim-row conflict.
- Transaction rollback on any step; the projection is never left half-written.
- Fire-and-forget audit failures `console.error`, never swallow.

## Testing

- `projectRunnerClaim.test.ts`: sum of effective rows only; superseded excluded;
  PENDING updates in place; APPROVED writes delta and leaves totals; REJECTED
  creates fresh PENDING.
- `amendReport.test.ts`: happy path chain of two amendments; idempotent
  `clientReportId`; 409 on superseded target; 403 on other CCR; rollback when
  projection throws.
- `daySubmissions.test.ts`: grouping by job, `-NN` labels, sub-rows for chain and
  remarks, deduction follows chain.
- `statement.test.ts`: new columns populated.
- `autoClaim.test.ts`: per-visit rows and dates.
- E2E (UAT, authed): file a report with 1, amend to 2 via web, card shows 2 with
  badge, receipt shows `1 → 2` sub-row.
- Gates: `npm run lint`, `npx tsc --noEmit`, `npm test`, CI build, react-doctor 100.

## Rollout

1. Dev DB migration + backfill, run full test suite.
2. Push `uat main`; run the migration on UAT (same DB as dev, already applied),
   run the v2 permission seed, THEN rebuild UAT; E2E authed run.
3. Approver (Jia Hui) checks one amended day on UAT.
4. PROD: migration + seed with sign-off, THEN rebuild.

## Open follow-up (not in this spec)

Migrating `fc_runner_submissions` + deltas into the workflow engine as a projector,
so approvals become workflow tasks with deferrals and SLAs.
