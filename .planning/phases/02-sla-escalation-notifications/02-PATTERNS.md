# Phase 2: SLA, Escalation & Notifications - Pattern Map

**Mapped:** 2026-07-12
**Files analyzed:** 9 (new + modified)
**Analogs found:** 9 / 9

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|--------------------|------|-----------|-----------------|----------------|
| `scripts/migrate-workflow-sla.ts` | migration | batch (idempotent DDL) | `scripts/migrate-detailing-reopen.ts` | exact |
| `src/server/workflow/types.ts` | model | transform (type defs) | itself (extend in place) | exact |
| `src/server/workflow/repository.ts` | service (data access) | CRUD | itself (extend in place) — `updateInstanceAssignee`/`updateInstanceStatus` are the shape to mirror for new `updateInstanceDueAt`/escalation queries | exact |
| `src/server/workflow/engine.ts` | service (orchestration) | request-response + event-driven | itself (`reassign()` lines 370-408, `startInstance()` lines 84-155, `decide()` lines 180-293) | exact |
| `src/server/workflow/escalation.ts` (NEW) | service | batch (cron sweep) | `server.ts`'s fleet-listing cron block (lines 26-54) for scheduling shape; `engine.ts`'s `reassign()` (370-408) for the transactional shape | role-match (synthesized from two analogs) |
| `src/server/workflow/notify.ts` (NEW) | utility (cross-process bridge) | event-driven / pub-sub | `src/lib/rate-limit.ts` (graceful-degradation-on-Redis-failure pattern, lines 60-110) | role-match |
| `server.ts` | config/bootstrap | event-driven (cron + socket init) | itself (existing fleet-listing cron block, lines 12-54) | exact |
| `src/server/socket.ts` | provider (socket server) | pub-sub | itself (`initSocketServer`/`emitEvent`, lines 39-71) | exact |
| `src/app/api/workflow/my-approvals/route.ts` | route (API) | request-response | itself + `src/app/api/workflow/admin/steps/[id]/route.ts` for zod/auth conventions | exact |
| `src/app/(dashboard)/my-approvals/_components/ApprovalQueueCard.tsx` | component | request-response (render) | itself (extend in place) | exact |
| `src/app/(dashboard)/my-approvals/page.tsx` | component (page/container) | request-response | itself (extend in place) | exact |
| `src/hooks/useSocketEvents.ts` | hook | event-driven (socket subscription) | itself (`detailing:added` handler, lines 113-131) | exact |
| `src/server/workflow/engine.test.ts` | test | unit (mocked transaction) | itself (existing harness, lines 1-128) | exact |

## Pattern Assignments

### `scripts/migrate-workflow-sla.ts` (migration, batch)

**Analog:** `scripts/migrate-detailing-reopen.ts` (existing file, verbatim template — 40 lines)

**Full pattern to copy** (lines 1-41 of the analog):
```typescript
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

const COLUMNS: Array<{ name: string; ddl: string }> = [
  { name: 'reopen_status', ddl: 'reopen_status NVARCHAR(20) NULL' },
  // ...
];

async function main() {
  const pool = await getPool();
  for (const col of COLUMNS) {
    const exists = await pool
      .request()
      .query(
        `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fc_detailing_jobs' AND COLUMN_NAME = '${col.name}'`,
      );
    if (exists.recordset.length === 0) {
      await pool.request().query(`ALTER TABLE fc_detailing_jobs ADD ${col.ddl}`);
      console.log(`✓ added fc_detailing_jobs.${col.name}`);
    } else {
      console.log(`• fc_detailing_jobs.${col.name} already exists — skip`);
    }
  }
  console.log('done.');
  process.exit(0);
}

