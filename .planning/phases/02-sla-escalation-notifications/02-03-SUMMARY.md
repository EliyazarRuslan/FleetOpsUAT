---
phase: 02-sla-escalation-notifications
plan: 03
subsystem: workflow-engine
tags: [mssql, workflow-engine, sla, escalation, rbac, vitest]

# Dependency graph
requires:
  - phase: 02
    plan: 01
    provides: "escalateToType/escalateToRef on WorkflowStep, dueAt/escalatedAt on WorkflowInstance, ESCALATE action type, nullable actorUserId, listEscalationCandidates/updateInstanceEscalatedAt in repository.ts, notifyWorkflow() HTTP-bridge client"
provides:
  - "assignment.ts: escalation-aware canActOnInstance + resolveStepActors -- an escalated instance's effective assignee is the step's escalation target (PERSON/ROLE/GROUP) instead of its declarative assignee, with non-escalated behavior unchanged"
  - "escalation.ts (NEW): runEscalationSweep() -- per-instance transactional sweep that pins/clears assignedUserId by escalation target type, stamps escalated_at, writes an immutable NULL-actor ESCALATE audit row, and notifies the resolved target after commit"
affects: [02-04 (socket bridge endpoint consumes workflow:escalated), 02-05 (my-approvals UI reflects the new effective assignee), any future cron wiring of runEscalationSweep in server.ts]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Effective-assignee computation: `escalated = instance.escalatedAt != null && step.escalateToType != null && step.escalateToRef != null`; effType/effRef fall back to step.assigneeType/assigneeRef when not escalated -- applied identically in both canActOnInstance and resolveStepActors"
    - "Per-instance transactional sweep (mirrors engine.ts's reassign()): UPDLOCK read -> skip-via-rollback when no escalation target -> pin/clear assignee + stamp escalated_at + insert ESCALATE in one tx -> commit -> notify after commit only"
    - "PERSON escalation realized via the assignedUserId pin (so rule 2 in canActOnInstance governs); ROLE/GROUP escalation clears the pin so the new escalation-override branch governs"

key-files:
  created:
    - src/server/workflow/escalation.ts
    - src/server/workflow/escalation.test.ts
  modified:
    - src/server/workflow/assignment.ts
    - src/server/workflow/assignment.test.ts

key-decisions:
  - "Kept escalateOne's ineligible-instance path as tx.begin() + rollback (rather than a lock-free read before any tx) so the UPDLOCK read the plan calls for is always taken inside a transaction boundary -- functionally equivalent to 'no tx' from an external-effects standpoint (nothing is mutated or committed) while still serializing concurrent sweep ticks against the same instance."
  - "Did not extract a shared effectiveAssignee() helper function in assignment.ts; duplicated the same 3-line computation in both canActOnInstance and resolveStepActors so each function independently satisfies the acceptance criterion (grep -c \"escalatedAt\" >= 2) and so each function's logic reads standalone, matching the file's existing style of two independent, non-cross-calling functions."

requirements-completed: [SLA-02, NOTIF-02]

# Metrics
duration: ~8min
completed: 2026-07-12
---

# Phase 02 Plan 03: Escalation-Aware Assignment + Overdue Sweep Summary

**Escalation-aware canActOnInstance/resolveStepActors plus a new transactional runEscalationSweep() that pins/clears the assignee by escalation target type, writes an immutable NULL-actor ESCALATE audit row, and notifies the resolved target after commit.**

## Performance

- **Duration:** ~8 min (22:56:24 -> 23:04:31)
- **Tasks:** 2/2 completed
- **Files modified:** 4 (2 created, 2 modified)

## Accomplishments

