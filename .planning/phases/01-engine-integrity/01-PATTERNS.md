# Phase 1: Engine Integrity - Pattern Map

**Mapped:** 2026-07-12
**Files analyzed:** 5 (2 modified, 3 new test files)
**Analogs found:** 5 / 5

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|--------------------|------|-----------|-----------------|----------------|
| `src/server/customerBills.ts` (`onBillApproved`/`onBillRejected`, lines 588-632) | service (domain mutation function) | CRUD (transactional UPDATE, request-scoped) | `src/server/workflow/repository.ts` (`updateInstanceStep`/`updateInstanceStatus`, lines 474-499) | exact — same "accept `request: sql.Request` as last param, `.input().query()` on it" shape |
| `src/server/workflow/projections/customerBill.ts` | service (projector) | event-driven (workflow transition hook) | `src/server/workflow/projections/quotation.ts` | exact — same `Projector` interface, same `ctx.request`-sharing contract, same log-then-rethrow shape already present in `customerBill.ts` itself |
| `src/server/workflow/engine.test.ts` (NEW) | test | request-response / transactional (mocked) | `src/server/fieldPermissions.test.ts` (service-layer, non-route) + Pattern 1/2 mock shape from RESEARCH.md | role-match — closest non-route service test; must extend its `getReadPool`-only mock into a `sql.Transaction`/`sql.Request` constructor mock (see Pitfall 1) |
| `src/server/workflow/assignment.test.ts` (NEW) | test | request-response (pure function, no transaction) | `src/server/fieldPermissions.test.ts` | role-match — same "mock `@/lib/db` or a repo module, `vi.hoisted()`, `beforeEach(vi.clearAllMocks)`" convention; `assignment.ts` mocks `./repository` instead of `@/lib/db` directly |
| `src/server/workflow/projections/customerBill.test.ts` (NEW) | test | event-driven (mocked transaction) | `src/app/api/breakdowns/[id]/route.test.ts` (mocks `@/server/db`/`changeVehicleStatus` as an injected dependency) | role-match — same "mock the imported domain function, assert it's called with the right args and that a throw propagates" shape, adapted to a `ctx.request` fake instead of a route handler |

## Pattern Assignments

### `src/server/customerBills.ts` — `onBillApproved`/`onBillRejected` (service, CRUD)

**Analog:** `src/server/workflow/repository.ts` lines 474-499 (target signature shape) + the function's own current body (logic to preserve)

**Current signature (lines 588-605) — to be changed:**
```typescript
export async function onBillApproved(billId: number, approverUserId: number): Promise<void> {
  const pool = await getPool();
  const result = await pool
    .request()
    .input('id', sql.Int, billId)
    .input('approver', sql.Int, approverUserId)
    .query(`
      UPDATE fc_customer_bills
      SET status = 'APPROVED', approved_by_user_id = @approver,
          approved_at = SYSDATETIME(), rejection_reason = NULL,
          updated_at = SYSDATETIME()
      WHERE id = @id AND status = 'SUBMITTED'
    `);

  if (result.rowsAffected[0] === 0) {
    throw new Error('Bill cannot be approved (not found or not in SUBMITTED state)');
  }
}
```

**Target shape to copy (`repository.ts` lines 474-483 — how an existing function in this codebase accepts `request: sql.Request` as a parameter and runs `.input().query()` directly on it, no `getPool()`):**
```typescript
export async function updateInstanceStep(
  id: number,
  currentStepKey: string | null,
  request: sql.Request,
): Promise<void> {
  await request
    .input('id', sql.Int, id)
    .input('currentStepKey', sql.VarChar(40), currentStepKey)
    .query(`UPDATE fc_workflow_instances SET current_step_key = @currentStepKey WHERE id = @id`);
}
```

**Fix pattern — apply this shape to `onBillApproved`/`onBillRejected`:** add a third parameter
`request: sql.Request`, delete the `const pool = await getPool(); pool.request()` lines, and call
`.input(...).query(...)` directly on the injected `request`. Keep the exact `WHERE id = @id AND
status = 'SUBMITTED'` guard and the `rowsAffected[0] === 0 → throw` contract unchanged — only the
request's origin moves. `getPool`/`sql` import line (line 23) stays (still needed elsewhere in the
file; only drop the two in-function `getPool()` calls, not the import).