main().catch((e) => {
  console.error('migration failed:', e);
  process.exit(1);
});
```

**Adaptation:** two tables this time (`fc_workflow_steps`, `fc_workflow_instances`), so parameterize `addColumns(table, columns)` by table name rather than hardcoding — see RESEARCH.md Pattern 1 for the exact two-table variant already spelled out (STEP_COLUMNS / INSTANCE_COLUMNS). Columns:
- `fc_workflow_steps.sla_minutes INT NULL`
- `fc_workflow_steps.escalate_to_ref NVARCHAR(100) NULL` (mirrors existing `assignee_ref NVARCHAR(100) NULL` column width exactly — see `repository.ts` `createStep`'s `.input('assigneeRef', sql.NVarChar(100), ...)`)
- `fc_workflow_instances.due_at DATETIME2 NULL`
- `fc_workflow_instances.escalated_at DATETIME2 NULL`

**No `escalate_to_type` column** per RESEARCH.md Pitfall 3 / Open Question 1 — PERSON-only for this phase, matching `reassign()`'s single-`toUserId` shape. If the paired-type design is later locked in discuss-phase, this migration and `types.ts`/`repository.ts` extensions below would need a second column.

---

### `src/server/workflow/types.ts` (model, transform)

**Analog:** itself — extend the existing interfaces in place (133 lines total, small enough to read wholesale, see full contents above).

**Exact edits, matching existing field-naming convention (camelCase TS ↔ snake_case DB, 1:1)**:
```typescript
// WorkflowStep gains (after assigneeRef, before onApproveStepKey — matches DDL order):
slaMinutes: number | null;
escalateToRef: string | null;

// WorkflowInstance gains (after assignedUserId, before initiatedBy or after completedAt):
dueAt: string | null;
escalatedAt: string | null;

// WorkflowActionType gains a new union member:
export type WorkflowActionType =
  | 'START'
  | 'APPROVE'
  | 'REJECT'
  | 'REASSIGN'
  | 'DELEGATE'
  | 'CANCEL'
  | 'ESCALATE';

