---
phase: 02-sla-escalation-notifications
verified: 2026-07-12T23:15:00Z
status: passed
score: 6/6 must-haves verified
has_blocking_gaps: false
overrides_applied: 0
---

# Phase 2: SLA, Escalation & Notifications Verification Report

**Phase Goal:** Approvers see overdue work and get pushed live updates instead of relying on a 30s poll — making the engine worth migrating four more workflows onto
**Verified:** 2026-07-12T23:15:00Z
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | A workflow step can define `sla_minutes`/`escalate_to_ref`; a new instance's `due_at` is computed and stored on step entry via an idempotent migration | ✓ VERIFIED | `scripts/migrate-workflow-sla.ts` exists, idempotent (`INFORMATION_SCHEMA.COLUMNS` guard per column + `IS_NULLABLE` guard for the `actor_user_id` relaxation), adds all 5 columns across `fc_workflow_steps`/`fc_workflow_instances`. `engine.ts:114` forwards `start.slaMinutes` into `insertInstance`; `repository.ts:502` computes `due_at` via `CASE WHEN @slaMinutes IS NULL THEN NULL ELSE DATEADD(MINUTE, @slaMinutes, SYSDATETIME()) END`. Migration intentionally NOT run against the live DB (deploy prerequisite requiring human sign-off) — code path is fully implemented and verified statically; runtime activation is a deploy/human item, not a code gap. |
| 2 | An instance left pending past its `due_at` auto-escalates (reassigns to its escalation target) with an immutable audit action row recorded | ✓ VERIFIED | `src/server/workflow/escalation.ts`: `runEscalationSweep()` iterates `repo.listEscalationCandidates()` (`WHERE status='pending' AND due_at < SYSDATETIME() AND escalated_at IS NULL`); `escalateOne()` pins/clears `assignedUserId` by escalation target type, stamps `escalated_at`, inserts an immutable `ESCALATE` audit row with `actorUserId: null`, all in one transaction (mirrors `reassign()`'s shape). `escalation.test.ts` (5 cases) proves PERSON/ROLE/GROUP paths, the no-target skip, one-failure-doesn't-abort-sweep, and idempotency (empty-candidate proxy). |
| 3 | My Approvals shows an overdue/due-soon indicator per instance | ✓ VERIFIED | `ApprovalQueueCard.tsx`: `slaIndicator(dueAt, slaMinutes)` computes `'overdue'|'due-soon'|null` at render time (never persisted); renders `<StatusBadge tone="danger">Overdue</StatusBadge>` / `<StatusBadge tone="warning">Due soon</StatusBadge>` using design tokens only. `PendingItem` interface corrected to the real API contract (`dueAt`, `slaMinutes` present; phantom `processKey`/`stepName`/`initiatedByName` fields removed — confirmed via grep, 0 matches). |
| 4 | Starting a new instance emits a Socket.IO event received by the resolved approver(s) without a page refresh | ✓ VERIFIED | `engine.ts` `startInstance`: after `tx.commit()`, resolves target user ids via `resolveStepActors` and calls `notifyWorkflow('workflow:pending', {...})`. `notify.ts` posts to the socket process's `/internal/emit`; `socket.ts`'s `bridgeRequestHandler` validates `x-bridge-secret` (constant-time compare, fail-closed) and calls `io.emit(channel, payload)`. `useSocketEvents.ts` subscribes to `workflow:pending` and invalidates `MY_APPROVALS_KEY`. `SocketListener` (mounts `useSocketEvents()`) is rendered in `src/app/(dashboard)/layout.tsx`, so the hook is live app-wide. Full chain traced end-to-end in code. |
| 5 | Reassigning or escalating an instance emits a Socket.IO event to the new assignee, and My Approvals updates live from that event instead of waiting for the 30s poll | ✓ VERIFIED | `engine.ts` `reassign()` emits `workflow:reassigned` post-commit; `escalation.ts` `escalateOne()` emits `workflow:escalated` post-commit. `useSocketEvents.ts` has matching `s.on`/`s.off` (1:1 discipline preserved) for both channels, each invalidating `MY_APPROVALS_KEY`. 30s poll remains in `page.tsx` as fallback only. |
| 6 | (Implicit — build/test integrity) All phase code typechecks, lints clean, and is covered by a green test suite | ✓ VERIFIED | Re-ran independently on main (not from SUMMARY claims): `npx tsc --noEmit` clean; `npm test` → 21 files, 204 passed / 1 skipped; targeted re-run of `escalation.test.ts`/`assignment.test.ts`/`engine.test.ts` → 54/54 passed; `npx eslint .` shows 31 pre-existing errors, none in any phase-2-modified file (all in unrelated `scripts/*.js` and `close-rentals/page.tsx`); `npm run build` succeeded on main. |

**Score:** 6/6 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `scripts/migrate-workflow-sla.ts` | Idempotent 5-column + actor_user_id-NULL migration | ✓ VERIFIED | Present, idempotent per-column + IS_NULLABLE guards, all 5 columns + relaxation confirmed by direct read. Correctly NOT executed (deploy prerequisite). |
| `src/server/workflow/types.ts` | SLA/escalation fields + ESCALATE type + nullable actorUserId | ✓ VERIFIED | `ESCALATE` union member present; `escalateToType`/`escalateToRef`/`slaMinutes` on WorkflowStep confirmed. |
| `src/server/workflow/repository.ts` | due_at computation, escalated_at stamp, escalation-candidate query | ✓ VERIFIED | `listEscalationCandidates`, `updateInstanceEscalatedAt`, `DATEADD(MINUTE` (x2) all present. |
| `src/server/workflow/notify.ts` | HTTP-bridge client, graceful degradation | ✓ VERIFIED | Fire-and-forget fetch, `AbortSignal.timeout(2000)`, throttled-warn no-op on missing secret/failure, never throws. |
| `src/server/workflow/engine.ts` | due_at threading + notify call sites | ✓ VERIFIED | `slaMinutes` threaded at 3 call sites (startInstance, decide, listPendingForUser); `notifyWorkflow('workflow:pending'` and `'workflow:reassigned'` both present, placed after `tx.commit()`. |
| `src/server/workflow/assignment.ts` | Escalation-aware canActOnInstance/resolveStepActors | ✓ VERIFIED | Both functions compute `effType`/`effRef` from `instance.escalatedAt` + step escalation fields; non-escalated behavior unchanged (12 pre-existing Phase-1 cases still pass). |
| `src/server/workflow/escalation.ts` | runEscalationSweep + escalateOne | ✓ VERIFIED | Exports `runEscalationSweep`; per-instance tx; ESCALATE audit + notify after commit. |
| `src/server/socket.ts` | Authenticated /internal/emit bridge | ✓ VERIFIED | `timingSafeEqual` used once (via `secretsMatch` helper); fail-closed on unset secret (503); mismatch → 403; match → `io.emit` + 204; existing `io.on('connection', ...)` and cors config untouched. |
| `server.ts` | WORKFLOW_ESCALATION_CRON job | ✓ VERIFIED | `runEscalationSweep` imported and invoked on a `cron.schedule` tick; off-switch + `cron.validate` guard + try/catch-and-log, mirroring the fleet-listing cron exactly. |
| `src/app/api/workflow/admin/steps/[id]/route.ts` | slaMinutes/escalateToType/escalateToRef in PATCH | ✓ VERIFIED | zod schema + `updateStep` call both include all three fields; `requireRole(['super_admin'])` unchanged. |
| `ApprovalQueueCard.tsx` | Corrected PendingItem + overdue/due-soon indicator | ✓ VERIFIED | Real API contract; `slaIndicator()` render-time-only computation; 0 occurrences of phantom fields; `initiatorName` used (2 call sites). |
| `ApprovalHistory.tsx` | instanceId widened to number | ✓ VERIFIED | `ApprovalHistoryProps.instanceId: number` confirmed. |
| `src/hooks/useSocketEvents.ts` | workflow:* handlers invalidating MY_APPROVALS_KEY | ✓ VERIFIED | 3 `s.on`/3 `s.off` pairs for `workflow:pending`/`reassigned`/`escalated`, each invalidating `MY_APPROVALS_KEY`. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|-----|-----|--------|---------|
| `repository.ts` insertInstance/updateInstanceStep | `fc_workflow_instances.due_at` | `DATEADD(MINUTE...)` | ✓ WIRED | Confirmed at repository.ts:502, 527 |
| `notify.ts` | socket process `/internal/emit` | fetch + `x-bridge-secret` | ✓ WIRED | `notify.ts` posts to exact path/header/body contract `socket.ts` expects |
| `engine.ts startInstance/reassign` | `notify.ts` | `notifyWorkflow('workflow:pending'/'workflow:reassigned', ...)` post-commit | ✓ WIRED | Both calls confirmed after `tx.commit()`, engine.test.ts proves rollback suppresses notify |
| `escalation.ts` | `repo.listEscalationCandidates`/`updateInstanceEscalatedAt`/`insertAction` | one tx per instance | ✓ WIRED | Confirmed in escalateOne |
| `escalation.ts` | `notify.ts` | `notifyWorkflow('workflow:escalated', ...)` post-commit | ✓ WIRED | Confirmed after `tx.commit()` in escalateOne |
| `server.ts` cron tick | `escalation.runEscalationSweep` | node-cron schedule (default */5) | ✓ WIRED | Confirmed |
| API routes (`my-approvals/route.ts`, mobile equivalent) | `engine.listPendingForUser` | direct import/call | ✓ WIRED | Confirmed via grep — both web and mobile routes call it |
| `page.tsx` / `ApprovalQueueCard.tsx` | `MY_APPROVALS_KEY` query | react-query key | ✓ WIRED | Confirmed shared key from `_lib/query-keys.ts` |
| `useSocketEvents.ts` | `MY_APPROVALS_KEY` invalidation | `queryClient.invalidateQueries` on workflow:* events | ✓ WIRED | Confirmed |
| `SocketListener` (mounts `useSocketEvents()`) | app render tree | rendered in `src/app/(dashboard)/layout.tsx` | ✓ WIRED | Confirmed — hook is live in production render tree, not orphaned |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|---------------------|--------|
| ApprovalQueueCard.tsx | `item.dueAt`/`item.slaMinutes` | `listPendingForUser` → repository `mapInstance`/cached step → API route → react-query | Yes — SQL-computed `due_at`, real step `sla_minutes` (once migration runs; NULL is a valid, safe absence state pre-migration) | ✓ FLOWING |
| useSocketEvents.ts handlers | invalidate trigger | Socket.IO `workflow:*` events broadcast from `notify.ts`→bridge→`io.emit` | Yes — real transaction-triggered events, not static/mocked in production code path | ✓ FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Phase-2 unit/integration test files exist and pass | `npx vitest run src/server/workflow/escalation.test.ts src/server/workflow/assignment.test.ts src/server/workflow/engine.test.ts` | 3 files, 54/54 passed | ✓ PASS |
| Full workspace suite green (run once) | `npm test` | 21 files, 204 passed / 1 skipped | ✓ PASS |
| Full repo typecheck clean | `npx tsc --noEmit` | 0 errors | ✓ PASS |
| Production build succeeds on main | `npm run build` | Completed successfully, all routes compiled including `/my-approvals` | ✓ PASS |
| ESLint clean on all phase-2 files | `npx eslint <14 phase files>` | 0 errors/warnings | ✓ PASS |
| Repo-wide ESLint errors are pre-existing, not phase-2 | `npx eslint .` then diff file list against phase-2 files | 31 errors, all in `scripts/*.js` / `close-rentals/page.tsx` — none in phase-2 files | ✓ PASS |

### Probe Execution

No `scripts/*/tests/probe-*.sh` convention or explicit probe declarations found in this phase's PLAN/SUMMARY files. Step 7c: SKIPPED (no probes declared for this phase — verification relied on the vitest suite + tsc + build instead).

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|------------|--------------|--------|----------|
| SLA-01 | 02-01, 02-02, 02-05 | sla_minutes/escalate_to_ref definable; due_at computed on step entry via idempotent migration | ✓ SATISFIED | Migration script + engine.ts due_at threading + admin PATCH route all confirmed |
| SLA-02 | 02-03, 02-04 | Overdue instances auto-escalate with immutable audit row | ✓ SATISFIED | escalation.ts sweep + WORKFLOW_ESCALATION_CRON confirmed |
| SLA-03 | 02-02, 02-05 | My Approvals surfaces overdue/due-soon indicators | ✓ SATISFIED | slaIndicator() + StatusBadge render confirmed |
| NOTIF-01 | 02-01, 02-02, 02-04, 02-05 | startInstance emits Socket.IO event to resolved approvers | ✓ SATISFIED | workflow:pending emit + bridge + client subscription confirmed |
| NOTIF-02 | 02-01, 02-02, 02-03, 02-04, 02-05 | reassign/escalation emit events to new assignee | ✓ SATISFIED | workflow:reassigned + workflow:escalated emit + client subscription confirmed |
| NOTIF-03 | 02-05 | My Approvals inbox updates live from socket events | ✓ SATISFIED | useSocketEvents.ts invalidation + SocketListener mount confirmed |

All 6 requirement IDs declared in PLAN frontmatter across the 5 plans are accounted for and satisfied. No orphaned requirements found in REQUIREMENTS.md's Phase 2 mapping beyond these 6.

Note: REQUIREMENTS.md's checkbox list (`- [ ] **SLA-01**...`) and the Traceability table (`Pending`) still show Phase 2 items as unchecked/pending — this is a stale tracking-document artifact, not a code gap. It does not affect the phase goal verification; flagged here only as an informational note for whoever next updates REQUIREMENTS.md.

### Anti-Patterns Found

None found in any phase-2-modified file. Scanned for TBD/FIXME/XXX/TODO/HACK/PLACEHOLDER/"not yet implemented" patterns across all 15 files listed in the 5 SUMMARYs' `files_modified` — the only matches were legitimate UI `placeholder="..."` form-field attributes (not stub markers) and a pre-existing lint-suppression comment referencing "skeleton placeholders" for a loading-state UI pattern (not a stub). No debt markers requiring a follow-up reference.

### Human Verification Required

None required for this phase. The one deliberately-deferred runtime item (running `scripts/migrate-workflow-sla.ts` against the live DB, and setting `SOCKET_BRIDGE_SECRET` in both process environments) is an explicit deploy prerequisite requiring human sign-off — documented consistently across all 5 SUMMARYs and the phase's own `<verification>` blocks, not a code-verification gap. Per the task's stated evidence-acceptance rule, this counts as satisfied at the code level; the runtime activation step is an operational/deploy action, not a phase-goal failure.

### Gaps Summary

No gaps. All 5 roadmap success criteria and all 6 requirement IDs (SLA-01/02/03, NOTIF-01/02/03) are implemented, wired end-to-end (engine → repository → HTTP bridge → Socket.IO → client hook → query invalidation → UI indicator), and covered by passing tests. Independently re-ran (not trusted from SUMMARY claims): `tsc --noEmit` clean, full `npm test` (204/205, 1 pre-existing skip) green, targeted phase-2 test files green, `npm run build` succeeded on main, and eslint clean on every phase-2-modified file (repo-wide eslint errors are all pre-existing and unrelated to this phase). The only non-code item is the deploy-time migration script execution + env var configuration, which is explicitly and correctly deferred to a human-signed-off deploy step per the plan's own design, not a shortfall in this phase's implementation.

---

_Verified: 2026-07-12T23:15:00Z_
_Verifier: Claude (gsd-verifier)_
