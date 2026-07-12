---
phase: 02-sla-escalation-notifications
plan: 01
subsystem: database
tags: [mssql, workflow-engine, sla, escalation, socket.io, http-bridge]

# Dependency graph
requires:
  - phase: 01
    provides: generic object-agnostic workflow engine (fc_workflow_* tables, engine.ts, repository.ts, types.ts)
provides:
  - "scripts/migrate-workflow-sla.ts (idempotent, NOT executed): adds sla_minutes/escalate_to_type/escalate_to_ref to fc_workflow_steps, due_at/escalated_at to fc_workflow_instances, relaxes fc_workflow_actions.actor_user_id to NULL"
  - "types.ts: WorkflowStep/WorkflowInstance/PendingItem SLA/escalation fields, ESCALATE action type, nullable actorUserId"
  - "repository.ts: due_at computation (insertInstance, updateInstanceStep), updateInstanceEscalatedAt, listEscalationCandidates"
  - "notify.ts: notifyWorkflow() HTTP-bridge client to the socket process, with graceful degradation"
affects: [02-02 (engine due_at/ESCALATE wiring), 02-03 (escalation sweep + cron), 02-04 (socket bridge endpoint + Redis adapter), 02-05 (my-approvals UI + socket events)]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Idempotent two-table column migration via addColumns(pool, table, columns) helper, parameterized over STEP_COLUMNS/INSTANCE_COLUMNS"
    - "IS_NULLABLE-guarded ALTER COLUMN for relaxing a NOT NULL constraint idempotently"
    - "Optional interface fields for additive schema fields, to preserve compilation of existing object literals (test fixtures, engine.ts's PendingItem construction) without touching those files"
    - "SQL-side due_at computation via CASE WHEN @slaMinutes IS NULL THEN NULL ELSE DATEADD(MINUTE, @slaMinutes, SYSDATETIME()) END, matching the file's existing SYSDATETIME()-only timestamp convention"
    - "Fire-and-forget cross-process HTTP bridge (not Redis) with throttled-warn graceful degradation, mirroring src/lib/rate-limit.ts"

key-files:
  created:
    - scripts/migrate-workflow-sla.ts
    - src/server/workflow/notify.ts
  modified:
    - src/server/workflow/types.ts
    - src/server/workflow/repository.ts

key-decisions:
  - "New WorkflowStep/WorkflowInstance/PendingItem fields (slaMinutes, escalateToType, escalateToRef, dueAt, escalatedAt) were made optional (`?`) rather than required, deviating from the plan's literal type signatures, because engine.ts (out of this plan's scope) constructs a PendingItem object literal (listPendingForUser, lines 474-485) and engine.test.ts/assignment.test.ts construct WorkflowInstance/WorkflowStep literals directly -- making the fields required would break `tsc --noEmit` on files this plan is explicitly forbidden from touching. Optional fields satisfy the must_haves (fields exist, populated by repository mappers) while keeping the build green."
  - "npm run build could not be verified in this worktree: Turbopack's workspace-root inference fails because this worktree's node_modules only resolves 'next' via parent-directory fallback to the main repo's node_modules (node_modules/next does not physically exist under the worktree path), and Turbopack refuses to compile from outside its inferred project root. This is a pre-existing environment limitation of the worktree, not caused by this plan's changes. tsc --noEmit (repo-wide) and the full vitest suite (20 files, 179 passed/1 skipped) both passed cleanly, which is the load-bearing evidence for backward compatibility."

requirements-completed: [SLA-01, NOTIF-01, NOTIF-02]

# Metrics
duration: ~14min
completed: 2026-07-12
---

# Phase 02 Plan 01: SLA/Escalation/Notifications Data-Layer Foundation Summary

**Idempotent two-table SLA/escalation column migration (not executed), backward-compatible workflow type/repository extensions with SQL-side due_at computation, and a fire-and-forget HTTP-bridge notify.ts client to the socket process.**

## Performance

- **Duration:** ~14 min (22:33:57 -> 22:48:18)
- **Tasks:** 3/3 completed
- **Files modified:** 4 (2 created, 2 modified)

