---
phase: 02-sla-escalation-notifications
plan: 02
subsystem: workflow-engine
tags: [workflow-engine, sla, notifications, socket.io, http-bridge, mssql]

# Dependency graph
requires:
  - phase: 02-01
    provides: "types.ts/repository.ts SLA+escalation fields, insertInstance/updateInstanceStep slaMinutes params, notifyWorkflow() HTTP-bridge client"
provides:
  - "engine.ts: due_at computed on step entry via startInstance/decide, never on terminal transitions"
  - "engine.ts: listPendingForUser surfaces dueAt + slaMinutes on every PendingItem"
  - "engine.ts: workflow:pending emitted after startInstance commit; workflow:reassigned emitted after reassign commit -- both strictly post-commit, outside the tx try/catch"
  - "engine.test.ts: SLA due_at threading suite + post-commit-notification suite (rollback-suppresses-notify proven)"
affects: [02-03 (escalation sweep -- can reuse the same post-commit notify placement pattern), 02-04 (socket bridge endpoint consumes these HTTP POSTs), 02-05 (my-approvals UI renders dueAt/slaMinutes and reacts to workflow:pending/reassigned)]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Post-commit notify placement: hoist the mutated value (e.g. `instance`) out of the tx-scoped try block via a `let` declared before `try`, so notifyWorkflow can be called after the try/catch closes but before the function returns -- keeps notify calls provably outside the tx boundary (T-02-05)."
    - "SLA threading is a pure pass-through: engine.ts never computes due_at itself -- it forwards the resolved step's `slaMinutes` to repository functions that already do the SQL-side DATEADD computation (02-01)."

key-files:
  created: []
  modified:
    - src/server/workflow/engine.ts
    - src/server/workflow/engine.test.ts

key-decisions:
  - "startInstance's tx-scoped `const instance = await repo.insertInstance(...)` was refactored to `let instance: WorkflowInstance` declared before the try block, so it remains in scope for the post-commit resolveStepActors/notifyWorkflow calls placed after the try/catch. This was necessary to satisfy the plan's explicit requirement that notify calls sit outside the tx try/catch (mirrors reassign's existing structure, which already had this shape)."

requirements-completed: [SLA-01, SLA-03, NOTIF-01, NOTIF-02]

# Metrics
duration: ~18min
completed: 2026-07-12
---

# Phase 02 Plan 02: Engine SLA Threading + Post-Commit Notifications Summary

**engine.ts now stamps due_at from the entered step's SLA on start and every non-terminal advance, surfaces dueAt/slaMinutes on the pending inbox, and emits workflow:pending/workflow:reassigned over the HTTP bridge strictly after each transaction commits.**

## Performance

- **Duration:** ~18 min
- **Started:** 2026-07-12T14:46:00Z (approx, first read)
- **Completed:** 2026-07-12T15:04:00Z
- **Tasks:** 2/2 completed
- **Files modified:** 2

## Accomplishments

- `startInstance` forwards the resolved start step's `slaMinutes` into `repo.insertInstance`, so `due_at` is computed SQL-side on instance creation (NULL slaMinutes -> NULL due_at).
- `decide()`'s non-terminal APPROVE/REJECT branch threads `nextStep.slaMinutes` into `repo.updateInstanceStep`, re-stamping `due_at` and resetting `escalated_at` on every step advance; terminal transitions never call `updateInstanceStep` at all (verified by a dedicated test, in addition to the pre-existing terminal-branch test).
- `listPendingForUser` now includes `dueAt` (from the instance) and `slaMinutes` (from the cached current step) on every `PendingItem`, giving the inbox UI the data it needs for an overdue/due-soon indicator.
- `startInstance` resolves notification targets via `resolveStepActors(start, instance)` and calls `notifyWorkflow('workflow:pending', { instanceId, objectType, targetUserIds })` immediately after `tx.commit()` -- outside the tx try/catch, so a rolled-back start can never emit.
- `reassign` calls `notifyWorkflow('workflow:reassigned', { instanceId, objectType, targetUserIds: [toUserId], actorUserId })` in the same post-commit position.
- Both notify payloads carry only `instanceId`/`objectType`/`targetUserIds` (+`actorUserId` for reassign) -- no domain data, per the threat model's T-02-06 mitigation.

## Task Commits

1. **Task 1: Compute due_at on step entry + surface dueAt/slaMinutes on the inbox** - `6776662` (feat)
2. **Task 2: Emit workflow:pending (startInstance) and workflow:reassigned (reassign) after commit** - `87ea095` (feat)

_Both tasks are single-commit (no TDD RED/GREEN gating declared on this plan's frontmatter; tests were written and verified alongside each task's implementation)._

## Files Created/Modified

