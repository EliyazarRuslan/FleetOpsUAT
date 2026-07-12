---
phase: 02-sla-escalation-notifications
plan: 05
subsystem: ui
tags: [workflow-engine, react-query, socket.io, sla, my-approvals, admin-route]

# Dependency graph
requires:
  - phase: 02
    plan: 01
    provides: "types.ts PendingItem/WorkflowStep/WorkflowInstance SLA fields (dueAt, slaMinutes, escalateToType/Ref), repository.ts StepUpdate with slaMinutes/escalateToType/escalateToRef"
  - phase: 02
    plan: 02
    provides: "engine.ts due_at/ESCALATE wiring + PendingItem.dueAt/slaMinutes populated at the my-approvals API boundary (concurrent worktree — contract only, not code, consumed here)"
provides:
  - "Admin PATCH /api/workflow/admin/steps/[id] accepts slaMinutes/escalateToType/escalateToRef (super_admin only, zod-validated)"
  - "ApprovalQueueCard.PendingItem corrected to mirror the real API contract; renders Overdue/Due-soon StatusBadge derived at render time from dueAt+slaMinutes"
  - "ApprovalHistoryProps.instanceId widened to number so the My Approvals subtree typechecks end-to-end"
  - "useSocketEvents.ts invalidates MY_APPROVALS_KEY on workflow:pending/reassigned/escalated, 30s poll retained as fallback"
affects: []

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Render-time-only derived indicator (never persisted) computed from dueAt/slaMinutes, matching the codebase's existing derived-not-stored convention"
    - "Socket subscribe/cleanup 1:1 pairing extended for three new workflow:* channels, mirroring the existing detailing:added pattern"

key-files:
  created: []
  modified:
    - src/app/api/workflow/admin/steps/[id]/route.ts
    - src/app/(dashboard)/my-approvals/_components/ApprovalQueueCard.tsx
    - src/app/(dashboard)/my-approvals/_components/ApprovalHistory.tsx
    - src/hooks/useSocketEvents.ts

key-decisions:
  - "page.tsx required no code change: it imports `type PendingItem` from the card (doesn't redeclare it) and its instanceId usages (React `key` prop, groupByObjectType) are structurally compatible with both string and number — the corrected type flows through automatically, confirmed via tsc --noEmit across the whole subtree."
  - "Dropped the `workflow:*` payload parameter names entirely (rather than keeping a typed-but-unused `payload: WorkflowEventPayload` parameter) because this repo's eslint config does not have argsIgnorePattern configured for underscore-prefixed unused args — an unused named parameter is a lint error here, not just a style nit. The three new handlers are pure invalidate-only triggers per NOTIF-03's scope (no toast required), so no payload data is actually needed."
  - "formatAge/fullTimestamp widened to accept `string | null` (item.createdAt is now `string | null` per the real PendingItem contract) with an em-dash fallback for null — a small Rule 1 fix required to keep the corrected interface from breaking existing render helpers."

requirements-completed: [SLA-01, SLA-03, NOTIF-01, NOTIF-02, NOTIF-03]

# Metrics
duration: ~18min
completed: 2026-07-12
---

# Phase 02 Plan 05: SLA Admin Config + My Approvals Indicator + Live Socket Updates Summary

**Admin-configurable step SLA/escalation via zod-validated PATCH, corrected My Approvals PendingItem contract with a render-time Overdue/Due-soon indicator, and live inbox refresh on workflow:* socket events with the 30s poll retained as fallback.**

## Performance

- **Duration:** ~18 min
- **Tasks:** 3/3 completed
- **Files modified:** 4

## Accomplishments

