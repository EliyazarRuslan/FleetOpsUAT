---
phase: 01-engine-integrity
plan: 02
subsystem: testing
tags: [vitest, mssql, workflow-engine, transactions, mocking]

# Dependency graph
requires:
  - phase: 01-engine-integrity
    provides: workflow engine core (engine.ts, repository.ts, assignment.ts, projections) that this plan adds test coverage for
provides:
  - First automated test suite for src/server/workflow/engine.ts (decide()/approve/reject/cancel/startInstance)
  - Reusable function-based sql.Transaction/sql.Request constructor mock pattern for future workflow test files
affects: [01-03 (any remaining engine-integrity plan), phase-2 (SLA/escalation on decide()), phase-3/4 (new object types routed through decide())]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "sql.Transaction/sql.Request must be mocked with `function` implementations (not arrow functions) — vitest 4.1.8's tinyspy-based mock enforces [[Construct]] semantics and throws 'is not a constructor' for arrow-function mockImplementation bodies used with `new`"
    - "vi.resetAllMocks() (not vi.clearAllMocks()) in beforeEach when tests chain .mockResolvedValueOnce() across describes, to avoid once-queue leakage between tests"

key-files:
  created:
    - src/server/workflow/engine.test.ts
  modified: []

key-decisions:
  - "Deviated from RESEARCH.md/PATTERNS.md's literal arrow-function mock sketch (`Transaction: vi.fn().mockImplementation(() => makeTx())`) — verified against the installed vitest 4.1.8 that arrow-function implementations throw `TypeError: ... is not a constructor` when the mock is invoked via `new`; switched to named `function` expressions, which are constructible"
  - "Switched beforeEach reset from vi.clearAllMocks() to vi.resetAllMocks() after observing once-queued mock values leaking into subsequent tests, then re-seeded the sql.Transaction/sql.Request constructor implementations and default repo/assignment/projection resolved values every beforeEach"

patterns-established:
  - "Pattern: function-based (not arrow) mockImplementation for any `new sql.X(...)` constructor mock in this codebase's test suite"

requirements-completed: [INTEG-02, INTEG-04, INTEG-05]

# Metrics
duration: 25min
completed: 2026-07-12
---

# Phase 1 Plan 2: Workflow Engine Test Suite Summary

**First automated test suite for `src/server/workflow/engine.ts` — 15 vitest cases covering decide() approve/reject/cancel transitions, terminal/invalid-step guards, startInstance's concurrent-race idempotency, and a keystone atomicity test proving a projector throw rolls back the same transaction (commit never called, rollback called once).**

## Performance

- **Duration:** ~25 min
- **Started:** 2026-07-12T07:00:00Z (approx, from init)
- **Completed:** 2026-07-12T07:07:00Z
- **Tasks:** 2 completed
- **Files modified:** 1 (new file)

