# Additional Major Job Claim — tier eligibility

**Date:** 2026-09-29
**Status:** Approved (decisions below confirmed with the user)
**Surfaces:** mobile detailing form Claim section, `POST /api/mobile/detailing-reports`,
mobile `failed` route, planner FAILED tick (detailing PATCH), runner-link `submit-claim`

## Rules

A CCR/SRT may claim $12 / $25 / $40 on a visit only when BOTH hold:

1. **5th visit onwards** — the visit is their 5th or later visit of the SGT day.
   "Visits of the day" = this person's visits that were **completed** (pair
   `completedAt`) or **failed** (`failures[].at`) that day, across all jobs,
   ordered by that time. The visit being claimed counts itself.
2. **Off-hours start** — the visit's CCR **Start** time (pair `startedAt`) is
   before 09:00 or from 16:30 SGT.

Tier by outcome (exactly one is allowed):

| Outcome | 5th visit | 6th+ visit |
|---|---|---|
| FAILED (customer cancelled mid-way) | $12 | $12 |
| Completed in full | $25 | $40 |

$32 (SRT-only, recovery jobs) is not governed by these rules.

## Decisions

- **Failed → automatic $12.** A failed visit ends the CCR's form, so nobody can
  pick a tier. When a visit is marked FAILED (mobile Failed button OR planner
  tick) and the rules hold, a PENDING $12 claim is written for that CCR
  (`fc_runner_submissions`, finance still approves) and a `CLAIM_AUTO_FAILED`
  row lands in the job History.
- **Ineligible tier on submit → report still files.** The server recomputes
  eligibility. A tier that is not allowed is lowered to the allowed one when
  that is cheaper, otherwise dropped; `totalTripAllowance` is adjusted to
  match; a `CLAIM_TIER_ADJUSTED` History row says why. The report is never
  rejected over a tier, so an offline-queued report never sticks in Sync.
- **Runner link** (`/r/[token]` claim form) applies the same rules; the CCR is
  identified by FleetOps login email when signed in, else the token's
  `runner_name`. Unidentifiable → tier dropped.
- **Mobile UI** asks the server for eligibility
  (`GET /api/mobile/assignments/[id]/claim-eligibility`). Only the allowed tier
  is selectable; the others are disabled with the reason (visit number, start
  time). Offline / unknown → tiers disabled with "needs a connection". A tier
  restored from a draft that is no longer allowed is cleared.
- **Failure identity.** `failures[]` entries gain `ccrEmail` (both writers,
  whitelisted in the planner PATCH parser) so failed visits are matched by
  email; legacy entries fall back to the name.
- 16:30 exactly counts as off-hours ("from 4:30pm").

## Add-on: failed-visit $2 (paid unless deducted)

A failed visit used to pay nothing. Now every failed visit (mobile Failed
button or planner FAILED tick, with a CCR on it) files its own auto
`detailing_reports` row: 1 detail × $2, plus the $12 tier when eligible
(one row carries both). The row is flagged `failed_at` / `failed_by` /
`failure_reason` and is never merged into, or deleted with, the
scope-completed auto rows or a later filed report.

Timesheet → day receipt shows it as a normal job line with **FAILED** and a
**Review** tag, and a sub-line: *Failed 14:05 by Ravi Kumar (CCR) · "reason"*.
The CCE either taps **OK ✓** (kept; `failure_reviewed_at/_by`) or uses the
existing **DEDUCT** with a reason — a deduction also counts as reviewed.
Monthly totals already sum `detailing_reports`, so they include it.

Migration: `scripts/add-report-failure-columns.ts` (detailing_reports) must
run on each database before this code deploys.