- Extended the admin step PATCH route's `patchSchema` with `slaMinutes` (positive int, nullable), `escalateToType` (constrained to the existing `ASSIGNEE_TYPES` enum, nullable), and `escalateToRef` (trimmed, max 100, nullable) — all forwarded to `updateStep`'s already-widened `StepUpdate` (from 02-01). `requireRole(['super_admin'])` and `AuthError` handling untouched. SLA/escalation targets are now configurable from Settings → Workflow without raw SQL (D-08/SLA-01).
- Fixed the pre-existing `PendingItem` contract drift in `ApprovalQueueCard.tsx`: the component's local interface declared `processKey`/`stepName`/`initiatedByName` fields the API never returns. Replaced it with the real shape from `src/server/workflow/types.ts` (`instanceId: number`, `initiatorName`, `dueAt`, `slaMinutes`, etc.), fixed the two downstream `initiatedByName` reads (header + reject-dialog copy) to `initiatorName`, and replaced the broken `item.stepName` badge with one driven by `item.currentStepKey ?? item.status`.
- Added the SLA-03 Overdue/Due-soon indicator: `slaIndicator(dueAt, slaMinutes)` computes `'overdue' | 'due-soon' | null` at render time (never persisted) — overdue when `now > dueAt`; due-soon when within the last 20% of the SLA window (`now >= dueAt - slaMinutes*60_000*0.2`). Rendered as `<StatusBadge tone="danger">Overdue</StatusBadge>` / `<StatusBadge tone="warning">Due soon</StatusBadge>` in the existing header badge row — design tokens only, no hardcoded hex.
- Widened `ApprovalHistoryProps.instanceId` from `string` to `number` (BLOCKER fix) so the whole My Approvals subtree typechecks now that `PendingItem.instanceId` is a real `number`.
- Wired three new `useSocketEvents.ts` handlers — `workflow:pending`, `workflow:reassigned`, `workflow:escalated` — each invalidating `MY_APPROVALS_KEY`, with matching `s.off(...)` calls added to the cleanup return (preserving the existing 1:1 subscribe/cleanup discipline). The My Approvals 30s poll is now a fallback, not the sole update path (NOTIF-03).

## Task Commits

1. **Task 1: Admin step PATCH — configurable SLA + escalation target** - `0c3237d` (feat)
2. **Task 2: Fix PendingItem drift + ApprovalHistory instanceId + overdue/due-soon indicator** - `7bd22bd` (feat)
3. **Task 3: Live My Approvals updates from workflow:* socket events** - `e7a12a6` (feat)

_All three tasks are single-commit (no TDD gating on this plan)._

## Files Created/Modified

- `src/app/api/workflow/admin/steps/[id]/route.ts` — `patchSchema` gains `slaMinutes`/`escalateToType`/`escalateToRef`; `updateStep` call forwards all three.
- `src/app/(dashboard)/my-approvals/_components/ApprovalQueueCard.tsx` — `PendingItem` interface corrected to the real API contract; `formatAge`/`fullTimestamp` widened to accept `string | null`; header badge fixed (`currentStepKey`/`status` instead of nonexistent `stepName`); `initiatedByName` → `initiatorName` (2 call sites); new `slaIndicator()` helper + Overdue/Due-soon `StatusBadge` render.
- `src/app/(dashboard)/my-approvals/_components/ApprovalHistory.tsx` — `ApprovalHistoryProps.instanceId` widened `string` → `number`.
- `src/hooks/useSocketEvents.ts` — three new `workflow:*` handlers invalidating `MY_APPROVALS_KEY`, matching `s.off` cleanup entries.
- `src/app/(dashboard)/my-approvals/page.tsx` — read and verified, no code change required (type flows through via the `import { type PendingItem }` from the card; `key={item.instanceId}` and `groupByObjectType` are structurally compatible with `number`).

## Decisions Made