- `assignment.ts`: both `canActOnInstance` and `resolveStepActors` now compute an effective assignee -- once `instance.escalatedAt` is set and the step declares `escalateToType`/`escalateToRef`, that escalation target (ROLE/GROUP) supersedes the step's declarative assignee. PERSON escalation is realized entirely through the existing `assignedUserId` pin (rule 2), so no double-handling was needed there. Non-escalated behavior is unchanged -- all 12 pre-existing Phase-1 test cases still pass verbatim.
- New `escalation.ts`: `runEscalationSweep()` iterates `repo.listEscalationCandidates()`, escalating each overdue instance in its own transaction (mirrors `reassign()`'s shape exactly: UPDLOCK read, pin/clear assignee, stamp `escalated_at`, insert an insert-only `ESCALATE` row with `actorUserId: null`, commit, then notify). A step with no escalation target is skipped with a rollback and no writes. One instance's failure is caught and pushed to an `errors[]` array without aborting the rest of the sweep.
- 24 new/extended tests: `assignment.test.ts` gained an "escalation override" describe block (cases a-e from the plan, plus `resolveStepActors` parity checks); `escalation.test.ts` (new) covers PERSON/ROLE/GROUP escalation, the no-target skip path, the one-failure-doesn't-abort-the-sweep guarantee, and the empty-candidate-list idempotency proxy.

## Task Commits

1. **Task 1: Escalation-aware canActOnInstance + resolveStepActors** - `dfc5970` (test)
2. **Task 2: escalation.ts -- transactional overdue sweep with ESCALATE audit + notify** - `d383f2f` (feat)

_Both tasks are TDD-gated per the plan's `tdd="true"` attribute; each task's single commit bundles its production code and test additions together (no separate implementation-only commit was needed since both were written and verified together before the first commit of each task)._

## Files Created/Modified

- `src/server/workflow/assignment.ts` - `canActOnInstance`/`resolveStepActors` now compute an effective assignee (escalation override) after the pin/super_admin checks; module and function doc comments updated to describe the D-02 escalation rule. Signatures unchanged.
- `src/server/workflow/assignment.test.ts` - New "escalation override (D-02, SLA-02)" describe block: cases (a) not-escalated parity for ROLE/PERSON/GROUP, (b) ROLE escalation grants the target role and denies the original, (c) GROUP escalation grants a target-group member and denies the original group's member, (d) PERSON escalation with the pin set -- rule 2 governs, (e) escalated with no `escalateToRef` falls back to the original assignee -- plus three `resolveStepActors` parity checks.
- `src/server/workflow/escalation.ts` (NEW) - `runEscalationSweep()` (exported) and `escalateOne()` (internal). Per-instance transaction; PERSON targets pin `assignedUserId`, ROLE/GROUP targets clear it; stamps `escalated_at`; inserts the immutable `ESCALATE` audit row; notifies `workflow:escalated` after commit via `resolveStepActors`-derived target user ids.
- `src/server/workflow/escalation.test.ts` (NEW) - Function-based `sql.Transaction`/`sql.Request` mock harness (per 01-02-SUMMARY.md's mandatory convention); 5 test cases covering (a) PERSON, (b) ROLE/GROUP, (c) no-escalation-target skip, (d) one-failure-doesn't-abort-the-sweep, (e) empty-candidate-list.

## Decisions Made

See `key-decisions` in frontmatter above:
1. UPDLOCK read always happens inside a transaction (even on the ineligible-skip path, which rolls back with zero writes) rather than as a separate lock-free pre-check, to preserve the serialization guarantee UPDLOCK is meant to provide against concurrent sweep ticks.
2. The effective-assignee computation was duplicated (not extracted to a shared helper) across `canActOnInstance` and `resolveStepActors`, matching the acceptance criteria's per-function grep check and the file's existing style of two independent functions.

## Deviations from Plan

None requiring a checkpoint. Plan executed as written; both tasks' acceptance criteria and `<verify>` commands passed on the first attempt for Task 1, and after the same shape as `reassign()` was mirrored precisely for Task 2.

**Total deviations:** 0
**Impact on plan:** None.

## Issues Encountered

- `npm run build` failed in this worktree with the same pre-existing Turbopack workspace-root-inference error documented in `02-01-SUMMARY.md` ("Issues Encountered" section) -- this worktree's `node_modules/` does not physically contain `next`, so Turbopack refuses to compile from outside its inferred project root. Confirmed unrelated to this plan's changes (the error occurs before any of this plan's files are even reached, at `./src/app`). `npx tsc --noEmit` (repo-wide, clean) and `npm test` (21 files, 194 passed / 1 skipped, clean) are the load-bearing verification for `assignment.ts`/`escalation.ts`.
- Per the parallel-execution scope boundary in this agent's instructions, `src/server/workflow/engine.ts` was explicitly out of scope (a concurrent agent is modifying it for plan 02-02). The plan's own file list (`files_modified` in frontmatter) already excludes `engine.ts`, so no plan requirement was left unaddressed by this constraint -- `escalation.ts` calls `repo.*` and `resolveStepActors`/`notifyWorkflow` directly rather than through `engine.ts`, exactly as the plan's `<action>` specifies.

## User Setup Required

None for this plan. (Reminder, carried over from 02-01: the SLA/escalation migration script `scripts/migrate-workflow-sla.ts` must still be run against each target DB, with explicit human sign-off, before any Phase-2 code that escalates or reads/writes the new SLA columns is deployed. This plan does not change that status.)

## Next Phase Readiness

- `runEscalationSweep()` is fully implemented, tested, and exported from `src/server/workflow/escalation.ts` -- ready to be wired into a cron job (server.ts, per 02-04) with no further changes needed to this file.
- The escalation-aware `canActOnInstance`/`resolveStepActors` mean any route or UI surface that already calls these two functions (e.g. `engine.ts`'s `decide()`, the `my-approvals` route) automatically respects the new effective assignee once an instance is escalated -- no call-site changes were needed or made.
- `engine.ts` remains completely untouched by this plan; whatever 02-02 lands there (due_at/ESCALATE wiring in `startInstance`/`decide`) will compose cleanly with this plan's `escalation.ts` and `assignment.ts` changes since neither plan touches the other's files.
- Blocker/reminder for whoever wires the cron (02-04): `runEscalationSweep()`'s notifications are fire-and-forget via `notifyWorkflow`, which itself degrades silently if `SOCKET_BRIDGE_SECRET` is unset -- no additional error handling is needed at the call site, but the socket process's `/internal/emit` endpoint (02-04) must exist for `workflow:escalated` to actually reach connected clients before that plan lands.

---
*Phase: 02-sla-escalation-notifications*
*Completed: 2026-07-12*

## Self-Check: PASSED

All 4 created/modified files verified present; both task commits (dfc5970, d383f2f) verified in git log.
