---
phase: 01-engine-integrity
plan: 01
subsystem: workflow-engine
tags: [mssql, transactions, workflow-engine, projector, vitest]

# Dependency graph
requires: []
provides:
  - CUSTOMER_BILL projector mutations run inside the engine's transaction-bound sql.Request (INTEG-01 fixed)
  - Regression test locking the ctx.request-forwarding + log-then-rethrow contract at the projector boundary
affects: [01-02, 01-03, engine-test-suite]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Domain mutation hooks take a trailing `request: sql.Request` param and call `.input().query()` directly on it (matches repository.ts's updateInstanceStep/updateInstanceStatus shape) instead of opening a second getPool() connection"
    - "Projectors forward ctx.request to domain helpers so the domain mutation and workflow state change commit/roll back as one unit"

key-files:
  created:
    - src/server/workflow/projections/customerBill.test.ts
  modified:
    - src/server/customerBills.ts
    - src/server/workflow/projections/customerBill.ts

key-decisions:
  - "Preserved the log-then-rethrow contract in customerBill.ts verbatim; only the call signatures changed"
  - "Updated the customerBill.ts projector's header comment (previously described the pre-fix own-pool behavior) since leaving it would document a now-false architectural claim"

patterns-established:
  - "CUSTOMER_BILL is now aligned with quotation.ts/detailingReopen.ts/userRegistration.ts: every projector mutates its domain table via ctx.request, no exceptions remain"

requirements-completed: [INTEG-01, INTEG-05]

# Metrics
duration: 6min
completed: 2026-07-12
---

# Phase 1 Plan 1: CUSTOMER_BILL Transaction-Atomicity Fix Summary

**Closed the CUSTOMER_BILL projector's second-connection bug by routing `onBillApproved`/`onBillRejected` through the engine's `ctx.request`, with a regression test proving reference-identity forwarding and the log-then-rethrow contract.**

## Performance

- **Duration:** 6 min
- **Started:** 2026-07-12T14:57:06+08:00 (branch check)
- **Completed:** 2026-07-12T15:02:12+08:00
- **Tasks:** 2 completed
- **Files modified:** 2 modified, 1 created

## Accomplishments
- `onBillApproved`/`onBillRejected` in `src/server/customerBills.ts` now accept a trailing `request: sql.Request` parameter and issue their `fc_customer_bills` UPDATE directly on it — no more independent `getPool()` connection that could commit outside the engine's transaction.
- `src/server/workflow/projections/customerBill.ts` forwards `ctx.request` (and updated its header comment, which previously described the now-fixed own-pool behavior as current).
- New `customerBill.test.ts` proves both hooks receive the *same* `ctx.request` object by reference (not just a deep-equal stand-in), and that a rejection from either domain helper is logged then rethrown, and that non-numeric object ids are a no-op.

## Task Commits

Each task was committed atomically:

1. **Task 1: Route bill projector mutations through ctx.request (INTEG-01)** - `b8932d3` (fix)
2. **Task 2: Regression test — projector forwards the shared request and rethrows** - `cb6cc76` (test)

**Plan metadata:** (this commit, SUMMARY.md)

_Note: Task 2 is tagged `tdd="true"` in the plan, but the plan's own task ordering places the implementation fix (Task 1) before the regression test (Task 2) — so the test was written and immediately green against already-fixed code, not run RED-first. It is still a genuine regression lock: reverting Task 1's change (dropping the third/fourth `request` param and the `ctx.request` forwarding) would make the `toBe(fakeRequest)` reference-identity assertions fail._

## Files Created/Modified
- `src/server/customerBills.ts` - `onBillApproved`/`onBillRejected` now take `request: sql.Request` as the last param; UPDATE runs on the injected request instead of a fresh `getPool()` connection
- `src/server/workflow/projections/customerBill.ts` - forwards `ctx.request` as the trailing arg to both domain helpers; header comment updated to describe the fixed behavior
- `src/server/workflow/projections/customerBill.test.ts` - new regression test (6 cases: forwarding + reference identity for approve/reject, rethrow-after-log for approve/reject, no-op for non-numeric id for approve/reject)

## Decisions Made
- Kept the SQL text and `rowsAffected[0] === 0 → throw` guards byte-for-byte identical per the plan's `read_first`/`action` instructions — only the request's origin moved.
- Updated the projector's header doc comment (not just the call sites) since it explicitly described the pre-fix "bill helpers own their own pooled connection" behavior as current architecture; leaving it stale would misinform the next reader per AGENTS.md's engine-integrity intent. This is a same-file, same-task doc correction, not a drive-by refactor.

## Deviations from Plan

None - plan executed exactly as written. The doc-comment update inside `customerBill.ts` is part of Task 1's own file edit (same file, same task), not an out-of-scope change.

## Issues Encountered
None.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- INTEG-01 (the sole transaction-atomicity violator among projectors) is closed; all four object-type projectors (`quotation.ts`, `detailingReopen.ts`, `userRegistration.ts`, `customerBill.ts`) now share the `ctx.request` invariant uniformly.
- Ready for 01-02 (engine test suite: `decide()` transitions, `canActOnInstance` precedence, `startInstance` race recovery, projector rollback atomicity) — the projector-boundary half of INTEG-05 is now test-covered; the engine-level rollback test (per RESEARCH.md's "Testing `decide()` rollback on projector throw" example) remains for that plan.
- No blockers.

---
*Phase: 01-engine-integrity*
*Completed: 2026-07-12*

## Self-Check: PASSED

- FOUND: src/server/customerBills.ts
- FOUND: src/server/workflow/projections/customerBill.ts
- FOUND: src/server/workflow/projections/customerBill.test.ts
- FOUND: b8932d3 (Task 1 commit)
- FOUND: cb6cc76 (Task 2 commit)