- `src/server/workflow/engine.ts` - `startInstance` forwards `start.slaMinutes` to `insertInstance` and, after commit, resolves actors + emits `workflow:pending`; `decide()`'s non-terminal branch forwards `nextStep.slaMinutes` to `updateInstanceStep`; `listPendingForUser` pushes `dueAt`/`slaMinutes` per item; `reassign` emits `workflow:reassigned` after commit. Imports `resolveStepActors` from `./assignment` and `notifyWorkflow` from `./notify`.
- `src/server/workflow/engine.test.ts` - Extended the existing function-based `sql.Transaction`/`sql.Request` mock harness with a `resolveStepActors` mock and a new `./notify` mock (`notifyWorkflow`); added a `listOpenInstances` repo mock; imported `reassign`/`listPendingForUser` for direct testing; added two new `describe` blocks: "SLA due_at threading (SLA-01)" (5 tests) and "post-commit notifications (NOTIF-01/02, T-02-05)" (5 tests); fixed one pre-existing assertion (`updateInstanceStep` call signature) to account for the new trailing `slaMinutes` argument.

## Decisions Made

- Refactored `startInstance`'s inner `const instance = await repo.insertInstance(...)` to a `let instance: WorkflowInstance` declared before the tx-scoped `try` block, purely so the post-commit `resolveStepActors`/`notifyWorkflow` calls (which must live outside the try/catch per the plan and threat model T-02-05) can still reference `instance`. No behavior change -- `reassign` already had this exact shape (its `return`/notify site sits after its try/catch), this brings `startInstance` in line.
- Discovered while writing test (a) that `firstWorkStep()` (and thus the `start` variable in `startInstance`) returns the first **non-START** step, not the step with `stepType: 'START'` -- confirmed by reading the existing helper and existing race-condition tests, which already model steps this way (`makeStep({ stepType: 'START', sequence: 10 })` paired with a second default-type step at `sequence: 20`). Set `slaMinutes` on the second (actual "start") step in the new tests to match this existing, correct behavior -- not a bug, just precise test setup.

## Deviations from Plan

None requiring a checkpoint. One documented refactor (see "Decisions Made" above) under Rule 1 (auto-fix / no-behavior-change): hoisting the `instance` declaration was the smallest change to satisfy the plan's explicit "outside the tx try/catch" placement requirement for the `workflow:pending` notify call, without altering any transactional semantics (the tx's own commit/rollback behavior is byte-for-byte identical to before).

**Total deviations:** 1 (structural refactor, Rule 1 category, no behavior change)
**Impact on plan:** None -- purely a scope-preserving code-shape adjustment required by the plan's own acceptance criteria (notify calls provably outside the tx try/catch).

## Issues Encountered

- `npm run build` fails in this worktree with the same pre-existing Turbopack workspace-root-inference error documented in `02-01-SUMMARY.md` ("Issues Encountered": `node_modules/next` doesn't physically exist under the worktree path, so Turbopack refuses to compile from outside its inferred project root). Confirmed this is unrelated to this plan's changes by re-running the exact same build command and observing the identical error message/root cause. `npx tsc --noEmit` (repo-wide, clean) and `npm test` (20 files, 189 passed / 1 skipped, all green including this plan's 10 new tests) are the load-bearing verification evidence for `engine.ts` and `engine.test.ts`.

## User Setup Required

None for this plan. The Phase-2 deploy prerequisite noted in `02-01-SUMMARY.md` (`npx tsx scripts/migrate-workflow-sla.ts` must run against each target DB before any code that sets `due_at`/emits `ESCALATE` is deployed) still applies -- this plan's `due_at`/`notifyWorkflow` code paths depend on that migration having run.

## Next Phase Readiness

- `engine.ts` now fully threads SLA data end-to-end (start -> advance -> inbox) and emits the two notification events this plan owned (`workflow:pending`, `workflow:reassigned`), both provably post-commit.
- Plan 02-03 (escalation sweep) can follow the exact same post-commit notify placement pattern demonstrated here (hoist the mutated value out of the tx-scoped try, call `notifyWorkflow` after the try/catch closes) when it emits its own escalation event, and can reuse `resolveStepActors` for target resolution.
- Plan 02-04 (socket bridge endpoint) has two concrete, already-exercised call shapes to build the `/internal/emit` receiver against: `workflow:pending` (`{ instanceId, objectType, targetUserIds }`) and `workflow:reassigned` (`{ instanceId, objectType, targetUserIds, actorUserId }`).
- Plan 02-05 (my-approvals UI) can now rely on every `PendingItem` carrying `dueAt`/`slaMinutes` from the API, and can subscribe to `workflow:pending`/`workflow:reassigned` on the socket to invalidate the approvals query.
- No blockers. `npm run build`'s Turbopack limitation remains a pre-existing worktree-infrastructure issue (not this plan's regression) and does not block merge -- `tsc --noEmit` + full `npm test` are the build-consumed verification for these files, consistent with 02-01's precedent.

---
*Phase: 02-sla-escalation-notifications*
*Completed: 2026-07-12*

## Self-Check: PASSED

All 2 modified files verified present; both task commits (6776662, 87ea095) verified in git log.
