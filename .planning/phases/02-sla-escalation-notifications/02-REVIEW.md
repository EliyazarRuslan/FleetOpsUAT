---
phase: 02-sla-escalation-notifications
reviewed: 2026-07-12T00:00:00Z
depth: standard
files_reviewed: 13
files_reviewed_list:
  - scripts/migrate-workflow-sla.ts
  - src/server/workflow/types.ts
  - src/server/workflow/repository.ts
  - src/server/workflow/notify.ts
  - src/server/workflow/engine.ts
  - src/server/workflow/escalation.ts
  - src/server/workflow/assignment.ts
  - src/server/socket.ts
  - server.ts
  - src/app/api/workflow/admin/steps/[id]/route.ts
  - src/app/(dashboard)/my-approvals/_components/ApprovalQueueCard.tsx
  - src/app/(dashboard)/my-approvals/_components/ApprovalHistory.tsx
  - src/hooks/useSocketEvents.ts
findings:
  critical: 1
  warning: 5
  info: 8
  total: 14
status: issues_found
---

# Phase 02: Code Review Report

**Reviewed:** 2026-07-12
**Depth:** standard
**Files Reviewed:** 13
**Status:** issues_found

## Summary

Reviewed the SLA/escalation/notification phase: migration script, due_at stamping in the engine, the transactional escalation sweep, the HTTP notify bridge, the `/internal/emit` endpoint, and the My Approvals live-update UI. The core security posture is solid: the bridge fails closed on a missing secret, compares in constant time, caps the body, and `notifyWorkflow` itself never throws or blocks. SQL is parameterized throughout (the migration's interpolated identifiers come from constants, which project rules permit).

However, the stated invariant "notify failure must never fail workflow mutations" is violated one layer above `notifyWorkflow`: the post-commit notification-target resolution and re-reads run inside the mutation's own try/catch, so a transient DB error *after commit* reports a committed mutation as failed (CR-01). The escalation sweep also has a lock-scope gap — it does not re-verify overdue/not-yet-escalated state under the UPDLOCK it takes (WR-01) — and a PERSON escalation ref is trusted to be numeric without validation at either the route or the sweep (WR-02), while the sweep's per-instance error details are silently dropped by the cron logger (WR-03).

## Critical Issues

### CR-01: Post-commit notification path can fail a committed workflow mutation

**File:** `src/server/workflow/engine.ts:148` (also `engine.ts:300`, `engine.ts:364`, `engine.ts:427`; same class in `src/server/workflow/escalation.ts:95-104`)
**Issue:** The phase invariant is that notification failures must never fail workflow mutations. `notifyWorkflow()` honors this (fire-and-forget, never throws), but the code that *prepares* the notification does not. In `startInstance`, after `tx.commit()` succeeds, `resolveStepActors(start, instance)` runs — which performs DB queries (`getActiveDelegateUserId`, `listGroupMemberIds`). It executes inside the outer `try`, so a transient DB error there is caught at line 155 and returned as `fail('Failed to start workflow')` even though the instance **committed**. The same pattern exists in `decide()` (post-commit `getInstanceById` re-read at line 300), `cancel()` (line 364), and `reassign()` (line 427): a failure after commit reports the mutation as failed.

This is not merely cosmetic: domain callers (e.g., quotation submission) that receive `success: false` may take compensating action or surface a retriable error while an open instance / committed transition exists — divergence between domain state and workflow state. For `decide()`, a user shown "Failed to approve" will retry against an instance that already advanced.

In `escalateOne`, the post-commit `getInstanceById`/`resolveStepActors` (lines 95-104) throwing causes a *committed* escalation to be counted as an error and excluded from `escalated` — misreporting, though the `escalated_at` guard prevents re-mutation.
**Fix:**
```typescript
await tx.commit();

// Post-commit work must never fail the committed mutation.
try {
  const targetUserIds = await resolveStepActors(start, instance);
  notifyWorkflow('workflow:pending', {
    instanceId: instance.id,
    objectType: instance.objectType,
    targetUserIds,
  });
} catch (notifyErr) {
  console.error('startInstance: post-commit notify prep failed (instance committed):', notifyErr);
}
return ok(instance);
```
Apply the same isolation to the post-commit re-reads in `decide`/`cancel`/`reassign` (fall back to returning the in-memory instance or a re-read wrapped in its own try/catch) and to `escalateOne`'s post-commit block (return `true` regardless of notify-prep failure).

**Resolution:** fixed in c2ab82f — post-commit notify prep and re-reads across `startInstance`/`decide`/`cancel`/`reassign`/`escalateOne` are wrapped in their own try/catch (console.error + success with re-read or in-memory fallback data).

## Warnings

### WR-01: Escalation sweep does not re-verify overdue state under its lock (TOCTOU)

**File:** `src/server/workflow/escalation.ts:66-91`
**Issue:** `listEscalationCandidates()` filters `status='pending' AND due_at < now AND escalated_at IS NULL` *outside* any transaction. `escalateOne` then takes an UPDLOCK on the instance but only checks `!instance || !instance.currentStepKey`. Two races slip through:
1. **Approve advances the instance between listing and locking.** `decide()` moves it to the next step with a *fresh* `due_at` and `escalated_at = NULL`; `currentStepKey` is non-null, so `escalateOne` proceeds and escalates the brand-new step immediately — clearing/repinning the assignee and inserting an ESCALATE audit row for a step whose SLA has not lapsed.
2. **Overlapping sweeps.** node-cron does not serialize async ticks; if a sweep outlives the interval, two `escalateOne` calls on the same id both proceed (the second reads `escalatedAt != null` but never checks it), producing duplicate ESCALATE audit rows and double notifications.

Terminal statuses are safely excluded (completion nulls `current_step_key`), but the pending-path races are real.
**Fix:** Re-verify inside the transaction, on the locked read:
```typescript
const instance = await repo.getInstanceById(id, new sql.Request(tx), true);
if (
  !instance ||
  instance.status !== 'pending' ||
  !instance.currentStepKey ||
  instance.escalatedAt != null ||
  !instance.dueAt ||
  Date.parse(instance.dueAt) > Date.now()
) {
  await tx.rollback().catch(() => {});
  return false;
}
```

**Resolution:** fixed in 6d01f0a — `escalateOne` re-verifies the full overdue predicate (pending, current step, `escalated_at IS NULL`, `due_at` set and past) on the UPDLOCKed read and skips stale candidates.

### WR-02: Non-numeric PERSON escalation ref produces NaN → sweep fails forever

**File:** `src/server/workflow/escalation.ts:78` (root cause admitted at `src/app/api/workflow/admin/steps/[id]/route.ts:31`)
**Issue:** `const pinnedUserId = step.escalateToType === 'PERSON' ? Number(step.escalateToRef) : null;` has no `Number.isFinite` guard — contrast `engine.ts`'s `stepAssignee()` (line 59-65) and `assignment.ts` (line 47-49), which both guard. The admin PATCH schema accepts any trimmed string ≤100 chars for `escalateToRef` with no cross-check that a `PERSON` type carries a numeric ref. One admin typo ("jsmith" instead of a user id) makes `Number(...)` return `NaN`, which the mssql driver rejects for `sql.Int` — `escalateOne` throws, the transaction rolls back, and because `escalated_at` is never stamped, the same instance fails again on **every sweep, indefinitely** — and the failure text is never printed (WR-03).
**Fix:** (a) In the route schema, refine: when `escalateToType === 'PERSON'`, require `escalateToRef` to match `/^\d+$/` (mirror whatever validation `assigneeRef` should have). (b) Defensively in `escalation.ts`:
```typescript
const pinnedUserId =
  step.escalateToType === 'PERSON' && Number.isFinite(Number(step.escalateToRef))
    ? Number(step.escalateToRef)
    : null;
```
(with a skip-and-log when a PERSON target is unparseable, so the instance doesn't silently escalate to "nobody").

**Resolution:** fixed in 6d01f0a — `escalateOne` skips-and-logs non-numeric PERSON refs (`Number.isFinite` guard, console.error naming the step), and the admin PATCH schema rejects `escalateToType=PERSON` without a `/^\d+$/` `escalateToRef`.

### WR-03: Sweep error details are discarded — only the count is logged

**File:** `server.ts:78-82`
**Issue:** `runEscalationSweep()` deliberately collects per-instance failures into `res.errors` so the sweep survives them, but the cron logger prints only `errors ${res.errors.length}`. The messages themselves (`instance 42: Validation failed for parameter 'assignedUserId'…`) are never emitted anywhere. Combined with WR-02, a permanently failing instance shows up as an eternal, uninspectable `errors 1`. This violates the project rule "Don't swallow errors silently — fire-and-forget side effects must still `console.error`."
**Fix:**
```typescript
if (res.errors.length) {
  console.error(`[escalation-cron] sweep errors: ${res.errors.join('; ')}`);
}
```

**Resolution:** fixed in 2b2a640 — the escalation cron now `console.error`s the joined per-instance error messages whenever the sweep reports failures.

### WR-04: Code hard-depends on unrun migration — deploy-before-migrate is a total workflow outage

**File:** `src/server/workflow/repository.ts:130-139` (with `scripts/migrate-workflow-sla.ts` as the prerequisite)
**Issue:** `STEP_COLUMNS` and `INSTANCE_COLUMNS` now unconditionally select `sla_minutes, escalate_to_type, escalate_to_ref, due_at, escalated_at`, and `insertInstance`/`updateInstanceStep` write `due_at`. If this code reaches an environment before `scripts/migrate-workflow-sla.ts` runs, **every** workflow read and write throws `Invalid column name` — not just the new SLA features but the entire existing approval engine (My Approvals, approve/reject, quotations). Additionally, until `relaxActorUserIdNull` runs, any ESCALATE insert hits the `actor_user_id NOT NULL` constraint. The migration is documented as a prerequisite, but nothing in code or CI enforces the ordering, and the failure mode is a full-module outage rather than graceful degradation.
**Fix:** Run the migration as an explicit pre-deploy step (documented in the release checklist), and consider a startup assertion in the socket/web boot path (`SELECT TOP 0 due_at, escalated_at FROM fc_workflow_instances`) that logs a loud, unambiguous error naming the missing migration.

**Resolution:** accepted — deploy prerequisite documented in 2b2a640. The `scripts/migrate-workflow-sla.ts` header now states the hard migrate-before-deploy ordering and the full-outage failure mode; runtime column-existence probing was deliberately not added to the hot path.

### WR-05: Mid-chain approvals never notify the next step's assignees

**File:** `src/server/workflow/engine.ts:299-301`
**Issue:** `startInstance` emits `workflow:pending`, `reassign` emits `workflow:reassigned`, and the sweep emits `workflow:escalated` — but `decide()` emits nothing after committing an APPROVE that advances the instance to a *next APPROVAL step*. In a multi-step chain (the common case for an approval engine), the second approver gets no live event and waits on the 30s poll, and other viewers' queues keep showing the already-actioned item until their poll fires. This is inconsistent with the phase goal ("live My Approvals updates") and with the pattern already established two functions above.
**Fix:** After `tx.commit()` in `decide()` (inside the CR-01 isolation block), when `!terminalStatus`:
```typescript
const targetUserIds = await resolveStepActors(nextStep!, updated);
notifyWorkflow('workflow:pending', {
  instanceId: instance.id,
  objectType: instance.objectType,
  targetUserIds,
});
```
Emitting on terminal transitions too (so open queues drop the item live) is a cheap bonus — the client handler is already just a query invalidation.

**Resolution:** fixed in c2ab82f — `decide()` now emits `workflow:pending` to the next step's resolved actors after committing a non-terminal transition, inside the CR-01 failure-isolation block. (Terminal-transition emission was left as-is: the review lists it as an optional bonus.)

## Info

### IN-01: Overdue instances with no escalation target are re-locked and rolled back every sweep, forever

**File:** `src/server/workflow/repository.ts:575-583`, `src/server/workflow/escalation.ts:72-75`
**Issue:** `listEscalationCandidates` selects on `due_at`/`escalated_at` only; it never joins `fc_workflow_steps` to check for an escalation target. An instance whose step has `sla_minutes` but no `escalate_to_*` (the admin route allows this combination) is overdue forever: every 5 minutes the sweep begins a transaction, takes an UPDLOCK on that live instance row, and rolls back — indefinite churn that briefly contends with real approve/reject transactions.
**Fix:** Join the current step in the candidate query and add `AND s.escalate_to_type IS NOT NULL AND s.escalate_to_ref IS NOT NULL`.

### IN-02: Bridge body cap counts UTF-16 units on a lossy Buffer→string concat

**File:** `src/server/socket.ts:79-89`
**Issue:** `body += chunk` stringifies each Buffer chunk independently — a multi-byte UTF-8 sequence split across chunk boundaries decodes to replacement characters (JSON.parse then 400s), and `body.length` counts UTF-16 code units, so the 64KB "byte" cap can actually admit ~3-4x that in bytes. Harmless for today's tiny ASCII payloads, but latent (NVARCHAR `objectId` values can be non-ASCII).
**Fix:** Accumulate `Buffer` chunks (`chunks.push(chunk); size += chunk.length`) and `Buffer.concat(chunks).toString('utf8')` on end; compare `size` against the cap.

### IN-03: Secret comparison leaks secret length via early return

**File:** `src/server/socket.ts:35-40`
**Issue:** `if (providedBuf.length !== expectedBuf.length) return false;` short-circuits before `timingSafeEqual`, leaking the secret's length to a network attacker probing `/internal/emit` (the port is LAN-reachable — see IN-04). Low practical risk for a long random secret, but trivially hardened.
**Fix:** Compare fixed-length digests: `crypto.timingSafeEqual(sha256(provided), sha256(expected))`.

### IN-04: /internal/emit is reachable on all interfaces, not just loopback

**File:** `src/server/socket.ts:150`, `src/server/workflow/notify.ts:54`
**Issue:** The bridge's only legitimate caller posts to `127.0.0.1`, but `server.listen(port)` binds all interfaces (necessarily, since browsers connect to Socket.io on the same port). Any host on the LAN can probe the endpoint; the secret gate holds, but defense-in-depth is cheap here.
**Fix:** In `bridgeRequestHandler`, reject non-loopback callers before the secret check: `const addr = req.socket.remoteAddress; if (addr !== '127.0.0.1' && addr !== '::1' && addr !== '::ffff:127.0.0.1') { res.writeHead(403).end(); return; }`

### IN-05: Workflow events broadcast approver user-ids and object ids to every connected client

**File:** `src/server/socket.ts:104`, `src/server/workflow/escalation.ts:98-103`, `src/hooks/useSocketEvents.ts:145-155`
**Issue:** `io.emit` broadcasts `{ instanceId, objectType, objectId, targetUserIds }` to all connected sockets (connections are unauthenticated; CORS does not stop non-browser clients). The client ignores `targetUserIds` entirely and just invalidates its query — so the payload's identifying fields serve no purpose while being visible to anyone who connects. Data exposure is minimal (numeric ids), and the server-side `canActOnInstance` correctly gates the actual refetch, but the payload should carry only what the client uses.
**Fix:** Trim the emitted payload to `{ channel }`-level signal (or at minimum drop `targetUserIds`/`objectId`), or move to per-user rooms when socket auth lands.

### IN-06: Migration existence checks omit TABLE_SCHEMA

**File:** `scripts/migrate-workflow-sla.ts:38`
**Issue:** The `INFORMATION_SCHEMA.COLUMNS` lookups filter only `TABLE_NAME`/`COLUMN_NAME`; a same-named table in another schema would cause a false "already exists" skip. The interpolated identifiers come from in-file constants, which the project's SQL rules permit. Low risk on a single-schema DB.
**Fix:** Add `AND TABLE_SCHEMA = 'dbo'` (matching the other `scripts/migrate-*.ts` conventions if they do the same).

### IN-07: ApprovalHistory client type drifts from the server contract

**File:** `src/app/(dashboard)/my-approvals/_components/ApprovalHistory.tsx:7-16`
**Issue:** Client declares `id: string` and `createdAt: string`, but the server's `WorkflowActionRecord` has `id: number` and `createdAt: string | null`. A null `createdAt` at runtime reaches `formatTimestamp` where `new Date(null as unknown as string)` yields the 1970 epoch (valid date, so the NaN guard does not trip) and renders "Jan 1, 12:00 AM". `actorUserId: number | string | null` hedges in yet a third direction. In practice `created_at` defaults to `SYSDATETIME()`, so this is latent.
**Fix:** Mirror the server type (`id: number; createdAt: string | null`) and have `formatTimestamp` accept `string | null`, returning an em dash for null.

### IN-08: DELETE step can strand a live instance on a missing step

**File:** `src/app/api/workflow/admin/steps/[id]/route.ts:83-110` (pre-existing behavior, file touched this phase)
**Issue:** `deleteStep` removes the row unconditionally. If the step is a pending instance's `current_step_key`, `decide()` thereafter fails with "Current workflow step not found" and `escalateOne` silently skips — the instance is bricked until manual DB surgery. Introduced in the original engine commit (042ab20), not this phase, but the phase raises the stakes: the sweep now touches these orphans every tick.
**Fix:** Before deleting, check `fc_workflow_instances` for `status='pending' AND current_step_key = (step's key) AND process_id = (step's process)` and return 409 with a clear message.

## Conventions

Standalone rule-pack findings (advisory, never blocking). Both flagged catch blocks do call `console.error`, which is the "log-and-handle deliberately" branch the fix text permits — recorded for completeness:

### CV-01: Catch-block style (architectural-split)

**File:** `server.ts:44`
**Deviation:** catch block flagged as swallowing the error (no rethrow/wrap).
**Convention:** architectural-split: error handling — swallowed catches hide failures.
**Suggested fix:** rethrow, wrap (`throw new Error(..., { cause })`), or log-and-handle deliberately. (Current code does `console.error('[fleet-cron] uncaught failure:', e)` — acceptable as deliberate log-and-handle.)

### CV-02: Catch-block style (architectural-split)

**File:** `server.ts:83`
**Deviation:** catch block flagged as swallowing the error (no rethrow/wrap).
**Convention:** architectural-split: error handling — swallowed catches hide failures.
**Suggested fix:** rethrow, wrap, or log-and-handle deliberately. (Current code does `console.error('[escalation-cron] uncaught failure:', e)` — acceptable, but see WR-03 for the *inner* error details that are genuinely dropped.)

---

_Reviewed: 2026-07-12_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