## Accomplishments

- Created `scripts/migrate-workflow-sla.ts`: idempotent `INFORMATION_SCHEMA.COLUMNS`-guarded `ALTER TABLE ADD` for all 5 new SLA/escalation columns across `fc_workflow_steps` and `fc_workflow_instances`, plus an `IS_NULLABLE`-guarded relaxation of `fc_workflow_actions.actor_user_id` to allow NULL (required so system-actor ESCALATE inserts don't violate the NOT NULL constraint). Script was created only -- never executed, per the deployment prerequisite noted in the plan.
- Extended `types.ts` and `repository.ts` with SLA/escalation fields, the `ESCALATE` action type, a nullable `actorUserId`, `due_at` computation (SQL-side `DATEADD(MINUTE, ...)`, matching the file's `SYSDATETIME()`-only convention), an `escalated_at` reset on step advance, `updateInstanceEscalatedAt`, and `listEscalationCandidates` -- all while keeping `engine.ts` and the existing Phase-1 test suites completely untouched and green.
- Created `src/server/workflow/notify.ts`: `notifyWorkflow(channel, payload)` posts to the socket process's `/internal/emit` HTTP bridge, authenticated via `SOCKET_BRIDGE_SECRET`, bounded by a 2s `AbortSignal.timeout`, and degrading to a throttled logged no-op on any failure -- never throwing or blocking its caller.

## Task Commits

1. **Task 1: Idempotent SLA/escalation column migration + NULL-actor relaxation** - `5ca519e` (feat)
2. **Task 2: Extend workflow types + repository data layer** - `8b1ea20` (feat)
3. **Task 3: notify.ts -- cross-process HTTP-bridge client** - `9a21b62` (feat)

_All three tasks are single-commit (no TDD gating on this plan)._

## Files Created/Modified

- `scripts/migrate-workflow-sla.ts` - Idempotent migration adding 5 SLA/escalation columns across 2 tables + guarded actor_user_id NULL relaxation. NOT executed (per instructions -- migration execution requires human sign-off before deploy).
- `src/server/workflow/types.ts` - WorkflowStep gains optional `slaMinutes`/`escalateToType`/`escalateToRef`; WorkflowInstance gains optional `dueAt`/`escalatedAt`; `WorkflowActionType` gains `ESCALATE`; `WorkflowActionRecord.actorUserId` widened to `number | null`; PendingItem gains optional `dueAt`/`slaMinutes`.
- `src/server/workflow/repository.ts` - `STEP_COLUMNS`/`INSTANCE_COLUMNS` extended; `mapStep`/`mapInstance`/`mapAction` extended; `createStep`/`updateStep` extended to persist the new step fields; `insertInstance` and `updateInstanceStep` now compute `due_at` via SQL-side `DATEADD`; `updateInstanceStep` also resets `escalated_at`; new `updateInstanceEscalatedAt` and `listEscalationCandidates`; `listOpenInstances`' explicit SELECT list extended with `due_at`/`escalated_at`; `NewAction.actorUserId` widened to `number | null`.
- `src/server/workflow/notify.ts` - New file: `notifyWorkflow()` HTTP-bridge client with throttled-warn graceful degradation, mirroring `src/lib/rate-limit.ts`'s never-throw contract.

## Decisions Made

- Made all new interface fields optional (`?`) rather than required, per the key-decisions entry above -- necessary to keep `tsc --noEmit` clean given `engine.ts` (out of scope for this plan) constructs `PendingItem`/`WorkflowInstance`/`WorkflowStep` object literals directly, and `engine.test.ts`/`assignment.test.ts` (must remain "unchanged" per acceptance criteria) do the same for their fixtures. This is the smallest change that satisfies both "fields exist and are populated" and "existing code/tests keep compiling and passing unchanged."
- Followed the plan's explicit inclusion of `escalate_to_type` (a two-column PERSON/ROLE/GROUP-capable escalation target), even though `02-PATTERNS.md`'s older analog note said "No escalate_to_type column -- PERSON-only." The `02-01-PLAN.md` frontmatter/tasks (dated the same day, and this plan's actual `must_haves`/`acceptance_criteria`) are the authoritative, more current spec and explicitly require `escalate_to_type`; treated the PATTERNS.md note as superseded rather than a conflict requiring a checkpoint.

## Deviations from Plan

None requiring a checkpoint. One documented type-design adjustment (see "Decisions Made" above, first bullet) made under Rule 1 (auto-fix bug / prevent-breakage): plan text described the new fields without an explicit `?`, but making them non-optional would break `tsc --noEmit` on files this plan is forbidden from touching (`engine.ts`, `engine.test.ts`, `assignment.test.ts`). Verified this was necessary by confirming `engine.ts` line 474-485 (`listPendingForUser`) constructs a `PendingItem` literal missing the new fields, and `engine.test.ts`/`assignment.test.ts`'s `makeInstance`/`makeStep` helpers construct full `WorkflowInstance`/`WorkflowStep` literals missing them too.

**Total deviations:** 1 (type-design adjustment, Rule 1 category)
**Impact on plan:** No scope creep; preserves the plan's own stated backward-compatibility goal ("This plan changes NO engine/route/UI behavior") more strictly than making fields required would have.

## Issues Encountered

- `npm run build` failed in this worktree with a Turbopack workspace-root-inference error (`Next.js inferred your workspace root, but it may not be correct... We couldn't find the Next.js package (next/package.json) from the project directory`). Root cause: this worktree's `node_modules/` does not physically contain `next` (only a handful of stub packages); Node's module resolution falls back to the main repo's `node_modules` (confirmed via `node -e "require.resolve('next/package.json')"` resolving to the main checkout), which works fine for `tsc`/`eslint`/`vitest` but Turbopack explicitly refuses to compile from outside its inferred project root for security reasons. This is a pre-existing worktree-infrastructure limitation unrelated to this plan's code changes -- out of scope to fix per the executor's scope-boundary rule (fixing it would mean altering `next.config.ts`'s `turbopack.root` or the worktree's `node_modules` layout, which risks affecting other parallel worktree agents). `npx tsc --noEmit` (repo-wide) and `npm test` (20 files, 179 passed / 1 skipped) both passed cleanly and are the load-bearing verification for this plan's build-consumed files (`types.ts`, `repository.ts`, `notify.ts`).

## User Setup Required

None for this plan. **Deploy prerequisite for the phase as a whole (not to be actioned by this plan or its executor):** `npx tsx scripts/migrate-workflow-sla.ts` must be run against each target DB, with explicit human sign-off, BEFORE deploying any Phase-2 code that inserts ESCALATE actions or reads/writes the new SLA columns. This script was created but intentionally NOT executed as part of this plan.

## Next Phase Readiness

- The data-layer substrate (migration script, types, repository helpers, notify client) is in place and does not change any existing behavior -- `engine.ts`, routes, and UI are all untouched and still pass their existing tests.
- Plan 02-02 (engine due_at/ESCALATE wiring) can now thread `slaMinutes` through `startInstance`/`decide` using `insertInstance`'s and `updateInstanceStep`'s new optional parameter, and call `notifyWorkflow()` after each `tx.commit()`.
- Plan 02-03 (escalation sweep) can call `repo.listEscalationCandidates()` directly; the `WHERE ... AND escalated_at IS NULL` guard is already in place to prevent re-escalation.
- Plan 02-04 (socket bridge endpoint) needs to implement the `/internal/emit` HTTP endpoint that `notify.ts` posts to, validating `x-bridge-secret` against `SOCKET_BRIDGE_SECRET`.
- Blocker/reminder for whoever runs the deploy: the migration script must be run manually against each target DB before any Phase-2 code that escalates or sets `due_at` is deployed (see "User Setup Required" above).

---
*Phase: 02-sla-escalation-notifications*
*Completed: 2026-07-12*

## Self-Check: PASSED

All 4 created/modified files verified present; all 3 task commits (5ca519e, 8b1ea20, 9a21b62) verified in git log.