## Accomplishments
- Built a transactional mock harness for `@/lib/db` that correctly stubs `sql.Transaction`/`sql.Request` as constructible mocks (the repo's first test to open its own `sql.Transaction`)
- 9 tests covering `decide()`'s approve/reject transition branches (terminal vs non-terminal next step), the non-pending status guard, missing-instance/missing-step guards, the `ASSIGNED_ELSEWHERE` permission guard, and `cancel()`'s happy path + non-pending guard
- 6 tests covering `startInstance`'s idempotent short-circuit, its 2627/2601 unique-violation race recovery (re-reading the winning instance), a negative case for non-unique errors, and the INTEG-05 atomicity keystone test (projector throw → `tx.commit` never called, `tx.rollback` called exactly once, `success:false`)

## Task Commits

Each task was committed atomically:

1. **Task 1: Transactional mock harness + decide() transition + guard tests (INTEG-02)** - `19f6e05` (test)
2. **Task 2: startInstance race recovery + decide() rollback-on-projector-throw tests (INTEG-04, INTEG-05)** - `aa51ca3` (test)

**Plan metadata:** (this commit, pending)

## Files Created/Modified
- `src/server/workflow/engine.test.ts` - New file. 15 tests across 4 `describe` blocks (`decide (approve/reject)`, `cancel`, `startInstance idempotency & race`, `atomicity (INTEG-05)`), 388 lines.

## Decisions Made
- **Arrow-function mock bodies for `sql.Transaction`/`sql.Request` do not work under the installed vitest (4.1.8)** — a small reproduction (`new (vi.fn().mockImplementation(() => ({...})))()`) confirmed `TypeError: () => ({...}) is not a constructor`, because arrow functions have no `[[Construct]]` internal method and this vitest/tinyspy version enforces that strictly when the mock is invoked with `new`. Fixed by using named `function` expressions (`function TransactionImpl() { return makeTx(); }`) for every constructor-shaped mock, both in the `vi.mock('@/lib/db', ...)` factory and in the per-test `beforeEach` override. This directly affects any future workflow test file (e.g. a planned `assignment.test.ts` does not need this since `assignment.ts` has no transaction, but any future test opening `new sql.Transaction`/`new sql.Request` must follow the `function`, not arrow, convention.
- **Switched `beforeEach` reset from `vi.clearAllMocks()` to `vi.resetAllMocks()`** — with `clearAllMocks()`, `.mockResolvedValueOnce()` queues set in one test occasionally carried into the next test's calls, causing correct-looking code to read the wrong step/instance. `resetAllMocks()` clears all queued/once implementations reliably; the trade-off is that the `sql.Transaction`/`sql.Request` constructor implementations (originally set once in the `vi.mock` factory) must be re-established every `beforeEach`, which the harness already does.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Arrow-function `mockImplementation` for `sql.Transaction`/`sql.Request` threw `TypeError: ... is not a constructor`**
- **Found during:** Task 1, first `npx vitest run` pass
- **Issue:** RESEARCH.md/PATTERNS.md's code sketch used arrow functions (`Transaction: vi.fn().mockImplementation(() => makeTx())`), which is broken under the installed vitest 4.1.8 — arrow functions cannot be used as `[[Construct]]` targets, and this version's mock implementation enforces that at call time when the code under test does `new sql.Transaction(pool)`.
- **Fix:** Replaced both the `vi.mock('@/lib/db', ...)` factory's `Transaction`/`Request` mock bodies and the per-test `beforeEach` overrides with named `function` expressions (verified via an isolated repro test before applying the fix).
- **Files modified:** `src/server/workflow/engine.test.ts`
- **Verification:** `npx vitest run src/server/workflow/engine.test.ts` — all 15 tests pass; `npx tsc --noEmit` clean; `npx eslint src/server/workflow/engine.test.ts` clean.
- **Committed in:** `19f6e05` (Task 1 commit — the fix was applied before the first commit, so no separate fix-up commit was needed)

**2. [Rule 1 - Bug] `vi.clearAllMocks()` let queued `.mockResolvedValueOnce()` values leak across tests**
- **Found during:** Task 1/2, iterative test runs — several tests unrelated to the once-queue setup were failing with "Failed to approve/cancel item" (an unexpected error swallowed by `decide()`'s outer catch)
- **Issue:** `vi.clearAllMocks()` resets call history but not queued once-implementations reliably across all mocks in this vitest version, so a later test's default `mockResolvedValue()` was sometimes shadowed by an earlier test's leftover `.mockResolvedValueOnce()` entry.
- **Fix:** Switched `beforeEach` to `vi.resetAllMocks()` and re-seeded every default (constructor mocks, `canActOnInstance`, `getProjection`, `getInstanceById`, `getStep`) at the top of `beforeEach`.
- **Files modified:** `src/server/workflow/engine.test.ts`
- **Verification:** Full 15/15 pass, run twice to confirm no order-dependent flakiness.
- **Committed in:** `19f6e05`, `aa51ca3` (both commits reflect the corrected harness)

---

**Total deviations:** 2 auto-fixed (both Rule 1 — bugs discovered while building the test harness itself, not in `engine.ts`)
**Impact on plan:** Both fixes were necessary to make the test suite actually exercise the code paths it claims to (a silently-broken mock is a false-green regression net, which the plan's own threat model — T-01-05 — explicitly calls out as a risk to guard against). No scope creep: no production code (`engine.ts`, `repository.ts`, `assignment.ts`, `projections/*`) was touched.

## Issues Encountered
None beyond the two auto-fixed harness bugs documented above.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- `src/server/workflow/engine.ts` now has a working, corpus-verified transactional mock harness (function-based `sql.Transaction`/`sql.Request` constructors) that any subsequent workflow test file (e.g. a planned `assignment.test.ts` per RESEARCH.md's Open Question 2, or a `customerBill.test.ts` for the INTEG-01 fix) can reuse or adapt.
- INTEG-02, INTEG-04, and INTEG-05 are now regression-tested; the atomicity keystone test (INTEG-05) will catch any future regression that reintroduces a projector opening its own `getPool()` connection instead of using `ctx.request`.
- No blockers for the remainder of Phase 1 or subsequent phases.

---
*Phase: 01-engine-integrity*
*Completed: 2026-07-12*

## Self-Check: PASSED

- FOUND: src/server/workflow/engine.test.ts
- FOUND: .planning/phases/01-engine-integrity/01-02-SUMMARY.md
- FOUND commit: 19f6e05 (Task 1)
- FOUND commit: aa51ca3 (Task 2)
- FOUND commit: 5a56809 (docs: SUMMARY)