// PendingItem gains:
dueAt: string | null;
```

**Pitfall 2 fix (bundle into this same edit):** `PendingItem.initiatorName` (types.ts line 124) is the real field. `ApprovalQueueCard.tsx`'s local `PendingItem` interface (lines 14-24) declares `initiatedByName`, `processKey`, `stepName` — none of which the API returns. Per RESEARCH.md, rename the component's interface to match the engine's real shape rather than the reverse (fewer external dependents). See the `ApprovalQueueCard.tsx` section below for the concrete diff.

---

### `src/server/workflow/repository.ts` (service, CRUD)

**Analog:** itself — extend `STEP_COLUMNS`/`INSTANCE_COLUMNS`, `mapStep`/`mapInstance`, and add new query functions mirroring `updateInstanceAssignee` (lines 503-513).

**Column-list extension pattern** (lines 125-133, exact string-literal-SQL-fragment convention):
```typescript
const STEP_COLUMNS = `
  id, process_id, step_key, name, sequence, step_type, requires_approval,
  assignee_type, assignee_ref, on_approve_step_key, on_reject_step_key,
  terminal_status, sla_minutes, escalate_to_ref, created_at, updated_at
`;
const INSTANCE_COLUMNS = `
  id, process_id, object_type, object_id, current_step_key, status,
  assigned_user_id, initiated_by, due_at, escalated_at, created_at, completed_at
`;
```

**Mapper extension** (mirrors `mapStep`/`mapInstance`, lines 50-82 — camelCase keys, `?? null` guards, `isoOrNull` for DATETIME2):
```typescript
function mapStep(row: any): WorkflowStep {
  return {
    // ...existing fields...
    slaMinutes: row.sla_minutes ?? null,
    escalateToRef: row.escalate_to_ref ?? null,
    // ...
  };
}
function mapInstance(row: any): WorkflowInstance {
  return {
    // ...existing fields...
    dueAt: isoOrNull(row.due_at),
    escalatedAt: isoOrNull(row.escalated_at),
  };
}
```

**New query pattern to add — mirrors `updateInstanceAssignee`** (existing file, lines 503-513, exact shape: optional `sql.Request` for tx participation, single-column `UPDATE ... WHERE id = @id`):
```typescript
export async function updateInstanceDueAt(
  id: number,
  dueAt: Date | null,
  request?: sql.Request,
): Promise<void> {
  const req = request ?? (await getPool()).request();
  await req
    .input('id', sql.Int, id)
    .input('dueAt', sql.DateTime2, dueAt)
    .query(`UPDATE fc_workflow_instances SET due_at = @dueAt, escalated_at = NULL WHERE id = @id`);
}
```

**Escalation-candidate query** — mirrors `listOpenInstances()`'s shape (lines 764-784, plain `pool.request().query(...)`, no transaction needed for the SELECT since each candidate is escalated in its own tx per RESEARCH.md Pattern 3):
```typescript
export async function listEscalationCandidates(): Promise<Array<{ id: number }>> {
  const pool = await getPool();
  const r = await pool.request().query(
    `SELECT id FROM fc_workflow_instances
     WHERE status = 'pending' AND due_at IS NOT NULL
       AND due_at < SYSDATETIME() AND escalated_at IS NULL`,
  );
  return r.recordset.map((row) => ({ id: row.id as number }));
}
```

**SYSDATETIME() convention (mandatory):** every existing timestamp write in this file uses SQL-side `SYSDATETIME()` (see `insertInstance` line 469, `insertAction` line 541, `createProcess` line 213) — never Node-side `new Date()`. The `due_at` computation must follow suit: `due_at = DATEADD(MINUTE, @slaMinutes, SYSDATETIME())`, computed inside the same UPDATE that sets `current_step_key` (see RESEARCH.md Pattern 2, and the `updateInstanceStep`/`updateInstanceStatus` pair at lines 474-501 for where to fold this in — likely requires widening `updateInstanceStep`'s signature to also accept `slaMinutes: number | null` so both are set atomically).

---

### `src/server/workflow/engine.ts` (service, request-response + event-driven)

**Analog:** itself — `reassign()` (lines 370-408) is the transactional shape to copy verbatim for the escalation-per-instance transaction; `startInstance()` (84-155) and `decide()` (180-293) are the two call sites that need `due_at` computation added.

**Transactional shape to copy for escalation** (existing `reassign()`, lines 370-408 — exact structure: pre-check outside tx, open tx, `updateInstanceAssignee` + `insertAction` inside tx, commit, re-read after):
```typescript
export async function reassign(
  input: ReassignInput,
): Promise<ApiResponse<WorkflowInstance>> {
  try {
    const instance = await repo.getInstanceById(input.instanceId);
    if (!instance) return fail('Workflow instance not found');
    if (instance.status !== 'pending') {
      return { success: false, error: `This item is already ${instance.status}` };
    }
    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await repo.updateInstanceAssignee(input.instanceId, input.toUserId, new sql.Request(tx));
      await repo.insertAction(
        {
          instanceId: input.instanceId,
          fromStepKey: instance.currentStepKey,
          toStepKey: instance.currentStepKey,
          action: 'REASSIGN',
          actorUserId: input.actorUserId,
          comment: input.comment ?? null,
        },
        new sql.Request(tx),
      );
      await tx.commit();
    } catch (error) {
      await tx.rollback().catch(() => {});
      throw error;
    }
    const updated = await repo.getInstanceById(input.instanceId);
    return ok(updated as WorkflowInstance);
  } catch (error) {
    console.error('reassign failed:', error);
    return fail('Failed to reassign item');
  }
}
```
**Escalation adaptation:** same shape, but `action: 'ESCALATE'`, `toUserId` resolved from `step.escalateToRef` (PERSON-only per Pitfall 3), `actorUserId` = the seeded system-user id (Pitfall 4 — do not relax the `NOT NULL` column), and an added `repo.updateInstanceEscalatedAt` (or fold into `updateInstanceAssignee`) to set `escalated_at = SYSDATETIME()` so the sweep's `WHERE escalated_at IS NULL` guard prevents re-escalation (Anti-Pattern 3 in RESEARCH.md).

**`due_at` insertion points:**
- `startInstance()` — inside the tx, right after `repo.insertInstance(...)` (line 104-114): the `insertInstance` call itself should set `due_at` from `start.slaMinutes` (requires widening `NewInstance`/`insertInstance` to accept `slaMinutes`, computed via `DATEADD` in the INSERT's VALUES clause, matching the SYSDATETIME() convention of the surrounding INSERT).
- `decide()` non-terminal branch, line 239 (`repo.updateInstanceStep(instance.id, nextStep!.stepKey, stReq)`): this call needs the `slaMinutes` of `nextStep` threaded through so the DUE_AT recompute (RESEARCH.md Pattern 2's `UPDATE ... SET current_step_key = ..., due_at = CASE WHEN ...`) happens in the same statement, not a second round-trip.

**Notify call sites (after `tx.commit()`, never inside the tx — matches "notification is never fired for a change that didn't commit" from RESEARCH.md):**
- `startInstance()`: after line 137's `await tx.commit();`, before `return ok(instance);` — call `notifyWorkflow('workflow:pending', {...})`.
- `reassign()`: after line 396's `await tx.commit();` — call `notifyWorkflow('workflow:reassigned', {...})`.
- New escalation function (in `escalation.ts`, calling into `engine.ts` or replicating the shape): after each per-instance commit.

**Error-handling convention (apply to every new function):** outer `try { ... } catch (error) { console.error('<verb> failed:', error); return fail('Failed to <verb> item'); }` — exactly the shape of every existing engine function (`startInstance`, `decide`, `cancel`, `reassign`, `setDelegate`). Inner tx `try/catch` always does `await tx.rollback().catch(() => {}); throw error;` so the rollback itself never throws past the outer catch.

---

### `src/server/workflow/escalation.ts` (NEW — service, batch/event-driven)

**Analog:** synthesized from `server.ts`'s fleet-listing cron block (lines 12-54) for the calling convention, and `engine.ts`'s `reassign()` (370-408) for the per-instance transactional shape (see engine.ts section above — reuse, don't reinvent).

**Exported function shape** (per RESEARCH.md Pattern 3, verbatim):
```typescript
export async function runEscalationSweep(): Promise<{ escalated: number; errors: string[] }> {
  const candidates = await repo.listEscalationCandidates();
  let escalated = 0;
  const errors: string[] = [];
  for (const { id } of candidates) {
    try {
      await escalateOne(id); // one transaction per instance, mirrors reassign()
      escalated += 1;
    } catch (e) {
      errors.push(`instance ${id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { escalated, errors };
}
```
**Critical invariant (Anti-Pattern 3):** the `WHERE ... AND escalated_at IS NULL` guard in `listEscalationCandidates()` (repository.ts section above) is what prevents every 5-minute tick from re-escalating an already-escalated instance — do not drop it, and make sure `escalateOne` sets `escalated_at` before/in the same tx as the `ESCALATE` action insert.

---

### `src/server/workflow/notify.ts` (NEW — utility, event-driven/pub-sub)

**Analog:** `src/lib/rate-limit.ts` (existing file, 202 lines) — specifically the graceful-degradation-on-Redis-unavailability shape (lines 60-110).

**Pattern to copy (structure, not literal Redis command usage):**
```typescript
// src/lib/rate-limit.ts lines 60-94 — module-scoped singleton client, lazy init,
// retryStrategy that gives up after N attempts and marks unavailable, error
// listener required so ioredis doesn't throw on unhandled 'error' events.
function getRedis(): Redis | null {
  if (redisUnavailable) return null;
  if (redisClient) return redisClient;
  try {
    const url = process.env.REDIS_URL || 'redis://localhost:6379';
    redisClient = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: false,
      retryStrategy: (times: number) => {
        if (times > MAX_REDIS_CONNECT_RETRIES) { markRedisUnavailable(); return null; }
        return Math.min(times * 200, 2000);
      },
    });
    redisClient.on('error', (err: Error) => { warnThrottled(`...: ${err.message}`); });
    redisClient.on('end', () => { markRedisUnavailable(); });
    return redisClient;
  } catch (err) {
    warnThrottled(`...: ${err}`);
    markRedisUnavailable();
    return null;
  }
}
```
**Throttled-logging convention (lines 50-58) — copy verbatim, this is a hard requirement per rate-limit.ts's own comment about blocking stdout:**
```typescript
let lastWarnAt = 0;
function warnThrottled(message: string): void {
  const now = Date.now();
  if (now - lastWarnAt < 60_000) return;
  lastWarnAt = now;
  console.warn(message);
}
```
**Environment variable:** `process.env.REDIS_URL || 'redis://localhost:6379'` — identical default and env-var name already used by `rate-limit.ts` and already wired in `docker-compose.yml` (`REDIS_URL=redis://redis:6379` inside the app container, service name `redis`, image `redis:7-alpine`). Reuse this exact variable — do not introduce a second Redis env var.

**Notify function itself (RESEARCH.md Pattern 4, verbatim):**
```typescript
import { Redis } from 'ioredis';
import { Emitter } from '@socket.io/redis-emitter';

export function notifyWorkflow(channel: string, payload: unknown): void {
  const e = getEmitter();
  if (!e) return; // degrade silently — the 30s poll remains the fallback
  e.emit(channel, payload);
}
```
**Contrast with `src/server/events.ts` (existing file, 40 lines) — do NOT extend this file for workflow events.** Its `pushX()` helpers call `emitEvent()` in `src/server/socket.ts`, which reads a module-scoped `io` that is `null` outside `server.ts`'s process (RESEARCH.md Pitfall 1 — HIGH-confidence finding). `notify.ts` is a parallel, independent mechanism, not an extension of `events.ts`.

---

### `server.ts` (config/bootstrap, event-driven)

**Analog:** itself — the existing fleet-listing cron block (lines 12-54) is the exact template for the new `WORKFLOW_ESCALATION_CRON` job, and the `initSocketServer()` call site (line 9) is where `createAdapter(pubClient, subClient)` wiring goes.

**Cron registration pattern to copy (env-var-driven schedule + off-switch + validate + try/catch-and-log, lines 17-54):**
```typescript
const fleetCron = (process.env.FLEET_LISTING_CRON ?? '0 2 * * *').trim();
if (fleetCron.toLowerCase() === 'off' || fleetCron === '') {
  console.log('[server] Fleet Listing cron disabled (FLEET_LISTING_CRON=off)');
} else if (!cron.validate(fleetCron)) {
  console.warn(`[server] FLEET_LISTING_CRON value "${fleetCron}" is not a valid cron expression — fleet sync disabled`);
} else {
  cron.schedule(fleetCron, async () => {
    const t0 = Date.now();
    console.log('[fleet-cron] tick — checking Maximo for fleet changes…');
    try {
      const res = await runFleetListingImport({ force: false });
      // ... success logging ...
    } catch (e) {
      console.error('[fleet-cron] uncaught failure:', e);
    }
  }, { timezone: process.env.FLEET_LISTING_CRON_TZ ?? 'Asia/Singapore' });
  console.log(`[server] Fleet Listing cron scheduled: "${fleetCron}" (...)`);
}
```
**Adaptation:** `WORKFLOW_ESCALATION_CRON` (RESEARCH.md suggests 5-minute default, e.g. `'*/5 * * * *'`), same `off`-disable + `cron.validate` + try/catch-and-log convention, calling `runEscalationSweep()` from `escalation.ts` instead of `runFleetListingImport`.

**Redis adapter wiring** — modifies `initSocketServer()` in `src/server/socket.ts` (not `server.ts` directly), per the official-docs pattern already captured in RESEARCH.md ("ioredis + redis-adapter setup for `server.ts`" code block) — see the `socket.ts` section below.

---

### `src/server/socket.ts` (provider, pub-sub)

**Analog:** itself — `initSocketServer()` (lines 39-64) and `emitEvent()` (lines 66-71).

**Current shape (existing file, verbatim):**
```typescript
let io: SocketServer | null = null;

export function initSocketServer(): SocketServer {
  if (io) return io;
  const port = parseInt(process.env.SOCKET_PORT || '3002');
  const server = http.createServer();
  io = new SocketServer(server, { cors: { origin: configuredOrigins(), credentials: true } });
  io.on('connection', (socket) => { /* connect/disconnect logging only, no auth */ });
  server.listen(port, () => { console.log(`[socket] Socket.io server running on port ${port}`); });
  return io;
}

export function emitEvent(channel: string, data: unknown): void {
  if (io) io.emit(channel, data);
}
```
**Required change per RESEARCH.md:** add `createAdapter(pubClient, subClient)` to the `new SocketServer(server, {...})` options so this one real `io` instance also receives broadcasts published via `notify.ts`'s `Emitter` from the Next.js process:
```typescript
import { Redis } from 'ioredis';
import { createAdapter } from '@socket.io/redis-adapter';

const pubClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
const subClient = pubClient.duplicate();
io = new SocketServer(server, {
  adapter: createAdapter(pubClient, subClient),
  cors: { origin: configuredOrigins(), credentials: true },
});
```
**No auth/room changes** — RESEARCH.md's "Alternatives Considered" explicitly rejects per-user rooms for this phase (the `io.on('connection')` handshake has zero identity today; adding room-join is a bigger lift than scope allows). Continue the existing broadcast-to-all + client-side/server-side filtering model (`listPendingForUser`'s `canActOnInstance` check remains the real security boundary).

---

### `src/app/api/workflow/my-approvals/route.ts` (route, request-response)

**Analog:** itself (existing file, 24 lines, minimal change) + `src/app/api/workflow/admin/steps/[id]/route.ts` for the broader auth/zod conventions used elsewhere in this route family (not needed here since this route takes no body, but useful for consistency reference).

**Current shape (existing file, verbatim) — only the `listPendingForUser` call's return shape changes (via `PendingItem` gaining `dueAt` in types.ts), no route-level code change needed beyond the type flowing through:**
```typescript
export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    const data = await listPendingForUser(user.userId, rolesOf(user));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('Failed to list pending approvals:', error);
    return NextResponse.json({ success: false, error: 'Failed to list pending approvals' }, { status: 500 });
  }
}
```
No new auth/zod pattern needed — this route has no request body and already returns the engine's `PendingItem[]` verbatim; the `dueAt` field flows through automatically once `types.ts` and `listPendingForUser` (engine.ts, lines 474-486) are extended to include it.

---

### `src/app/(dashboard)/my-approvals/_components/ApprovalQueueCard.tsx` (component, request-response render)

**Analog:** itself — extend in place (293 lines, already read in full above).

**Pitfall 2 fix — the local `PendingItem` interface (lines 14-24) must be corrected to match the real API shape** (`src/server/workflow/types.ts`'s `PendingItem`, not an independently-invented shape):
```typescript
// WRONG (current, lines 14-24 — fields that don't exist on the real API response):
export interface PendingItem {
  instanceId: string;
  processKey: string;        // ← does not exist on the API response
  objectType: string;
  objectId: string;
  currentStepKey: string;
  stepName: string;           // ← does not exist on the API response
  initiatedBy: number | string;
  initiatedByName: string | null;  // ← real field is `initiatorName`
  createdAt: string;
}

// CORRECT (mirrors src/server/workflow/types.ts's PendingItem, plus new dueAt):
export interface PendingItem {
  instanceId: number;
  processId: number;
  objectType: string;
  objectId: string;
  currentStepKey: string | null;
  status: string;
  assignedUserId: number | null;
  initiatedBy: number;
  initiatorName: string | null;
  createdAt: string | null;
  dueAt: string | null; // NEW — SLA-03
}
```
**Downstream fixes required in the same file:**
- Line 150: `<StatusBadge status={item.stepName} size="sm" />` → `item.stepName` doesn't exist; either derive a display label from `item.currentStepKey` or drop this badge use in favor of the new overdue/due-soon badge (see below). `StatusBadge`'s `status` prop expects a string like `"PENDING"`/`"APPROVED"` for tone inference (see `src/components/ui/StatusBadge.tsx` `TONE_KEYWORDS`, lines 73-139) — `item.currentStepKey` (e.g. `"APPROVAL"`) is a reasonable stand-in, or use `item.status` (`'pending'`) which already resolves to the `warning` tone via the `PENDING` keyword match.
- Lines 161, 270: `item.initiatedByName` → `item.initiatorName`.

**New overdue/due-soon indicator (SLA-03) — copy `StatusBadge`'s explicit-`tone` override usage** (existing file usage at line 150 shows the `status`-driven form; the indicator instead needs the **explicit `tone` prop** form, since "overdue"/"due soon" aren't in `TONE_KEYWORDS`):
```typescript
// StatusBadge accepts an explicit tone override (src/components/ui/StatusBadge.tsx,
// StatusBadgeProps.tone: StatusTone) — bypasses keyword inference entirely:
<StatusBadge tone="danger" size="sm">Overdue</StatusBadge>
<StatusBadge tone="warning" size="sm">Due soon</StatusBadge>
```
Compute `isOverdue`/`isDueSoon` at render time from `item.dueAt` (never persist a boolean — Anti-Pattern in RESEARCH.md, matches the existing `resolveVehicleStatus()`-style derived-not-stored convention elsewhere in the codebase). RESEARCH.md Open Question 3 leaves the exact due-soon threshold unlocked (recommend last-20%-of-`sla_minutes`-window, pending discuss-phase confirmation) — planner should treat the threshold constant as a `TODO`/config value, not hardcode a guess without flagging it.

---

### `src/app/(dashboard)/my-approvals/page.tsx` (component, request-response)

**Analog:** itself — the `PendingItem` type import (line 9-11) and the 30s poll (`refetchInterval: 30_000`, line 91) are the two touch points.

**No structural change needed** beyond the `PendingItem` type correction flowing through from `ApprovalQueueCard.tsx`'s exported interface (this file imports the type, doesn't redeclare it — line 9-11: `import ApprovalQueueCard, { type PendingItem } from './_components/ApprovalQueueCard';`). NOTIF-03 additionally wires a socket-driven `queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY })` call (see `useSocketEvents.ts` section below) so the 30s `refetchInterval` becomes a fallback rather than the sole update mechanism — RESEARCH.md is explicit that the poll should remain functional as a fallback, not be removed.

---

### `src/hooks/useSocketEvents.ts` (hook, event-driven)

**Analog:** itself — the `detailing:added` handler (lines 113-131) is the exact "skip echo for the actor who triggered it" pattern to copy for the new workflow events.

**Pattern to copy verbatim (structure), adapted to workflow events:**
```typescript
// Existing pattern (lines 113-131) — invalidate first (always correct for every
// connected client), then conditionally toast/notify skipping the actor's own action:
s.on('detailing:added', (payload: DetailingAddedPayload) => {
  if (payload?.id) {
    const tone = payload.effectiveSlot === 'WAITLIST' ? 'waitlist' : 'slot';
    markFresh('detailing', payload.id, tone);
  }
  queryClient.invalidateQueries({ queryKey: ['detailing'] });
  queryClient.invalidateQueries({ queryKey: ['detailing-waitlist'] });
  queryClient.invalidateQueries({ queryKey: ['command-center'] });

  // Skip echo for the user who triggered it
  if (selfId && payload.addedById === selfId) return;

  const vehicle = payload.vehicleNumber || 'New job';
  toast.info(`${payload.addedBy} added ${vehicle} → ${slotLabel}`, 4000);
});
```
**New handlers to add (`workflow:pending`, `workflow:reassigned`, and whatever escalation emits), following the exact same shape:**
```typescript
s.on('workflow:pending', (payload: { assignedUserId?: number }) => {
  queryClient.invalidateQueries({ queryKey: MY_APPROVALS_KEY }); // import from my-approvals/_lib/query-keys
  // No toast needed here per NOTIF-03's scope (indicator-level, not toast-level,
  // unless the discuss-phase wants a toast — the detailing:added toast is precedent
  // if one is wanted).
});
```
**Cleanup registration convention (lines 140-151) — every `s.on(...)` in the `useEffect` MUST have a matching `s.off(...)` in the cleanup return; the existing file's own list (9 entries) shows the exact 1:1 pairing discipline expected — extend it, don't leave new handlers unregistered on unmount.**

**`selfId` resolution (lines 58-67)** — already fetches `/api/auth/me` and extracts `.data?.id ?? .user?.id`; reuse this `selfId` for skip-echo semantics on `workflow:reassigned` (skip toast if the actor reassigning is the current user) exactly like `detailing:added` does for `addedById`.

---

### `src/server/workflow/engine.test.ts` (test, unit)

**Analog:** itself — the entire transactional-mock harness (lines 1-128) is mandatory boilerplate for any new test involving `startInstance`/`decide`/a new `escalateOne`-style function.

**Non-negotiable convention (RESEARCH.md Code Examples, HIGH confidence — verified against installed vitest 4.1.8/tinyspy):**
```typescript
// sql.Transaction/sql.Request MUST be mocked with named function expressions,
// not arrow functions:
Transaction: vi.fn().mockImplementation(function TransactionImpl() {
  return makeTx();
}),
Request: vi.fn().mockImplementation(function RequestImpl() {
  return makeChain();
}),
// NOT: Transaction: vi.fn().mockImplementation(() => makeTx())  — throws
// "is not a constructor" because arrow functions have no [[Construct]] trap.
```
**Extend, don't replace, the existing mock scaffolding** (lines 9-66: `m`/`repo`/`assignmentMock`/`projectionsMock` hoisted mocks, `vi.mock('@/lib/db', ...)`, `vi.mock('./repository', ...)`) — add new `repo.*` mock functions (`updateInstanceDueAt`, `listEscalationCandidates`, etc.) to the existing `repo` object at lines 47-59 rather than creating a parallel mock module. New test suites for `due_at` computation or the escalation sweep should follow the existing `describe('...') { it('...', async () => { ... }) }` structure (see `describe('decide (approve/reject)', ...)`, lines 130-220, and `describe('atomicity (INTEG-05)', ...)`, lines 349-387, as the closest structural analogs for "assert specific repo calls + commit/rollback counts").

---

## Shared Patterns

### Transactional mutation shape (applies to `engine.ts`'s `startInstance`/`decide`/`reassign`/new escalation function)
**Source:** `src/server/workflow/engine.ts`, `reassign()` lines 370-408 (canonical, smallest example).
```typescript
const pool = await getPool();
const tx = new sql.Transaction(pool);
await tx.begin();
try {
  await repo.someUpdate(id, value, new sql.Request(tx));
  await repo.insertAction({ /* ... */ }, new sql.Request(tx));
  await tx.commit();
} catch (error) {
  await tx.rollback().catch(() => {});
  throw error;
}
```
**Apply to:** `escalation.ts`'s per-instance escalate function, and the widened `startInstance`/`decide` due_at-setting calls.

### Outer error-handling envelope (applies to every exported `engine.ts` function)
**Source:** every function in `engine.ts` (e.g. `reassign`, lines 370-408; `cancel`, lines 304-357).
```typescript
export async function fn(input: Input): Promise<ApiResponse<T>> {
  try {
    // ... transactional work, may throw ...
    return ok(result);
  } catch (error) {
    console.error('<verb> failed:', error);
    return fail('Failed to <verb> item');
  }
}
```
**Apply to:** any new engine-level function (escalation trigger, if exposed from `engine.ts` rather than only `escalation.ts`).

### Redis graceful-degradation (applies to `notify.ts`)
**Source:** `src/lib/rate-limit.ts`, lines 44-110 (module-scoped singleton, retry-then-give-up, throttled warn, never throw to caller).
**Apply to:** `notify.ts`'s `getEmitter()` — same `REDIS_URL` env var, same "never fail the caller's request, degrade to no-op" contract.

### Idempotent migration column-guard (applies to `scripts/migrate-workflow-sla.ts`)
**Source:** `scripts/migrate-detailing-reopen.ts`, full file (40 lines).
**Apply to:** the new migration script, parameterized over two tables instead of one (see RESEARCH.md Pattern 1 for the exact two-table `addColumns(table, columns)` variant).

### Zod-validated admin PATCH route (applies if SLA-01's `sla_minutes`/`escalate_to_ref` need an admin-editable route — not explicitly listed above but implied by "Settings UI form" in RESEARCH.md's Architectural Responsibility Map)
**Source:** `src/app/api/workflow/admin/steps/[id]/route.ts`, lines 14-30 (schema) and 32-75 (handler: `requireRole` → parse `id` → `safeParse` body → call repo → map to `ApiResponse<T>`).
**Apply to:** extending the existing `patchSchema` in that same file with `slaMinutes: z.number().int().positive().nullable().optional()` and `escalateToRef: z.string().trim().max(100).nullable().optional()` — this file is not in the phase's explicit file list but is the natural admin-CRUD touch point per RESEARCH.md's responsibility map; flag to planner as a likely-needed additional file.

### Socket event subscribe/cleanup pairing (applies to `useSocketEvents.ts`)
**Source:** existing file, lines 69-151 — every `s.on(...)` registered in the effect body has a matching `s.off(...)` in the returned cleanup function.
**Apply to:** any new `workflow:*` event handlers added for NOTIF-03.

## No Analog Found

None — every file in this phase's scope has at least a role-match analog in the existing codebase; the two genuinely new pieces (`notify.ts`, `escalation.ts`) are synthesized from combinations of two strong existing analogs each (see their sections above), not built from scratch with no precedent.

## Conventions

Derived via `gsd-tools.cjs verify conventions --derive --scope src/server/workflow` (the workflow module itself, since that's where this phase's new/modified files concentrate):

| Axis | Dominant | Share | Entropy | Status |
|------|----------|-------|---------|--------|
| File-name casing | camel | 76.9% | 0.779 | named contract |
| Identifier casing | camel | 94.7% | 0.300 | named contract |
| Export style | esm (7/7 samples) | — | — | insufficient-data |
| Import style | esm | 100% | 0.000 | named contract |

**Contested hotspots (author's choice):** none within `src/server/workflow` itself (all axes clear a 70%+ dominant share, or lack enough samples to call contested). The repo's one documented, intentional contested split is the **CJS<->SDK dual resolver**: `bin/lib/**` is CJS (`module.exports`/`require`), while `sdk/src/**` is ESM (`export`/`import`). Each half is internally consistent per-directory — contested only when compared repo-wide. New files in this phase (`src/server/workflow/**`, `server.ts`, `src/hooks/**`) all live on the ESM side of that split (matches the 100% `import-style: esm` finding above) and should stay ESM; do not introduce `require()`/`module.exports` into any file touched by this phase. `scripts/migrate-workflow-sla.ts` also follows the existing `scripts/*.ts` convention of ESM `import` + `tsx` execution (see `migrate-detailing-reopen.ts`'s `import dotenv from 'dotenv'` at line 8), not CJS.

## Metadata

**Analog search scope:** `src/server/workflow/**`, `server.ts`, `src/server/socket.ts`, `src/server/events.ts`, `src/hooks/useSocketEvents.ts`, `scripts/migrate-*.ts`, `src/lib/rate-limit.ts`, `src/app/api/workflow/**`, `src/app/(dashboard)/my-approvals/**`, `src/components/ui/StatusBadge.tsx`.
**Files scanned:** 15 (all read in full; none exceeded 2,000 lines, so no targeted-offset reads were needed).
**Pattern extraction date:** 2026-07-12