**Error handling pattern (unchanged, preserve exactly):** `if (result.rowsAffected[0] === 0) { throw
new Error(...) }` — this is what lets `customerBill.ts`'s projector's rethrow reach the engine's
`catch` block and trigger `tx.rollback()`.

---

### `src/server/workflow/projections/customerBill.ts` (service/projector, event-driven)

**Analog:** `src/server/workflow/projections/quotation.ts` (correct `ctx.request`-sharing pattern)

**Imports pattern to copy (`quotation.ts` lines 16-18):**
```typescript
import { sql } from '@/lib/db';
import type { ProjectionContext, Projector } from './index';
import type { WorkflowStatus } from '../types';
```
`customerBill.ts` currently imports the domain functions directly (`import { onBillApproved,
onBillRejected } from '@/server/customerBills';` — line 18) — that import stays, but `sql` must be
added if `customerBill.ts` needs to construct anything, though in this fix `ctx.request` is simply
forwarded, so no new `sql` import is actually required at the projector level — only at the
`customerBills.ts` level where `.input(sql.Int, ...)` is called.

**Core pattern — target shape (mirrors `quotation.ts`'s `ctx.request` forwarding, lines 25-27):**
```typescript
await ctx.request
  .input('qid', sql.Int, quotationId)
  .input('approvedBy', sql.Int, ctx.actorUserId)
  .query(`...`);
```
Applied to `customerBill.ts`, `onApprove`/`onReject` change from:
```typescript
await onBillApproved(billId, ctx.actorUserId ?? 0);
```
to:
```typescript
await onBillApproved(billId, ctx.actorUserId ?? 0, ctx.request);
```
(and the equivalent for `onBillRejected(billId, ctx.actorUserId ?? 0, ctx.reason ?? 'Rejected',
ctx.request)`). The `ProjectionContext` type (`projections/index.ts` lines 22-31) already exposes
`request: sql.Request` — no type change needed there.

**Error handling pattern (already correct in `customerBill.ts`, preserve verbatim — lines 27-32, 40-45):**
```typescript
try {
  await onBillApproved(billId, ctx.actorUserId ?? 0, ctx.request);
} catch (error) {
  console.error('CUSTOMER_BILL projector onApprove failed', billId, error);
  throw error;
}
```
This log-then-rethrow contract (Pitfall 4 in RESEARCH.md) must not change — only the third argument
passed to `onBillApproved`/`onBillRejected` changes.

---

### `src/server/workflow/engine.test.ts` (NEW — test, transactional/mocked)

**Analog:** `src/server/fieldPermissions.test.ts` (closest existing non-route service test) extended
per RESEARCH.md Pattern 1/2 (the repo has no existing test that mocks `sql.Transaction`/`sql.Request`
as constructors — this is genuinely new ground, so the analog supplies the *harness conventions*
(`vi.hoisted`, `beforeEach(vi.clearAllMocks)`, mock-module-boundary-not-internals), while RESEARCH.md
supplies the *transaction-specific* mock shape).

**Imports/mock-hoisting pattern to copy (`fieldPermissions.test.ts` lines 1-12):**
```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { queryMock, getReadPoolMock } = vi.hoisted(() => {
  const queryMock = vi.fn();
  const requestMock = vi.fn(() => ({ query: queryMock }));
  const getReadPoolMock = vi.fn(async () => ({ request: requestMock }));
  return { queryMock, getReadPoolMock };
});

vi.mock('@/lib/db', () => ({
  getReadPool: getReadPoolMock,
}));
```

**Extend to the transaction shape (from RESEARCH.md Pattern 1 — this repo's first transactional test, required because `engine.ts` calls `new sql.Transaction(pool)` / `new sql.Request(tx)` directly, not `pool.request()`):**
```typescript
const m = vi.hoisted(() => ({ getPool: vi.fn() }));

function makeChain(recordset: unknown[] = []) {
  const chain = {
    input: vi.fn(() => chain),
    query: vi.fn(async () => ({ recordset, rowsAffected: [recordset.length] })),
  };
  return chain;
}
function makeTx() {
  return { begin: vi.fn(async () => {}), commit: vi.fn(async () => {}), rollback: vi.fn(async () => {}) };
}

vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: {
    Int: 'Int', VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', Bit: 'Bit',
    Transaction: vi.fn().mockImplementation(() => makeTx()),
    Request: vi.fn().mockImplementation(() => makeChain()),
  },
}));

vi.mock('./repository', () => repo); // see Pattern 2 below
vi.mock('./assignment', () => ({ canActOnInstance: vi.fn() }));
vi.mock('./projections', () => ({ getProjection: vi.fn() }));
```

**Core pattern — repository-level mocking for `decide()` control flow (from RESEARCH.md Pattern 2):**
```typescript
const repo = vi.hoisted(() => ({
  getInstanceById: vi.fn(),
  getStep: vi.fn(),
  updateInstanceStatus: vi.fn(),
  updateInstanceStep: vi.fn(),
  updateInstanceAssignee: vi.fn(),
  insertAction: vi.fn(),
}));
vi.mock('./repository', () => repo);
```

**Setup pattern to copy from `fieldPermissions.test.ts` (lines 16-19):**
```typescript
beforeEach(() => {
  vi.clearAllMocks();
  // then re-seed default resolved values per RESEARCH.md's beforeEach in the
  // assignment.test.ts code example (repo.getActiveDelegateUserId.mockResolvedValue(null), etc.)
});
```

**INTEG-05 atomicity test — copy verbatim from RESEARCH.md's Code Examples section
("Testing `decide()` rollback on projector throw"):**
```typescript
it('rolls back both workflow instance state and domain mutation when the projector throws', async () => {
  const fakeTx = { begin: vi.fn(), commit: vi.fn(), rollback: vi.fn() };
  sqlMock.Transaction.mockImplementation(() => fakeTx);
  repo.getInstanceById.mockResolvedValue({ id: 1, status: 'pending', currentStepKey: 'APPROVAL', objectType: 'CUSTOMER_BILL', objectId: '5', processId: 1, assignedUserId: null, initiatedBy: 1 });
  repo.getStep.mockResolvedValue({ stepType: 'TERMINAL', terminalStatus: 'approved', onApproveStepKey: 'APPROVED' });
  vi.mocked(canActOnInstance).mockResolvedValue(true);
  projector.onApprove.mockRejectedValueOnce(new Error('bill not in SUBMITTED state'));

  const result = await approve({ instanceId: 1, userId: 1, roles: ['finance'] });

  expect(result.success).toBe(false);
  expect(fakeTx.rollback).toHaveBeenCalledTimes(1);
  expect(fakeTx.commit).not.toHaveBeenCalled();
});
```

**INTEG-04 race-recovery test — copy verbatim from RESEARCH.md's Code Examples section
("Testing `startInstance` race recovery"):**
```typescript
it('recovers from a concurrent unique-violation race by re-reading the winning instance', async () => {
  repo.getOpenInstanceForObject
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ id: 2, status: 'pending' });
  repo.insertInstance.mockRejectedValueOnce(Object.assign(new Error('dup'), { number: 2627 }));

  const result = await startInstance({ objectType: 'CUSTOMER_BILL', objectId: '9', initiatedBy: 1 });

  expect(result.success).toBe(true);
  expect(result.data?.id).toBe(2);
});
```

---

### `src/server/workflow/assignment.test.ts` (NEW — test, request-response/pure)

**Analog:** `src/server/fieldPermissions.test.ts` (same `vi.hoisted` + module-mock + `beforeEach` shape;
`assignment.ts` has no transaction/pool involvement, so this is a simpler mock than `engine.test.ts`).

**Full pattern — copy verbatim from RESEARCH.md's Code Examples section
("Testing `canActOnInstance`'s 5-rule precedence"):**
```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';

const repo = vi.hoisted(() => ({
  getActiveDelegateUserId: vi.fn(),
  getPrincipalsForDelegate: vi.fn(),
  listGroupMemberIds: vi.fn(),
}));
vi.mock('./repository', () => repo);

import { canActOnInstance } from './assignment';
import type { WorkflowInstance, WorkflowStep } from './types';

function makeInstance(overrides: Partial<WorkflowInstance> = {}): WorkflowInstance {
  return {
    id: 1, processId: 1, objectType: 'CUSTOMER_BILL', objectId: '1',
    currentStepKey: 'APPROVAL', status: 'pending', assignedUserId: null,
    initiatedBy: 1, createdAt: null, completedAt: null, ...overrides,
  };
}
function makeStep(overrides: Partial<WorkflowStep> = {}): WorkflowStep {
  return {
    id: 1, processId: 1, stepKey: 'APPROVAL', name: 'Approval', sequence: 20,
    stepType: 'APPROVAL', requiresApproval: true, assigneeType: null, assigneeRef: null,
    onApproveStepKey: 'APPROVED', onRejectStepKey: 'REJECTED', terminalStatus: null,
    createdAt: null, updatedAt: null, ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  repo.getActiveDelegateUserId.mockResolvedValue(null);
  repo.getPrincipalsForDelegate.mockResolvedValue([]);
  repo.listGroupMemberIds.mockResolvedValue([]);
});
```
The 5 `it()` blocks (rules 1-5, matching `assignment.ts`'s actual branch order at lines 72-99) are
reproduced in full in RESEARCH.md's Code Examples section — copy them directly; they were derived
from a direct read of `assignment.ts`, not invented.

**`assignment.ts`'s actual precedence order to test against (lines 66-100, read directly):**
```typescript
export async function canActOnInstance(
  instance: WorkflowInstance,
  step: WorkflowStep,
  userId: number,
  roles: Role[],
): Promise<boolean> {
  if (roles.includes('super_admin')) return true;                          // rule 1
  if (instance.assignedUserId != null) { ... }                             // rule 2 (+2b delegate)
  if (step.assigneeType === 'PERSON' && step.assigneeRef) { ... }          // rule 3
  if (step.assigneeType === 'ROLE' && step.assigneeRef) { ... }            // rule 4
  if (step.assigneeType === 'GROUP' && step.assigneeRef) { ... }           // rule 5 (+delegate expansion)
  return false;
}
```

---

### `src/server/workflow/projections/customerBill.test.ts` (NEW — test, event-driven)

**Analog:** `src/app/api/breakdowns/[id]/route.test.ts` (mocks an imported domain function
`changeVehicleStatus` and asserts it's called with expected args / that a throw propagates) — same
shape applies here to mocking `@/server/customerBills`'s `onBillApproved`/`onBillRejected`.

**Mock pattern to copy (`route.test.ts` lines 4-30, adapted):**
```typescript
const m = vi.hoisted(() => ({
  onBillApproved: vi.fn(),
  onBillRejected: vi.fn(),
}));
vi.mock('@/server/customerBills', () => ({
  onBillApproved: m.onBillApproved,
  onBillRejected: m.onBillRejected,
}));

import { customerBillProjector } from './customerBill';

beforeEach(() => {
  vi.clearAllMocks();
  m.onBillApproved.mockResolvedValue(undefined);
  m.onBillRejected.mockResolvedValue(undefined);
});
```

**What to assert (INTEG-01 regression + INTEG-05 atomicity proof at the projector boundary):**
- `onApprove` calls `onBillApproved(billId, ctx.actorUserId, ctx.request)` — the fake `ctx.request`
  object must be the **same object reference** passed in, proving the projector forwards the shared
  transaction request rather than opening its own (this is the direct regression test for the
  INTEG-01 bug — before the fix, `onBillApproved` took only 2 args and ignored `ctx.request`
  entirely).
- When `m.onBillApproved` rejects, `customerBillProjector.onApprove` rethrows (preserve Pitfall 4's
  "log then rethrow" contract) — `await expect(customerBillProjector.onApprove(...)).rejects.toThrow()`.
- `console.error` was called before the rethrow (optional, via `vi.spyOn(console, 'error')`).

## Shared Patterns

### `ctx.request`-sharing contract (projectors)
**Source:** `src/server/workflow/projections/quotation.ts`, `src/server/workflow/projections/index.ts`
(lines 21-31, `ProjectionContext` type)
**Apply to:** `src/server/workflow/projections/customerBill.ts`, and any future projector.
```typescript
export interface ProjectionContext {
  request: sql.Request;       // bound to the engine's active transaction
  actorUserId: number;
  status?: WorkflowStatus;
  reason?: string | null;
}
```
Every domain mutation a projector performs must run through `ctx.request`, never through a fresh
`getPool()` call — this is the single architectural invariant this phase enforces (INTEG-01) and
then regression-tests (INTEG-05).

### Transactional mock harness (`sql.Transaction`/`sql.Request` as constructors)
**Source:** RESEARCH.md Pattern 1 (no prior test file in this repo does this — `engine.ts` is the
first transactional module under test)
**Apply to:** `engine.test.ts` only (`assignment.ts` and `customerBill.ts`'s test don't open their own
transaction — `assignment.ts` is pure, `customerBill.test.ts` mocks the domain function directly).
```typescript
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: {
    Int: 'Int', VarChar: () => 'VarChar', NVarChar: () => 'NVarChar', Bit: 'Bit',
    Transaction: vi.fn().mockImplementation(() => makeTx()),
    Request: vi.fn().mockImplementation(() => makeChain()),
  },
}));
```

### `vi.hoisted()` for shared mock state
**Source:** every existing test file in the repo (e.g. `fieldPermissions.test.ts` lines 3-8,
`login/route.test.ts` lines 4-12)
**Apply to:** all 3 new test files — mandatory per Pitfall 2 in RESEARCH.md; a plain `const m = {...}`
declared outside `vi.hoisted()` throws `ReferenceError: Cannot access 'x' before initialization`
because `vi.mock()` factories are hoisted above it.

### `beforeEach(() => { vi.clearAllMocks(); ... })` reset pattern
**Source:** every existing test file (e.g. `fieldPermissions.test.ts` lines 16-19,
`login/route.test.ts` lines 43-48)
**Apply to:** all 3 new test files — reset all mocks, then re-seed default resolved values so each
`it()` starts from a known-good baseline and only overrides what it needs via `.mockResolvedValueOnce(...)`.

### Log-then-rethrow error contract (projectors)
**Source:** `src/server/workflow/projections/customerBill.ts` lines 27-32, 40-45 (already correct,
must be preserved through the INTEG-01 fix)
```typescript
try {
  await onBillApproved(billId, ctx.actorUserId ?? 0, ctx.request);
} catch (error) {
  console.error('CUSTOMER_BILL projector onApprove failed', billId, error);
  throw error;
}
```
**Apply to:** `customerBill.ts` (preserve, don't regress) and `customerBill.test.ts` (assert the
rethrow still happens after the signature change).

## No Analog Found

None — all 5 files in scope have a close existing analog (either a sibling projector, a sibling
repository function, or a sibling test file). The one genuinely novel piece — mocking
`sql.Transaction`/`sql.Request` as constructors — has no prior in-repo analog, but RESEARCH.md's
Pattern 1/2 and Code Examples sections supply a fully worked, source-verified substitute (derived
directly from reading `engine.ts`, not invented), so it is not left as an open gap for the planner.

## Conventions

Derived via `gsd-tools.cjs verify conventions --derive --scope src/server/workflow` (shared module
also used by `gsd-code-reviewer`).

| Axis | Dominant | Share | Entropy | Status |
|------|----------|-------|---------|--------|
| File-name casing | camel | 100% (10/10) | 0 | named contract |
| Identifier casing | camel | 100% (64/64) | 0 | named contract |
| Export style | esm | — (insufficient data, 7 samples) | — | insufficient-data |
| Import style | esm | 100% (8/8) | 0 | named contract |

**Contested hotspots (author's choice):** None found within `src/server/workflow` — all measured
axes are either a clean 100%-dominant named contract or have too few samples to call. (Repo-wide,
the canonical contested-hotspot precedent is the CJS<->SDK dual resolver: `bin/lib/**` uses CJS
`module.exports`/`require` while `sdk/src/**` uses ESM `export`/`import` — each half is internally
consistent per-directory, contested only when compared repo-wide. `src/server/workflow` is entirely
ESM/TypeScript, so this split does not apply to this phase's files — new/modified files here should
simply match the 100%-dominant local ESM convention shown above, with no author's-choice ambiguity.)

## Metadata

**Analog search scope:** `src/server/workflow/**`, `src/server/customerBills.ts`,
`src/app/api/auth/login/route.test.ts`, `src/app/api/breakdowns/[id]/route.test.ts`,
`src/server/fieldPermissions.test.ts`, `src/lib/db.ts`
**Files scanned:** 10 (2 modified-target files, 6 analog/reference files, 2 type/index files)
**Pattern extraction date:** 2026-07-12
