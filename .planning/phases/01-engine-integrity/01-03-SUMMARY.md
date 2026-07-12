---
phase: 01-engine-integrity
plan: 03
subsystem: testing
tags: [vitest, workflow-engine, authorization, rbac, delegation]

# Dependency graph
requires: []
provides:
  - "assignment.test.ts covering canActOnInstance's 5-rule precedence (super_admin, pinned assignee, PERSON, ROLE, GROUP)"
  - "Regression proof that single-hop delegate expansion (pinned-assignee delegate, GROUP-member delegate) is locked to current behavior"
affects: [engine-test-suite, workflow-authorization]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "vi.hoisted() + vi.mock('./repository') module-boundary mock for pure authorization functions (mirrors fieldPermissions.test.ts convention)"

key-files:
  created:
    - src/server/workflow/assignment.test.ts
  modified: []

key-decisions:
  - "Scoped delegate testing to single-hop only per RESEARCH.md Open Question 1 — the code (getActiveDelegateUserId/getPrincipalsForDelegate) does not implement transitive delegation, so no delegate-of-a-delegate test was added"
  - "Added an extra default-deny test (assigneeType: null) beyond the plan's 5-rule matrix, to prove the function's final fallthrough branch is also covered"

patterns-established:
  - "Pure-function authorization tests mock only the repository module boundary, never internal branches — assert on canActOnInstance's return value directly"

requirements-completed: [INTEG-03]

# Metrics
duration: 8min
completed: 2026-07-12
---

# Phase 01 Plan 03: canActOnInstance Precedence Test Suite Summary

**14-case Vitest suite locking canActOnInstance's 5-rule first-match-wins precedence (super_admin, pinned assignee + delegate, PERSON + delegate, ROLE, GROUP + delegate) plus the default-deny fallthrough, using a mocked `./repository` boundary.**

## Performance

- **Duration:** 8 min
- **Started:** 2026-07-12T06:54:00Z
- **Completed:** 2026-07-12T07:02:27Z
- **Tasks:** 1 completed
- **Files modified:** 1

## Accomplishments
- Created `src/server/workflow/assignment.test.ts` with `makeInstance`/`makeStep` factory helpers matching `WorkflowInstance`/`WorkflowStep` exactly (satisfies `tsc --noEmit`)
- 14 test cases: a positive and negative assertion for every one of the 5 precedence rules, plus two single-hop delegate cases (pinned-assignee delegate, GROUP-member delegate) and a default-deny fallthrough case
- Verified `npx vitest run src/server/workflow/assignment.test.ts` (14/14 passed), `npx tsc --noEmit` (clean), and `npx eslint src/server/workflow/assignment.test.ts` (clean)

## Task Commits

Each task was committed atomically:

1. **Task 1: canActOnInstance 5-rule precedence + delegate-expansion tests (INTEG-03)** - `2f1fef6` (test)

**Plan metadata:** (this commit, SUMMARY.md only — STATE.md/ROADMAP.md owned by orchestrator)

## Files Created/Modified
- `src/server/workflow/assignment.test.ts` - 14-case suite covering `canActOnInstance`'s 5-rule precedence, single-hop delegate expansion (pinned-assignee + GROUP-member), and the default-deny fallthrough; mocks `./repository`'s `getActiveDelegateUserId`/`getPrincipalsForDelegate`/`listGroupMemberIds` via `vi.hoisted` + `vi.mock`

## Decisions Made
- Followed RESEARCH.md's Open Question 1 recommendation: tested only single-hop delegate expansion, not transitive (delegate-of-a-delegate) chains, since `assignment.ts` does not implement that path
- Added one test beyond the plan's explicit 5-rule matrix — a default-deny case for `assigneeType: null` — to cover the function's final `return false` fallthrough, which the plan's matrix didn't explicitly enumerate but the acceptance criteria's "removing any rule branch fails a test" property benefits from

## Deviations from Plan

None - plan executed exactly as written (with one additive test beyond the minimum matrix, noted above; no behavior or scope change).

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- INTEG-03 is closed: any future edit to `assignment.ts` that flips rule order or widens a rule (e.g. a ROLE step satisfiable by any authenticated user) will fail at least one existing test in this suite.
- This suite is independent of `01-01` (INTEG-01 bug fix) and `01-02` (engine.test.ts) — no shared state, no blockers for either.
- `engine.test.ts` (INTEG-02/04/05, if not already covered by a sibling plan) can reuse this file's `vi.hoisted` + `vi.mock('./repository')` convention directly.

---
*Phase: 01-engine-integrity*
*Completed: 2026-07-12*
