# Phase 2: SLA, Escalation & Notifications - Research

**Researched:** 2026-07-12
**Domain:** Workflow-engine SLA/escalation scheduling + cross-process Socket.IO event delivery (Next.js API process ↔ standalone Socket.IO process)
**Confidence:** MEDIUM-HIGH (engine/DB findings are HIGH — read directly from source; the cross-process notification design is the one area requiring a locked decision before planning, since it changes existing infra, not just adds to it)

## Summary

This phase adds two independent capabilities to the workflow engine built in Phase 1: (1) SLA timers with auto-escalation, and (2) live Socket.IO notifications replacing the 30s poll. Both are additive to `src/server/workflow/engine.ts`/`repository.ts`/`types.ts` and require one new idempotent `ALTER TABLE` migration script (no existing migration script conventions need to change — `scripts/migrate-detailing-reopen.ts` is the exact template to copy).

**The single most important finding of this research:** the existing Socket.IO push mechanism (`src/server/events.ts` → `src/server/socket.ts`'s `emitEvent()`) is very likely a **silent no-op today** for every event fired from a Next.js API route (`pushBreakdownNew`, `pushJobCreated`, `pushDetailingAdded`, `pushRunnerUpdate`, `pushStatusChanged`). `emitEvent()` reads a module-scoped `io` variable that is only ever assigned inside `initSocketServer()`, which is called exactly once — inside `server.ts`. `server.ts` and the Next.js app (`next dev` / `next start` / the standalone `server.js`) are **two separate OS processes** in every runtime configuration found (`package.json` `dev:all` script forks them with `&`; `Dockerfile`'s `CMD` explicitly runs `tsx server.ts` and `node server.js` as two backgrounded/foregrounded processes; `docker-compose.yml`'s own comment says "Container runs two processes"). A module-level variable in one Node process is never visible in another. `docs/PROCESS-CATALOG-2026-04-23.md` independently corroborates this — it flags `workshop:updated` as "emitter not currently wired" while implying siblings work, and separately flags "branch manager escalation if SLA breached" as **missing** for the breakdown flow, i.e. exactly this phase's job. Because NOTIF-01/02/03's acceptance criteria require an approver's browser to actually receive a live update, **this phase cannot just call the existing `pushX()` helpers and be done** — it must first establish a working cross-process bridge, or the feature will appear to work in code review and unit tests (which mock `emitEvent`) while doing nothing in the running app. See "Architectural Responsibility Map" and "Common Pitfalls" below.

**Primary recommendation:** Build the SLA/escalation logic as pure additions to the engine (idempotent migration for `sla_minutes`/`escalate_to_ref`/`due_at`/`escalated_at`; escalation sweep as a `node-cron` job in `server.ts`, reusing the engine's transactional reassign path). Fix cross-process notification once, at the root, with `@socket.io/redis-adapter` (wraps the one real Socket.IO server in `server.ts`) + `@socket.io/redis-emitter` (a lightweight publisher used from *both* processes) so `startInstance`/`reassign`/the escalation sweep all call one shared `notifyWorkflow()` helper regardless of which process runs them. Both packages are official `socketio` org packages and pair naturally with the `ioredis` client already used by `src/lib/rate-limit.ts` and the `redis` service already provisioned in `docker-compose.yml` — but Redis was **not running in this dev environment** during research (see Environment Availability), so the notify helper must degrade gracefully (log-and-skip) exactly like `rate-limit.ts` already does, not throw.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| `sla_minutes`/`escalate_to_ref` step config | API / Backend (`fc_workflow_steps` + admin CRUD route) | Frontend Server (Settings UI form) | Declarative process config, same tier as existing `assigneeType`/`assigneeRef` |
| `due_at` computation | API / Backend (`engine.ts`'s `startInstance`/`decide`, inside the transaction) | Database (SQL `DATEADD` for clock consistency) | Must be computed in the same transaction as the step transition so it can never be missed or drift from `current_step_key` |
| Escalation sweep | API / Backend — but running in the **Socket.IO process** (`server.ts`), not the Next.js process | Database | `server.ts` already hosts a `node-cron` job (fleet sync) that reaches the DB via the same `getPool()` singleton; reusing that process avoids adding a third Node process |
| Socket.IO event emission (`startInstance`, manual `reassign`) | API / Backend (inside `engine.ts`, Next.js process) | Redis (transport) | Must run inside the same code path as the transactional state change so a notification is never fired for a change that didn't commit |
| Socket.IO event emission (auto-escalation) | API / Backend (inside the escalation sweep, Socket.IO process) | Redis (transport) | Same emitter helper as above — the whole point of the Redis-emitter design is that it doesn't matter which process calls it |
| Socket.IO delivery to browser | Browser / Client (`useSocketEvents.ts` / a new My-Approvals-specific listener) | — | Existing `socket.io-client` connection, existing TanStack Query invalidation pattern |
| Overdue/due-soon indicator | Frontend Server → Browser (`ApprovalQueueCard.tsx`, computed from `dueAt` returned by the API) | API / Backend (`listPendingForUser` must select+return `due_at`) | Derived display state, not stored — compute "overdue" as `dueAt < now` client-side or server-side, do not persist a boolean |

## User Constraints

No `CONTEXT.md` exists yet for this phase (this research was requested standalone/ahead of `/gsd:discuss-phase`). There are no locked user decisions to honor. The two design questions flagged below as **Open Questions** (escalation target semantics; audit-row actor attribution for automated escalation) should be confirmed with the user during discuss-phase/planning before being treated as locked.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| SLA-01 | Steps define `sla_minutes`/`escalate_to_ref`; instance `due_at` computed on step entry via idempotent migration | Migration template found (`scripts/migrate-detailing-reopen.ts`); exact columns and DDL below; `due_at` computation points identified in `engine.ts` (`startInstance` line ~104-114, `decide()` line ~237-242) |
| SLA-02 | Overdue instances auto-escalate (reassign) with immutable audit action row | `reassign()` in `engine.ts` (line 370-408) is the transactional pattern to reuse; no `CHECK` constraint on `fc_workflow_actions.action`, so a new `ESCALATE` action value is a safe, non-breaking addition; `node-cron` pattern already in `server.ts` |
| SLA-03 | My Approvals surfaces overdue/due-soon indicators | `listPendingForUser`/`PendingItem` (types.ts, engine.ts) need `dueAt`; `ApprovalQueueCard.tsx` needs an indicator — **but its `PendingItem` interface already doesn't match the real API contract** (see Common Pitfalls) so this touch-point should fix that drift too |
| NOTIF-01 | `startInstance` emits Socket.IO event to resolved approvers | `resolveStepActors()` in `assignment.ts` already computes the concrete user-id set for PERSON/GROUP steps (returns `[]` for ROLE — by design, see Open Questions); cross-process bridge is the blocking prerequisite (see Summary) |
| NOTIF-02 | `reassign`/escalation emit events to new assignee | Both call sites identified (`engine.ts` `reassign()`, new escalation sweep); same bridge |
| NOTIF-03 | My Approvals updates live from socket events | `useSocketEvents.ts` has the exact "skip echo for the actor who triggered it" pattern to copy (`detailing:added` handler); `MY_APPROVALS_KEY` query-invalidation is the integration point |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@socket.io/redis-adapter` | 8.3.0 `[ASSUMED — see Package Legitimacy Audit]` | Lets the one real Socket.IO server instance (in `server.ts`) receive broadcasts published from Redis by processes that don't run a Socket.IO server | Official `socketio` GitHub org package; documented, ioredis-compatible pattern for exactly this "separate process needs to trigger a broadcast" problem |
| `@socket.io/redis-emitter` | 5.1.0 `[ASSUMED — see Package Legitimacy Audit]` | Publishes Socket.IO-shaped events into Redis from a process with **no** Socket.IO server instance (i.e. the Next.js API process) | Official `socketio` GitHub org package, purpose-built for this exact topology; renamed from the deprecated `socket.io-emitter` in v4 |
| `ioredis` | already a dependency (`^5.10.1`) | Redis client for both the adapter's pub/sub pair and the emitter | Already used by `src/lib/rate-limit.ts`; confirmed compatible with both packages above via official docs |
| `node-cron` | already a dependency (`^4.2.1`) | Escalation sweep scheduling | Already used in `server.ts` for the fleet-listing sync; same env-var-driven schedule/off-switch pattern applies |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `zod` | already a dependency (`^4.3.6`) | Validate `sla_minutes`/`escalate_to_ref` on the admin step PATCH/POST routes | Every existing workflow admin route already validates with zod (see `src/app/api/workflow/admin/steps/[id]/route.ts`) — same pattern |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Redis pub/sub bridge (`@socket.io/redis-adapter`/`redis-emitter`) | A small internal HTTP endpoint on the same `http.Server` in `socket.ts` (e.g. `POST /internal/emit`, shared-secret header), called via `fetch()` from the Next.js process | No new dependency, no Redis requirement, works today in this dev environment (Redis wasn't running). Downside: hand-rolled auth/transport for something the ecosystem already solves; gets more awkward if the app ever needs >1 Socket.IO replica. Redis is already a required production dependency per `docker-compose.yml`, so the adapter approach doesn't add new infra, only new npm packages — recommending it as primary, with this as the documented fallback if Redis availability turns out to be a blocker in discuss-phase. |
| Per-user Socket.IO rooms (join a `user:{id}` room on connect, `io.to(...)` targeted emit) | Broadcast-to-all + client-side relevance filtering (mirrors `detailing:added`'s existing "skip echo for the actor who triggered it" pattern) | Rooms are more precise and avoid waking every connected client, but the socket connection today has **zero auth/identity handshake** (`socket.ts`'s `io.on('connection')` accepts anonymous sockets) — adding room-join would require a new auth step on the socket handshake, a bigger lift than this phase's stated scope. Broadcast + server-side-enforced `listPendingForUser` filtering on refetch is already how every other realtime feature in this app works and keeps the security boundary where it already lives (the API route, not the socket layer). |
| Seeded "system" user for automated-escalation audit rows | Relax `fc_workflow_actions.actor_user_id` to nullable via `ALTER COLUMN` | Seeding a reserved user row requires zero changes to an existing `NOT NULL` column and fits the "no FK on `fc_workflow_group_members.user_id`" precedent (loosely-typed user references are already accepted in this schema); relaxing the column is a riskier change to an established invariant relied on by `mapAction`'s `LEFT JOIN`. |

**Installation:**
```bash
npm install @socket.io/redis-adapter @socket.io/redis-emitter
```

**Version verification:** `npm view @socket.io/redis-adapter version` → `8.3.0`; `npm view @socket.io/redis-emitter version` → `5.1.0`. Both confirmed on the npm registry and cross-checked against the official `socket.io` documentation site (which names `@socket.io/redis-adapter` as the current package and shows the exact `ioredis`-based `createAdapter(pubClient, subClient)` setup). Per this session's package-legitimacy protocol, registry+official-docs confirmation is not sufficient on its own to mark `[VERIFIED]` — `slopcheck` could not be installed in this sandbox (see below), so both packages are tagged `[ASSUMED]` and must be gated behind a `checkpoint:human-verify` task before install, despite the corroborating official-docs evidence.

## Package Legitimacy Audit

`pip install slopcheck` failed silently in this sandbox (no network egress / package unavailable) and no `slopcheck` binary was available on `PATH`. Per the graceful-degradation protocol, both new packages are tagged `[ASSUMED]` rather than `[VERIFIED]`, even though registry + official-docs cross-checks below are clean.

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| `@socket.io/redis-adapter` | npm | created 2021-05-11 (~5 yrs), latest 8.3.0 | not queryable offline, but this is the canonical package linked from socket.io's own docs site | `github.com/socketio/socket.io-redis-adapter` | not run (unavailable) | `[ASSUMED]` — planner must add `checkpoint:human-verify` before `npm install` |
| `@socket.io/redis-emitter` | npm | created 2021-03-17 (~5 yrs), latest 5.1.0 | not queryable offline | `github.com/socketio/socket.io-redis-emitter` | not run (unavailable) | `[ASSUMED]` — planner must add `checkpoint:human-verify` before `npm install` |

`npm view <pkg> scripts.postinstall` returned empty for both — no postinstall script signal to flag.

**Packages removed due to slopcheck `[SLOP]` verdict:** none.
**Packages flagged as suspicious `[SUS]`:** none — both packages resolved cleanly and match the official `socketio` GitHub organization; the `[ASSUMED]` tag here reflects the *protocol's* tool-availability rule, not a legitimacy concern surfaced by evidence.

## Architecture Patterns

### System Architecture Diagram

```text
                         ┌───────────────────────────────────────────┐
                         │        Next.js process (port 4010)         │
                         │                                             │
  Domain module          │  workshopQuotations.ts / customerBills.ts   │
  calls startInstance() ─┼─▶ engine.ts: startInstance()/decide()/      │
                         │            reassign()                       │
                         │       │ (same SQL transaction)               │
                         │       ├─▶ repo.insertInstance/updateStep     │
                         │       │     + due_at = DATEADD(MINUTE, ...)  │
                         │       ├─▶ repo.insertAction (audit row)      │
                         │       ├─▶ projector.onStart/onApprove/...    │
                         │       └─▶ tx.commit()                       │
                         │             │                                │
                         │             ▼                                │
                         │   notifyWorkflow(event) ──── Emitter.emit ───┼──▶ Redis (pub/sub)
                         └───────────────────────────────────────────┘        │
                                                                                │
                         ┌───────────────────────────────────────────┐        │
                         │     Socket.IO process (server.ts, 3002)     │        │
                         │                                             │        │
  node-cron (5 min) ────▶│  escalation sweep:                          │        │
                         │   SELECT pending WHERE due_at < now()       │        │
                         │     AND escalated_at IS NULL                │        │
                         │       │ (same tx pattern as reassign())     │        │
                         │       ├─▶ repo.updateInstanceAssignee       │        │
                         │       ├─▶ repo.insertAction (action=ESCALATE)│        │
                         │       └─▶ notifyWorkflow(event) ─────────────┼── Emitter.emit
                         │                                             │        │
                         │  io = new Server(); createAdapter(pub,sub) ◀┼────────┘
                         │       (this IS the one real Socket.IO       │
                         │        instance; adapter subscribes to      │
                         │        Redis and re-broadcasts locally)      │
                         └──────────────────┬──────────────────────────┘
                                            │ WebSocket
                                            ▼
                         ┌───────────────────────────────────────────┐
                         │  Browser: useSocketEvents.ts / My Approvals │
                         │  listens for 'workflow:pending' /           │
                         │  'workflow:reassigned' → invalidates        │
                         │  MY_APPROVALS_KEY query → GET refetch       │
                         │  (server-side canActOnInstance filtering    │
                         │   is the real security boundary, unchanged) │
                         └───────────────────────────────────────────┘
```

### Recommended Project Structure

No new top-level folders — extend existing files:
```
src/server/workflow/
├── engine.ts              # add due_at computation in startInstance/decide; add escalation-target
│                           #   resolution helper; call notify() after tx.commit() in startInstance/reassign
├── repository.ts           # extend STEP_COLUMNS/INSTANCE_COLUMNS + mapStep/mapInstance for the 4 new columns;
│                           #   add updateInstanceDueAt / escalation-candidate query
├── types.ts                 # WorkflowStep gains slaMinutes/escalateToRef; WorkflowInstance gains dueAt/escalatedAt;
│                           #   WorkflowActionType gains 'ESCALATE'; PendingItem gains dueAt
├── notify.ts               # NEW — the shared notifyWorkflow() helper (Emitter wrapper), importable from
│                           #   both the Next.js process (engine.ts) and the Socket.IO process (escalation sweep)
└── escalation.ts           # NEW — pure function: find overdue instances, escalate each via the engine's
                            #   transactional reassign-equivalent path; called by server.ts's cron tick

server.ts                   # add createAdapter(pubClient, subClient) wiring; add WORKFLOW_ESCALATION_CRON job
scripts/
└── migrate-workflow-sla.ts # NEW — idempotent ALTER TABLE ADD COLUMN, mirrors migrate-detailing-reopen.ts
```

### Pattern 1: Idempotent column-addition migration (copy this template exactly)
**What:** Guarded `ALTER TABLE ... ADD` per column, checked against `INFORMATION_SCHEMA.COLUMNS`.
**When to use:** Any new nullable column on an existing `fc_*` table.
**Example (adapted from the actual `scripts/migrate-detailing-reopen.ts`):**
```typescript
// Source: scripts/migrate-detailing-reopen.ts (existing repo file, verbatim pattern)
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

const STEP_COLUMNS: Array<{ name: string; ddl: string }> = [
  { name: 'sla_minutes', ddl: 'sla_minutes INT NULL' },
  { name: 'escalate_to_ref', ddl: 'escalate_to_ref NVARCHAR(100) NULL' },
];
const INSTANCE_COLUMNS: Array<{ name: string; ddl: string }> = [
  { name: 'due_at', ddl: 'due_at DATETIME2 NULL' },
  { name: 'escalated_at', ddl: 'escalated_at DATETIME2 NULL' },
];

async function addColumns(table: string, columns: Array<{ name: string; ddl: string }>) {
  const pool = await getPool();
  for (const col of columns) {
    const exists = await pool.request().query(
      `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = '${table}' AND COLUMN_NAME = '${col.name}'`,
    );
    if (exists.recordset.length === 0) {
      await pool.request().query(`ALTER TABLE ${table} ADD ${col.ddl}`);
      console.log(`✓ added ${table}.${col.name}`);
    } else {
      console.log(`• ${table}.${col.name} already exists — skip`);
    }
  }
}

async function main() {
  await addColumns('fc_workflow_steps', STEP_COLUMNS);
  await addColumns('fc_workflow_instances', INSTANCE_COLUMNS);
  console.log('done.');
  process.exit(0);
}

main().catch((e) => { console.error('migration failed:', e); process.exit(1); });
```
No `CHECK` constraint exists on `fc_workflow_actions.action` (`VARCHAR(20) NOT NULL`, unconstrained) — adding `'ESCALATE'` (8 chars) to the `WorkflowActionType` union in `types.ts` requires no DDL change at all.

### Pattern 2: `due_at` computed inside the same transaction as the step transition
**What:** Whenever `current_step_key` is set (both in `startInstance` and in `decide()`'s non-terminal branch), also set `due_at` from the *new* step's `sla_minutes` — `NULL` if the step has no SLA.
**When to use:** `startInstance`'s `repo.insertInstance(...)` call and `decide()`'s `repo.updateInstanceStep(...)` call.
**Example:**
```sql
-- Compute in SQL (not app-side Date math) so the DB server's clock is the single
-- source of truth — matches the existing SYSDATETIME() convention throughout
-- repository.ts and avoids clock-skew between the Node process and MSSQL.
UPDATE fc_workflow_instances
SET current_step_key = @currentStepKey,
    due_at = CASE WHEN @slaMinutes IS NULL THEN NULL
                  ELSE DATEADD(MINUTE, @slaMinutes, SYSDATETIME()) END,
    escalated_at = NULL  -- reset so the new step can be escalated independently
WHERE id = @id
```
Resetting `escalated_at` to `NULL` on every step transition is deliberate: escalation should be a per-step concern (an instance that already escalated once at step A should still be escalatable at step B if step B also breaches its own SLA).

### Pattern 3: Escalation sweep reuses the engine's transactional shape
**What:** A `node-cron` tick in `server.ts` selects overdue instances, then for each one runs the *same* locking/transactional shape as `reassign()` (UPDLOCK read → update assignee → insert `ESCALATE` action → commit), inside one transaction per instance so a mid-sweep crash never leaves an instance half-escalated.
**When to use:** New `src/server/workflow/escalation.ts`, exported function `runEscalationSweep()`, called from `server.ts`'s cron callback (mirrors the existing `runFleetListingImport` cron call exactly — including its try/catch-and-log convention, not `console.error`-and-crash).
**Example:**
```typescript
// Source: pattern synthesized from engine.ts's reassign() (existing file, lines 370-408)
// and server.ts's existing fleet-listing cron block (existing file, lines 26-54).
export async function runEscalationSweep(): Promise<{ escalated: number; errors: string[] }> {
  const pool = await getPool();
  const candidates = await pool.request().query<{ id: number }>(
    `SELECT id FROM fc_workflow_instances
     WHERE status = 'pending' AND due_at IS NOT NULL
       AND due_at < SYSDATETIME() AND escalated_at IS NULL`,
  );
  let escalated = 0;
  const errors: string[] = [];
  for (const row of candidates.recordset) {
    try {
      // One transaction per instance — mirrors reassign()'s UPDLOCK + insertAction shape.
      await escalateOne(row.id); // resolves escalate_to_ref, pins assignedUserId, inserts ESCALATE action, sets escalated_at
      escalated += 1;
    } catch (e) {
      errors.push(`instance ${row.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { escalated, errors };
}
```

### Pattern 4: Shared cross-process notify helper
**What:** One function, `notifyWorkflow(event, payload)`, used from both the Next.js process (`engine.ts`) and the Socket.IO process (`escalation.ts`). Internally always publishes through the Redis `Emitter` — never calls `io.emit()` directly, even from within `server.ts` — so there is exactly one code path regardless of which process calls it.
**When to use:** After `tx.commit()` in `startInstance` and `reassign()`; after each successful escalation in the sweep.
**Example:**
```typescript
// Source: pattern synthesized from @socket.io/redis-emitter's documented usage
// (https://www.npmjs.com/package/@socket.io/redis-emitter) + this repo's existing
// src/lib/rate-limit.ts graceful-degradation convention (existing file).
import { Redis } from 'ioredis';
import { Emitter } from '@socket.io/redis-emitter';

let emitter: Emitter | null = null;
let unavailable = false;

function getEmitter(): Emitter | null {
  if (unavailable) return null;
  if (emitter) return emitter;
  try {
    const client = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (times) => (times > 5 ? (markUnavailable(), null) : Math.min(times * 200, 2000)),
    });
    client.on('error', () => {}); // ioredis requires a listener or it throws; warning is throttled elsewhere
    emitter = new Emitter(client);
    return emitter;
  } catch {
    unavailable = true;
    return null;
  }
}

export function notifyWorkflow(channel: string, payload: unknown): void {
  const e = getEmitter();
  if (!e) return; // degrade silently — the 30s poll remains the fallback (NOTIF-03's own wording)
  e.emit(channel, payload);
}
```

### Anti-Patterns to Avoid
- **Calling the existing `pushX()` helpers from `src/server/events.ts` for workflow events:** they resolve to a no-op in the Next.js process today (see Summary). Do not extend `events.ts` for this phase without first fixing the underlying `emitEvent()`/`io` singleton problem — otherwise NOTIF-01/02/03 will look done in code review and pass mocked unit tests while doing nothing at runtime.
- **Persisting a computed `overdue`/`isOverdue` boolean column:** compute it from `dueAt < now()` at read time (in `listPendingForUser` or client-side), exactly like the existing Status Resolver pattern (`resolveVehicleStatus()`) derives status from facts rather than storing it — a stored boolean would drift the instant time passes without a write.
- **Escalating inside the same cron tick more than once per instance:** always gate on `escalated_at IS NULL` in the sweep's `WHERE` clause; without it, every 5-minute tick would re-escalate (and re-notify) an instance that's still overdue after its first escalation.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Cross-process Socket.IO event delivery | A bespoke message queue or polling table between the two processes | `@socket.io/redis-adapter` + `@socket.io/redis-emitter` | Purpose-built, officially maintained solution for precisely this "trigger a broadcast from a process without a Socket.IO server" problem; Redis is already required production infra |
| Cron scheduling | A manual `setInterval` loop | `node-cron` (already a dependency, already used in `server.ts`) | Consistent with the existing fleet-sync job's validate/schedule/off-switch pattern; no reason to introduce a second scheduling mechanism |
| SLA deadline math | App-side `Date` arithmetic | SQL `DATEADD(MINUTE, @slaMinutes, SYSDATETIME())` | Matches every other timestamp in this schema (`SYSDATETIME()` is the sole time source throughout `repository.ts`); avoids Node-process-clock vs. DB-server-clock skew |

**Key insight:** every piece of this phase that looks like it needs new infrastructure (message bus, scheduler, time math) actually has an existing, already-adopted answer in this codebase or its already-provisioned dependencies (Redis, `node-cron`, `ioredis`, `SYSDATETIME()`). The only genuinely new piece of infrastructure is the Redis adapter/emitter pair, and even that reuses infra (`docker-compose.yml`'s `redis` service) that's already there for a different purpose (rate limiting).

## Common Pitfalls

### Pitfall 1: Assuming the existing `pushX()`/`emitEvent()` pattern already works cross-process
**What goes wrong:** A plan that says "call `pushWorkflowPending()` from `startInstance`, mirroring `pushBreakdownNew`" will compile, pass mocked tests, and appear finished — but deliver nothing to any connected browser, because `io` is `null` in the Next.js process.
**Why it happens:** `src/server/socket.ts`'s `io` is a module-scoped singleton, only populated by `initSocketServer()`, which only runs inside `server.ts`. Every runtime topology found (`dev:all` script, `Dockerfile` CMD, `docker-compose.yml`) runs `server.ts` and the Next.js app as two separate OS processes that share no memory.
**How to avoid:** Build the Redis-backed `notifyWorkflow()` helper (Pattern 4) as this phase's first task, before wiring any `engine.ts` call sites to it. Do not reuse `src/server/events.ts`'s existing helpers for workflow events.
**Warning signs:** A "smoke test" that only asserts `emitEvent`/`pushX` was *called* (as the existing route `.test.ts` files do) will pass regardless of this bug — it doesn't prove delivery. Any acceptance check for NOTIF-01/02/03 needs an actual connected `socket.io-client` in the loop (or, at minimum, an integration test against a real Redis + a real `io.on('connection')` listener), not just a mocked function-call assertion.

### Pitfall 2: `PendingItem`'s UI contract already doesn't match the API response shape
**What goes wrong:** `src/app/(dashboard)/my-approvals/_components/ApprovalQueueCard.tsx` declares a local `PendingItem` interface with `processKey`, `stepName`, and `initiatedByName` fields — **none of which the actual API response contains.** `GET /api/workflow/my-approvals` returns `engine.ts`'s `PendingItem` (from `types.ts`) verbatim, which has `objectType`/`currentStepKey`/`initiatorName` (not `initiatedByName`), and no `processKey`/`stepName` at all. Because the fetch call is typed via a locally-declared response interface (not inferred from a shared schema), TypeScript cannot catch this — it silently compiles, and at runtime `item.stepName` and `item.processKey` are `undefined`, and `item.initiatedByName` always falls through to the `User ${item.initiatedBy}` fallback.
**Why it happens:** No shared type/schema exists between the API route and this specific client component; the two were written independently.
**How to avoid:** SLA-03 already requires touching both `listPendingForUser`/`PendingItem` (to add `dueAt`) and `ApprovalQueueCard.tsx` (to render the indicator) — fix the field-name/shape drift as part of the same edit, since both files are already in scope. Either rename the engine's `initiatorName` → `initiatedByName` (a one-line rename, no callers outside this UI depend on the old name per a repo grep) or fix the component to read `initiatorName`; either is fine, but leaving the mismatch in place means the new `dueAt`/overdue field would be the *second* silently-broken field on this card.
**Warning signs:** `StatusBadge status={item.stepName}` rendering blank/undefined in the UI; "Raised by User {id}" always showing instead of a real name.

### Pitfall 3: Escalation target semantics are underspecified by the literal requirement text
**What goes wrong:** SLA-01 names exactly one new step column, `escalate_to_ref`, with no paired `escalate_to_type`. Every other declarative-assignee concept in this engine (`assigneeType`/`assigneeRef`) is a *pair* because an assignee can be a PERSON, ROLE, or GROUP. A single `escalate_to_ref` column is ambiguous unless escalation targets are constrained to PERSON-only (a specific user id), which is also the simplest reading consistent with `reassign()`'s existing single-`toUserId` pin model.
**Why it happens:** The requirement was written at the "what" level; the "who can an escalation target be" design question was not resolved before this research.
**How to avoid:** Recommend treating `escalate_to_ref` as PERSON-only (a user id string) for this phase, matching `reassign()`'s existing shape exactly — this is the lowest-risk reading and requires no engine changes beyond what SLA-02 already needs. Flag ROLE/GROUP escalation targets as a v2 extension requiring a paired `escalate_to_type` column, and confirm this reading explicitly during discuss-phase/planning rather than assuming silently. See Open Questions.
**Warning signs:** A plan that tries to resolve `escalate_to_ref` through `resolveStepActors()`-style GROUP/ROLE expansion is scope-creeping beyond the literal requirement and needs a paired type column it doesn't have.

### Pitfall 4: `fc_workflow_actions.actor_user_id` is `NOT NULL` with no existing "system actor" convention
**What goes wrong:** An automated escalation has no human actor. `fc_workflow_actions.actor_user_id INT NOT NULL` (no FK, per the migration's own comment pattern for `fc_workflow_group_members`) has no reserved "system" value, and nothing in this codebase (checked `fleetListingImport.ts` and other automated-write paths) has ever needed a "who did this automated thing" attribution before.
**Why it happens:** Every other insert into `fc_workflow_actions` today is triggered by an authenticated human request (`approve`/`reject`/`reassign`/`cancel` all take `actorUserId` from `getUserFromRequest`/`requireRole`).
**How to avoid:** Seed one reserved user row (e.g. `email='system@fleetops.internal'`, non-loginable) via an idempotent seed script mirroring the existing `scripts/seed-*.ts` conventions, and use its id as `actorUserId` for `ESCALATE` actions. This requires no schema change to the `NOT NULL` column and is consistent with the schema's existing tolerance for loosely-typed user references (`fc_workflow_group_members.user_id` already has no FK). Do not relax `actor_user_id` to nullable — that's a change to an established invariant relied on by `mapAction`'s `LEFT JOIN u ON u.id = a.actor_user_id`, for a problem the seed-row approach solves without any DDL change.
**Warning signs:** A migration that adds `ALTER COLUMN actor_user_id INT NULL` is solving this the harder way.

## Code Examples

### Reusable transactional-mock test pattern (already established in Phase 1, applies directly here)
```typescript
// Source: src/server/workflow/engine.test.ts (existing file, Phase 1) — sql.Transaction/
// sql.Request MUST be mocked with named function expressions, not arrow functions, under
// this repo's installed vitest 4.1.8 (tinyspy enforces [[Construct]] semantics).
function TransactionImpl(this: unknown) { return makeTx(); }
// NOT: Transaction: vi.fn().mockImplementation(() => makeTx())  — throws "is not a constructor"
```
Any new test for `due_at` computation in `startInstance`/`decide()`, or for the escalation sweep's transactional shape, must follow this exact convention — it is not optional, it is a hard requirement of the installed vitest version.

### ioredis + redis-adapter setup for `server.ts`
```typescript
// Source: https://socket.io/docs/v4/redis-adapter/ (official docs, WebFetch-verified this session)
import { Redis } from 'ioredis';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';

const pubClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
const subClient = pubClient.duplicate();
const io = new Server(server, { adapter: createAdapter(pubClient, subClient), cors: { /* existing config */ } });
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|---------------|--------|
| `socket.io-emitter` (deprecated npm package name) | `@socket.io/redis-emitter` (scoped package) | Socket.IO v4 | Any research/training-data reference to `socket.io-emitter` should be treated as stale; use the scoped `@socket.io/` package name |
| `socket.io-redis` (deprecated npm package name) | `@socket.io/redis-adapter` (scoped package) | Socket.IO v4 | Same rename; several older tutorials/StackOverflow answers still reference the old name |

**Deprecated/outdated:** `socket.io-redis` and `socket.io-emitter` — both superseded by their `@socket.io/`-scoped equivalents; do not install the old names.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `@socket.io/redis-adapter`/`@socket.io/redis-emitter` are legitimate, current, ioredis-compatible packages at versions 8.3.0/5.1.0 | Standard Stack, Package Legitimacy Audit | Low — corroborated by both npm registry and official socket.io documentation; tagged `[ASSUMED]` only because `slopcheck` was unavailable in this sandbox, not because of any adverse evidence. Planner should still gate the install behind `checkpoint:human-verify` per protocol. |
| A2 | The existing `pushX()`/`emitEvent()` mechanism is a cross-process no-op today | Summary, Common Pitfalls | High if wrong — this is the linchpin of the whole notification architecture recommendation. Confidence is HIGH based on direct source reading (`socket.ts`'s module-scoped `io`, `initSocketServer()`'s single call site, `Dockerfile`/`docker-compose.yml`'s two-process topology) and is independently corroborated by `docs/PROCESS-CATALOG-2026-04-23.md` flagging sibling emitters as "not currently wired"/"missing." Recommend the planner insert a quick empirical verification task (e.g. connect a `socket.io-client` to a running `npm run dev:all` and confirm whether an existing `pushJobCreated()` call is actually received) before committing engineering effort to the Redis bridge, since if this assumption is somehow wrong, the simpler original in-process wiring should be used instead. |
| A3 | `escalate_to_ref` is PERSON-only (a user id), no paired `escalate_to_type` needed this phase | Common Pitfalls (Pitfall 3), Open Questions | Medium — if the business actually wants ROLE/GROUP escalation targets, the schema/plan under-scopes and would need a follow-up migration adding `escalate_to_type` |
| A4 | A seeded "system" user is the right fix for `ESCALATE` action rows' `actor_user_id`, rather than relaxing the column to nullable | Common Pitfalls (Pitfall 4) | Low-Medium — either approach works; the seeded-user approach was chosen for lower migration risk, but the discuss-phase should confirm this is acceptable (e.g. that a "Workflow Automation" name showing up in the audit history UI is desired, not confusing) |
| A5 | Redis is not guaranteed running in every dev/deploy environment (confirmed empirically absent on the research machine) | Environment Availability, Architecture Patterns (Pattern 4's graceful degradation) | Low — directly observed (`docker ps` showed no redis container, `redis-cli` not installed) during this research session; the graceful-degradation design already accounts for this |

## Open Questions

1. **Should `escalate_to_ref` support ROLE/GROUP escalation targets, or PERSON-only?**
   - What we know: The requirement names only one column; `reassign()`'s existing model pins to exactly one user id.
   - What's unclear: Whether the business need is "escalate to my manager" (a specific person, resolvable at seed time) or "escalate to the finance role" (any current role-holder, resolved dynamically like `ROLE`-type steps).
   - Recommendation: Default to PERSON-only for this phase (lowest risk, matches literal requirement); confirm with the user during discuss-phase before locking. If ROLE/GROUP support is wanted, it needs a paired `escalate_to_type` column and an escalation-time resolution step (pick one concrete user from the role/group, since `assignedUserId` is still a single-user pin) — a materially bigger design than a single-person escalation.

2. **Is the cross-process notification gap (Assumption A2) actually confirmed as broken in the currently-running dev/staging environment, or does something outside the source tree compensate for it?**
   - What we know: Source-code and infra-file reading strongly indicates it's broken; one internal doc (`PROCESS-CATALOG-2026-04-23.md`) corroborates for at least one sibling event.
   - What's unclear: Whether this has simply never been noticed because 30s polling elsewhere masks it, or whether there's a reverse proxy / sidecar not represented in the repo that bridges the two processes.
   - Recommendation: Planner should schedule a first, cheap verification task (start `npm run dev:all`, trigger any existing `pushX()` call e.g. via the breakdowns route, and check with a raw `socket.io-client` test script whether the event is received) before building the Redis bridge — confirms the premise cheaply before investing in the fix.

3. **What "due-soon" threshold should trigger the SLA-03 amber/warning indicator (as opposed to red/overdue)?**
   - What we know: SLA-03 says "overdue / due-soon indicators" but no threshold is specified anywhere in REQUIREMENTS.md or CONCERNS.md.
   - What's unclear: A fixed window (e.g. "due within 2 hours") vs. a percentage of the step's own `sla_minutes` (e.g. "within the last 20% of the SLA window") — the latter scales sensibly across steps with very different SLA lengths (a 30-minute SLA vs. a 3-day SLA).
   - Recommendation: Use a percentage-of-window threshold (e.g. last 20% of `sla_minutes` remaining) computed at read time from `dueAt`/`sla_minutes`, not a fixed constant — confirm the exact percentage with the user during discuss-phase.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Redis (local) | `@socket.io/redis-adapter`/`redis-emitter` cross-process bridge | ✗ (not running on this dev machine — `docker ps` showed no redis container, `redis-cli` not on PATH) | — | `notifyWorkflow()` degrades to a silent no-op (mirrors `src/lib/rate-limit.ts`'s existing fallback pattern); the 30s poll remains functional as the fallback per NOTIF-03's own wording ("instead of relying **solely** on the 30s poll") |
| Docker | Local Redis via `docker-compose.yml` | ✓ (Docker client present, `docker info` succeeded) | 29.6.1 (client) | `docker compose up redis` will start a local Redis for dev if the team wants live-notification testing locally |
| Node.js | Runtime | ✓ | v24.12.0 | — |
| `ctx7` CLI (Context7 fallback) | Documentation lookups in this research session | ✗ (not on PATH; no MCP Context7 tools were exposed to this agent either) | — | Used `WebFetch`/`WebSearch` against official socket.io docs and npm registry directly; findings cross-checked against multiple sources per the verification protocol |

**Missing dependencies with no fallback:** none — every gap found has a documented fallback above.
**Missing dependencies with fallback:** Redis (local dev) — degrade-to-poll-only fallback; Docker-based `docker compose up redis` available if live notification testing is wanted in dev.

## Sources

### Primary (HIGH confidence)
- Direct source reading: `src/server/workflow/engine.ts`, `repository.ts`, `types.ts`, `assignment.ts`, `projections/index.ts`, `src/server/socket.ts`, `src/server/events.ts`, `src/hooks/useSocketEvents.ts`, `server.ts`, `scripts/migrate-workflow-engine.ts`, `scripts/migrate-detailing-reopen.ts`, `Dockerfile`, `docker-compose.yml`, `package.json`, `vitest.config.ts`, all workflow API routes and Settings/workflow admin UI components under `src/app/`.
- https://socket.io/docs/v4/redis-adapter/ — official docs, WebFetch-verified this session, confirms ioredis compatibility and current package name/version.
- `npm view @socket.io/redis-adapter version` / `npm view @socket.io/redis-emitter version` — registry-verified this session (8.3.0 / 5.1.0).

### Secondary (MEDIUM confidence)
- `docs/PROCESS-CATALOG-2026-04-23.md` — internal project documentation, not independently re-verified against current code but corroborates the cross-process notification gap for at least one sibling event ("socket `workshop:updated` (emitter not currently wired — missing)") and independently names "branch manager escalation if SLA breached" as a missing piece of the breakdown flow.
- WebSearch results confirming `@socket.io/redis-emitter`'s purpose and API shape (npm package page, official `socketio` GitHub org repo) — cross-checked against the WebFetch of the official docs page.

### Tertiary (LOW confidence)
- None used as load-bearing claims in this research.

## Metadata

**Confidence breakdown:**
- Standard stack (SLA/escalation/migration mechanics): HIGH — read directly from existing, working code and its exact idempotent-migration template.
- Standard stack (Redis adapter/emitter): MEDIUM-HIGH — officially documented and registry-confirmed, but `[ASSUMED]` per protocol since `slopcheck` was unavailable; also genuinely new infra usage for this codebase (Redis is currently only used for rate-limiting).
- Architecture (cross-process notification gap): HIGH confidence in the *diagnosis* (directly verified against source + infra files); MEDIUM confidence that no external compensating mechanism exists (see Open Question 2) — recommend planner schedule a cheap empirical check before committing to the full Redis-bridge build.
- Pitfalls: HIGH — all four are grounded in direct source reads, not inference.

**Research date:** 2026-07-12
**Valid until:** 30 days (stable domain — no fast-moving external API surface other than the two new npm packages, which are themselves 5-year-old stable libraries)