- See `key-decisions` in frontmatter (page.tsx no-op verification, dropped unused payload params per this repo's stricter eslint unused-vars config, and the `formatAge`/`fullTimestamp` null-widening).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] `formatAge`/`fullTimestamp` didn't accept `null`**
- **Found during:** Task 2
- **Issue:** The corrected `PendingItem.createdAt` type is `string | null` (mirroring `types.ts`), but the existing render helpers were typed `(iso: string)` — would have broken `tsc --noEmit` the moment the interface was corrected.
- **Fix:** Widened both helpers to `(iso: string | null)` with an em-dash (`—`) fallback for `null`, matching the file's existing "graceful fallback" style elsewhere.
- **Files modified:** `src/app/(dashboard)/my-approvals/_components/ApprovalQueueCard.tsx`
- **Commit:** `7bd22bd`

**2. [Rule 3 - Blocking] `workflow:*` handler payload parameter unused-vars lint error**
- **Found during:** Task 3
- **Issue:** Typing the payload as `(payload: WorkflowEventPayload)` per the plan's illustrative example produced `@typescript-eslint/no-unused-vars` warnings (this repo's `eslint.config.mjs` uses the default `eslint-config-next` config, which has no `argsIgnorePattern` for underscore-prefixed args) since the handlers are pure invalidate-only triggers.
- **Fix:** Dropped the parameter entirely (`() => { queryClient.invalidateQueries(...) }`) — behaviorally identical, satisfies both the acceptance criteria (three on/off pairs, `MY_APPROVALS_KEY` invalidated) and a clean eslint run.
- **Files modified:** `src/hooks/useSocketEvents.ts`
- **Commit:** `e7a12a6`

**Total deviations:** 2 (both Rule 1/3, no checkpoint required)
**Impact on plan:** None — both are minimal, in-scope fixes required to keep the corrected types/lint green; no scope creep.

## Issues Encountered

- `npm run build` fails in this worktree with the same pre-existing Turbopack workspace-root-inference error documented in `02-01-SUMMARY.md` ("Next.js inferred your workspace root... We couldn't find the Next.js package (next/package.json) from the project directory"). Root cause is the worktree's `node_modules` not physically containing `next` (resolved via parent-directory fallback to the main checkout, which Turbopack refuses to compile from). This is an environment limitation unrelated to this plan's changes — `npx tsc --noEmit` (repo-wide, clean) and `npm test` (20 files, 179 passed / 1 skipped) are the load-bearing verification.

## User Setup Required

None for this plan. The phase-wide deploy prerequisites (migration script execution, `SOCKET_BRIDGE_SECRET` env var, optional `WORKFLOW_ESCALATION_CRON`) were already documented in 02-01/02-04 and are repeated in this plan's `<verification>` block for release-time visibility — not actioned by this executor.

## Next Phase Readiness

- All five files this plan owns (`admin/steps/[id]/route.ts`, `ApprovalQueueCard.tsx`, `ApprovalHistory.tsx`, `page.tsx` (read-only verify), `useSocketEvents.ts`) are typechecked, linted, and covered by the existing green test suite.
- This plan did not touch `engine.ts`, `server.ts`, `socket.ts`, `assignment.ts`, or `escalation.ts` (all out of scope, owned by concurrent worktrees per the parallel-execution contract).
- Cross-plan dependency note: 02-02 (concurrent worktree) adds `dueAt`/`slaMinutes` population to the `my-approvals` API's `PendingItem` payload in `engine.ts`. This plan coded the UI against the contract declared in `types.ts` (already present from 02-01) — `tsc --noEmit` was clean in this worktree without any local type extension needed, since `types.ts`'s `PendingItem` already declares `dueAt?`/`slaMinutes?` as optional fields. No UI-local type extension was required.
- Ready for merge alongside 02-02/02-03/02-04; the phase's `<success_criteria>` (SLA/escalation configurable without SQL, accurate overdue/due-soon indicator, `ApprovalHistory` typechecking end-to-end, live inbox updates with poll fallback) are all satisfied by this plan's changes.

---
*Phase: 02-sla-escalation-notifications*
*Completed: 2026-07-12*

## Self-Check: PASSED

All 4 created/modified files verified present; all 3 task commits (0c3237d, 7bd22bd, e7a12a6) verified in git log.
