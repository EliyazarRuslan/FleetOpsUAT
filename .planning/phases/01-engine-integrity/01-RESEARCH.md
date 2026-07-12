# Phase 1: Engine Integrity - Research

**Researched:** 2026-07-12
**Domain:** Transactional SQL Server workflow engine (hand-rolled `mssql` transactions, no ORM) + Vitest unit/integration testing of transactional Node.js code
**Confidence:** HIGH

## Project Constraints (from CLAUDE.md / AGENTS.md)

- **Verification gate:** `npm run lint`, `npx tsc --noEmit`, `npm test`, and `npm run build` must all
  be green locally before commit — CI runs all four.
- **Workflow engine is protected:** `src/server/workflow/` is explicitly called out as
  object-agnostic, projector-based, transactional in `AGENTS.md`; "Don't mutate domain tables outside
  a projector for approval-bearing entities" — this phase's fix stays entirely within that
  constraint (it makes `customerBill.ts` compliant, it does not relax it).
  Migrations are separate — this phase touches no schema, so the migration sign-off rule does not
  apply, but it is noted here since Phase 2 (SLA columns) will need it.
- **Money convention:** `fc_customer_bills` amounts are `DECIMAL(12,2)` SGD — the INTEG-01 fix does
  not touch amount columns, only `status`/`approved_by_user_id`/`rejection_reason`, so this convention
  is unaffected but must not be violated if the fix is later extended.
- **Read vs write pools:** mutations go through `getPool()` (WriteUser) — both the buggy code today
  and the fixed code use the write pool; the fix does not change which pool is used, only whether a
  *second* connection is opened.
- **No drive-by refactors:** AGENTS.md's "Implement — surgical edits. No drive-by refactors mixed
  into a feature" directly bounds this phase's INTEG-01 fix to the two functions
  (`onBillApproved`/`onBillRejected`) and their one call site — do not restructure `customerBills.ts`
  more broadly while fixing this.
- **Don't add fields not backed by a DB column / don't swallow errors:** the "log then rethrow"
  contract in `customerBill.ts`'s `onApprove`/`onReject` (see Common Pitfall 4) must be preserved —
  errors are never silently swallowed per AGENTS.md's absolute do-not list.
- **This version of Next.js has breaking changes vs. training data** (per AGENTS.md's opening
  warning) — not directly relevant to this phase (no Next.js routing/App Router code is touched,
  only `src/server/workflow/*` and `src/server/customerBills.ts`, which are plain TypeScript modules
  with no Next.js-specific API surface).

## Summary

Phase 1 has two halves, and both are already fully diagnosed in the codebase's own docs
(`ARCHITECTURE.md`, `CONCERNS.md`, `TESTING.md`) — this research confirms those findings against
the actual source and fills in exact signatures the planner needs.

**Half 1 — the bug (INTEG-01):** `src/server/workflow/projections/customerBill.ts` calls
`onBillApproved`/`onBillRejected` in `src/server/customerBills.ts` (lines 588-632). Those two
functions call `getPool()` and run their own `pool.request()...query()` — a **second, independent
connection** outside the engine's `sql.Transaction`. Every other projector (`quotation.ts`,
`detailingReopen.ts`, `userRegistration.ts`) instead uses `ctx.request`, which is a `sql.Request`
bound to the engine's transaction via `new sql.Request(tx)`. Grep confirms `onBillApproved`/
`onBillRejected` have exactly one caller each (the projector) — no other route or script calls them
directly, so the fix is contained to two files: `customerBills.ts` (change signature to accept a
`sql.Request`) and `customerBill.ts` (pass `ctx.request` instead of importing pool-opening
functions). `[VERIFIED: grep of src/]`

**Half 2 — the test suite (INTEG-02..05):** `src/server/workflow/` has zero `.test.ts` files today.
The repo already has an established, consistent convention for testing exactly this shape of code
(hand-rolled `mssql` calls, no ORM) across 16 existing test files: mock `@/lib/db`'s `getPool`/
`sql` with `vi.mock` + `vi.hoisted()`, and build a fake chainable request object
(`{ input: vi.fn(() => chain), query: vi.fn(async () => ({ recordset })) }`). No test file in this
repo uses testcontainers, an in-memory SQL engine, or a real database connection — the convention is
100% mock-based. This phase should follow that convention exactly rather than introduce a new testing
strategy (e.g. testcontainers), which would be inconsistent with every other test file and add CI
infrastructure (a real MSSQL container) that doesn't exist today.

**Primary recommendation:** Fix `onBillApproved`/`onBillRejected` to accept a `sql.Request` parameter
(mirroring `quotation.ts`'s `ctx.request` pattern) first, then build `engine.test.ts`,
`assignment.test.ts`, and per-projector test files using a hand-rolled fake `sql.Transaction`/
`sql.Request` (mock `@/lib/db`, not `mssql` itself) — this is the only approach consistent with the
codebase's existing 16-file test convention and requires no new dependencies.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| INTEG-01 | GB_BILL projector mutations (`onBillApproved`/`onBillRejected`) execute inside the engine transaction via `ctx.request` | Summary Half 1, Pattern 3, Code Examples — exact current signatures read from `customerBills.ts:588-632` and `customerBill.ts`; fix mirrors `quotation.ts`'s existing `ctx.request` pattern; confirmed no hidden callers via grep |
| INTEG-02 | Engine test suite covers `decide()` transitions (approve, reject, cancel; terminal statuses; invalid-step handling) | Architecture Patterns (Patterns 1-2), Common Pitfalls 1-2, Code Examples (rollback test sketch) — exact branch structure of `decide()` read from `engine.ts:180-293` |
| INTEG-03 | Tests cover `canActOnInstance` 5-rule precedence including delegate expansion | Code Examples ("Testing `canActOnInstance`'s 5-rule precedence") — full test skeleton derived directly from `assignment.ts`'s 5 branches; Open Question 1 scopes delegate-expansion testing to the single-hop behavior the code actually implements |
| INTEG-04 | Tests cover `startInstance` idempotency and unique-violation race recovery | Common Pitfall 5, Code Examples ("Testing `startInstance` race recovery") — exact `isUniqueViolation()` catch/re-read path read from `engine.ts:143-154`, cross-verified against SQL Server error-code semantics |
| INTEG-05 | Tests prove projector atomicity — a projector failure rolls back both workflow state and domain mutation | Common Pitfall 3, Code Examples ("Testing `decide()` rollback on projector throw") — test must assert on the shared fake transaction object's `commit`/`rollback` calls, not merely that an error was thrown |
</phase_requirements>

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Transactional approve/reject/cancel (`decide()`, `cancel()`) | API / Backend (`src/server/workflow/engine.ts`) | Database / Storage (SQL Server transaction, UPDLOCK) | Business/transition logic lives server-side; the DB enforces row-level locking and the unique filtered index backing idempotency |
| Domain-table mutation on workflow transition (projectors) | API / Backend (`src/server/workflow/projections/*.ts`) | Database / Storage (`fc_customer_bills`, `quotations`) | Projectors are the only code allowed to touch domain tables from a workflow transition — enforced by convention, not the DB |
| Permission resolution (`canActOnInstance`) | API / Backend (`src/server/workflow/assignment.ts`) | — | Pure authorization logic; no client or DB-schema involvement beyond reading group/delegate rows |
| Idempotent instance creation under race (`startInstance`) | API / Backend (`engine.ts`) | Database / Storage (`UX_wf_inst_open` filtered unique index) | Race is resolved by DB constraint + application-level catch/re-read, both tiers necessary |
| Automated test coverage of the above | API / Backend (test files colocated with `src/server/workflow/`) | — | Testing infrastructure, not a runtime tier — included for completeness since it is this phase's deliverable |

## Standard Stack

### Core
| Library | Version (installed) | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `mssql` | `^12.2.1` (resolves 12.7.0 on registry) [VERIFIED: npm view] | Raw SQL Server driver — `sql.Transaction`, `sql.Request`, `sql.ConnectionPool` | Already the sole DB driver for `fc_*` tables project-wide; no ORM covers transactional raw-SQL semantics here |
| `vitest` | `^4.1.4` [VERIFIED: package.json] | Test runner (`npm test` = `vitest run`) | Already the project's only test runner; `vitest.config.ts` excludes `tests/e2e/**` |

No new packages are required for this phase. Both `mssql` and `vitest` are already installed and
pinned in `package.json`; the phase adds test files and fixes existing code, it does not introduce a
new dependency.

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@testing-library/jest-dom`, `@testing-library/react` | installed but unused | React component testing | Not needed for this phase — engine tests are pure Node/server-side, not React |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Mocking `@/lib/db` (`getPool`/`sql`) with hand-rolled fake chain objects | `testcontainers` + a real MSSQL container | Would exercise real transaction/rollback/lock semantics, but is a wholly new CI dependency (Docker-in-CI, MSSQL image pull time), inconsistent with all 16 existing test files, and not requested by any success criterion — rejected for this phase |
| Mocking `@/lib/db` | An in-memory SQL engine (e.g. `sql.js`, `better-sqlite3`) shimmed in place of `mssql` | SQL Server-specific syntax (`WITH (UPDLOCK, ROWLOCK)`, `SYSDATETIME()`, `OUTPUT INSERTED.*`, filtered unique indexes) does not translate to SQLite; would require rewriting queries for tests only — rejected |
| Fixing `onBillApproved`/`onBillRejected` signatures | Wrapping the whole `customerBills.ts` module's pool access behind a request-provider abstraction | Bigger refactor than the bug requires; `quotation.ts`'s existing `ctx.request` pattern is the established, minimal precedent — mirror it exactly |

**Installation:** None required — no `npm install` needed for this phase.

**Version verification:** `mssql` resolves to `12.7.0` on the npm registry as of this research
session; `12.2.1` (the `package.json` floor) is satisfied by the installed `^` range.
`vitest` `^4.1.4` is already installed; `npm test` runs `vitest run` (single pass, matches CI).
`[VERIFIED: npm view mssql version]`

## Package Legitimacy Audit

Not applicable — this phase installs zero new external packages. Both `mssql` and `vitest` are
pre-existing project dependencies, unchanged by this phase's work.

## Architecture Patterns

### System Architecture Diagram (workflow transition + test boundary)

```text
┌─────────────────────────────────────────────────────────────────────┐
│  API route (e.g. POST /api/workflow/instances/[id]/approve)         │
│  - resolves user, calls engine.approve({instanceId, userId, roles}) │
└──────────────────────────────┬───────────────────────────────────────┘
                                ▼
┌─────────────────────────────────────────────────────────────────────┐
│  engine.ts: decide('APPROVE', input)                                 │
│  1. pool = getPool(); tx = new sql.Transaction(pool); tx.begin()     │
│  2. repo.getInstanceById(id, new sql.Request(tx), lock=true)  ← UPDLOCK│
│  3. status guard: instance.status !== 'pending' → rollback, fail     │
│  4. canActOnInstance(instance, step, userId, roles) → assignment.ts  │
│     └─ false → rollback, fail(ASSIGNED_ELSEWHERE)                    │
│  5. compute nextStep from step.onApproveStepKey / onRejectStepKey    │
│  6. repo.updateInstanceStatus | updateInstanceStep (new sql.Request) │
│  7. repo.insertAction(...) (new sql.Request)                        │
│  8. projector.onApprove/onReject/onComplete(objectId, {request: new  │
│     sql.Request(tx), actorUserId, status, reason})                  │
│         ├─ quotation.ts / detailingReopen.ts / userRegistration.ts:  │
│         │  use ctx.request → same transaction ✓                     │
│         └─ customerBill.ts (BUG): calls onBillApproved/onBillRejected│
│            which call getPool() again → SEPARATE connection ✗       │
│  9. tx.commit()  ← only here does the domain mutation become durable │
│     (on any throw between begin() and commit(), tx.rollback() runs;  │
│      but the buggy path's separate connection already committed at   │
│      step 8, independent of this rollback — the corruption window)   │
└─────────────────────────────────────────────────────────────────────┘

Test boundary (this phase):
┌─────────────────────────────────────────────────────────────────────┐
│  engine.test.ts                                                       │
│  vi.mock('@/lib/db') → fake getPool() returns {request: () => chain}  │
│  vi.mock('mssql') OR construct a fake sql.Transaction-shaped object   │
│    with begin/commit/rollback as vi.fn(), request() returning a fake  │
│    chainable request                                                  │
│  vi.mock('./repository') → individual repo.* functions as vi.fn()     │
│    (assert call order + args, not real SQL text)                      │
│  → assert: rollback called on throw, commit called on success,        │
│    correct ApiResponse shape returned in both cases                   │
└─────────────────────────────────────────────────────────────────────┘
```

### Recommended Project Structure (new test files only — no new src files needed for INTEG-02..05)

```
src/server/workflow/
├── engine.ts                    # existing — INTEG-01 fix touches decide()'s call sites, not its shape
├── engine.test.ts               # NEW — INTEG-02, INTEG-04, INTEG-05
├── repository.ts                # existing — no change needed
├── assignment.ts                # existing — no change needed
├── assignment.test.ts           # NEW — INTEG-03
├── projections/
│   ├── customerBill.ts          # MODIFIED — INTEG-01: accept ctx.request instead of own pool
│   ├── customerBill.test.ts     # NEW — INTEG-01 regression + INTEG-05 atomicity proof
│   └── index.ts                 # existing — no change
└── ...
src/server/
├── customerBills.ts             # MODIFIED — INTEG-01: onBillApproved/onBillRejected take sql.Request
```

### Pattern 1: Mocking `@/lib/db` for transactional engine code (existing repo convention)
**What:** Mock the module boundary (`getPool`, `sql`), never the real `mssql` package internals;
build a small chainable fake for `.request()`/`.input()`/`.query()`.
**When to use:** Any test that exercises code calling `getPool()`, `new sql.Transaction(pool)`, or
`new sql.Request(tx)`.
**Example (adapted from `src/app/api/auth/login/route.test.ts`, extended for transactions):**
```typescript
// Source: repo convention, src/app/api/auth/login/route.test.ts
const m = vi.hoisted(() => ({
  getPool: vi.fn(),
}));

function makeChain(recordset: unknown[] = []) {
  const chain = {
    input: vi.fn(() => chain),
    query: vi.fn(async () => ({ recordset, rowsAffected: [recordset.length] })),
  };
  return chain;
}

// Fake transaction: begin/commit/rollback are vi.fn(); request() returns a
// fresh chain each call so successive `new sql.Request(tx)` calls in engine.ts
// don't collide on shared mock state.
function makeTx() {
  return {
    begin: vi.fn(async () => {}),
    commit: vi.fn(async () => {}),
    rollback: vi.fn(async () => {}),
  };
}

vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: {
    Int: 'Int',
    VarChar: () => 'VarChar',
    NVarChar: () => 'NVarChar',
    Bit: 'Bit',
    Transaction: vi.fn().mockImplementation(() => makeTx()),
    Request: vi.fn().mockImplementation(() => makeChain()),
  },
}));
```
Because `engine.ts` does `new sql.Transaction(pool)` and `new sql.Request(tx)` directly (not via
`getPool().request()`), the mock must stub the `sql.Transaction`/`sql.Request` **constructors**
(via `vi.fn().mockImplementation(...)`), not just `getPool()`. This differs slightly from the
existing route-test convention (which only mocks `getPool().request()`) because `engine.ts` is the
first module under test that opens its own `sql.Transaction`. `[VERIFIED: read of engine.ts — every
mutating function calls `new sql.Transaction(pool)` directly]`

### Pattern 2: Mocking `./repository` individually to test `decide()`'s control flow
**What:** Rather than asserting on raw SQL strings passed through the fake chain, mock
`src/server/workflow/repository.ts`'s exported functions directly (`vi.mock('./repository')`) so
`engine.test.ts` can assert call order, arguments, and rollback-on-throw without needing the SQL
fake to be fully correct.
**When to use:** Testing `decide()`'s branching (status guard, permission guard, terminal vs.
non-terminal step) and the rollback-on-projector-throw path (INTEG-05).
**Example:**
```typescript
// Source: repo convention (src/app/api/breakdowns/[id]/route.test.ts mocks @/server/db similarly)
const repo = vi.hoisted(() => ({
  getInstanceById: vi.fn(),
  getStep: vi.fn(),
  updateInstanceStatus: vi.fn(),
  updateInstanceStep: vi.fn(),
  updateInstanceAssignee: vi.fn(),
  insertAction: vi.fn(),
}));
vi.mock('./repository', () => repo);

const proj = vi.hoisted(() => ({ onApprove: vi.fn() }));
vi.mock('./projections', () => ({
  getProjection: () => ({ onApprove: proj.onApprove }),
}));

// In a test: make the projector throw, then assert tx.rollback() was called
// and the domain mock (e.g. repo.updateInstanceStatus commit-side effects)
// never became "durable" — i.e. assert the SAME fake tx object's rollback fn
// fired, proving atomicity for INTEG-05.
```

### Pattern 3: The `ctx.request`-sharing projector contract (fix target for INTEG-01)
**What:** Every projector hook receives `ctx.request: sql.Request` bound to the engine's active
transaction; the projector's domain mutation must run through that request object, never through a
freshly-opened `getPool()` connection.
**When to use:** Any projector, including the CUSTOMER_BILL fix.
**Example — target shape after the fix (mirrors `quotation.ts` exactly):**
```typescript
// Source: src/server/workflow/projections/quotation.ts (existing, correct pattern)
async function applyApproved(objectId: string, ctx: ProjectionContext): Promise<void> {
  const quotationId = Number(objectId);
  await ctx.request
    .input('qid', sql.Int, quotationId)
    .input('approvedBy', sql.Int, ctx.actorUserId)
    .query(`UPDATE quotations SET status = 'APPROVED', ... WHERE id = @qid AND status = 'PENDING'`);
}
```
Applying this to `customerBills.ts`: change `onBillApproved(billId, approverUserId)` to
`onBillApproved(billId, approverUserId, request: sql.Request)` and replace
`const pool = await getPool(); const result = await pool.request()...` with
`const result = await request.input(...).query(...)`. `customerBill.ts`'s projector then passes
`ctx.request` instead of letting the domain function call `getPool()` itself. The status-guard
(`WHERE id = @id AND status = 'SUBMITTED'`) and the `rowsAffected[0] === 0` → throw contract are
unchanged — only the connection/request source moves.

### Anti-Patterns to Avoid
- **Opening a second `getPool()` connection inside a projector hook:** This is exactly the
  CUSTOMER_BILL bug. Any projector hook that does not use `ctx.request` breaks the atomic-commit
  guarantee the whole engine is built on.
- **Testing `decide()` by asserting on raw SQL query strings:** Brittle and duplicates the intent of
  `repository.test.ts`-style tests (which don't exist yet either, and are lower priority than
  `engine.ts`/`assignment.ts` per `CONCERNS.md`). Prefer mocking `./repository`'s functions and
  asserting on call order/arguments and on the fake transaction's `commit`/`rollback` calls.
- **Introducing testcontainers or a real DB connection for this phase:** Inconsistent with every
  existing test file, adds CI infrastructure not currently present, and is unnecessary — the mock-based
  approach can fully exercise `decide()`'s branching, `canActOnInstance`'s precedence, and rollback
  behavior without a real database.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Fake chainable SQL request/transaction for tests | A generic reusable "mssql test harness" npm package | Repo-local per-test-file fake objects (existing convention) | The existing 16 test files each build small inline fakes; introducing a shared abstraction now is a scope-creep risk for this phase and not requested by any success criterion — mirror the existing pattern instead of building new shared infrastructure |
| Detecting SQL unique-violation errors | A new error-classification utility | The existing `isUniqueViolation()` in `engine.ts` (checks `error.number === 2601 \|\| 2627` plus message substring fallback) | Already correct per SQL Server docs — 2627 is a PK/UNIQUE constraint violation, 2601 is a duplicate row on a `CREATE UNIQUE INDEX`-backed index; both must be checked, which the existing code already does `[VERIFIED: web search cross-referencing SQL Server error semantics]` |

**Key insight:** This phase is deliberately narrow — one bug fix (moving a connection reference) and
one test suite (using an already-established mocking convention). Resist the temptation to introduce
new testing infrastructure, new abstractions over `mssql`, or a broader refactor of `customerBills.ts`
beyond the two functions the bug touches.

## Common Pitfalls

### Pitfall 1: Mocking `getPool()` alone is insufficient for `engine.ts` tests
**What goes wrong:** Following the `login/route.test.ts` pattern exactly (mock only `getPool` to
return `{ request: () => chain }`) silently no-ops every test, because `engine.ts` calls
`new sql.Transaction(pool)` and `new sql.Request(tx)` — constructors on the `sql` export, not
methods on the pool.
**Why it happens:** Most existing tests target route handlers that call `pool.request()` directly
(no explicit transaction); `engine.ts` is structurally different — it's the first transactional
module getting test coverage.
**How to avoid:** Mock `sql.Transaction` and `sql.Request` as `vi.fn().mockImplementation(...)`
constructors in the `vi.mock('@/lib/db', ...)` factory (see Pattern 1 above).
**Warning signs:** Tests pass trivially with no assertions ever failing, or `TypeError: sql.Transaction
is not a constructor` at test run time.

### Pitfall 2: Forgetting `vi.hoisted()` when referencing shared mock state
**What goes wrong:** `ReferenceError: Cannot access 'x' before initialization` because `vi.mock()`
factories are hoisted above other top-level code by Vitest, but a `const m = {...}` declared normally
is not.
**Why it happens:** Standard Vitest hoisting behavior, already documented as mandatory in
`TESTING.md` and followed by all 16 existing test files.
**How to avoid:** Always wrap shared mock objects in `vi.hoisted(() => ({...}))`, exactly as every
existing test file in this repo does.
**Warning signs:** Import-time crash before any test runs.

### Pitfall 3: Asserting atomicity (INTEG-05) without proving the SAME transaction rolled back
**What goes wrong:** A test that makes a projector throw and asserts `tx.rollback` was called only
proves rollback was invoked — not that the domain mutation "never became durable." Since domain
mutations here go through `ctx.request` (the same fake transaction object), the real proof is that
no domain-side mock function call happened, or that it happened but its enclosing transaction's
`rollback()` fired and `commit()` did not.
**Why it happens:** Easy to conflate "rollback was called" with "the domain change was undone" when
everything is mocked and there's no real DB state to inspect.
**How to avoid:** Structure the INTEG-05 test to: (1) make the projector's domain query call throw
mid-transaction, (2) assert `tx.commit` was never called, (3) assert `tx.rollback` was called exactly
once, (4) assert the outer `decide()`/`approve()` call returned `{success: false, ...}` — the
combination proves the workflow-state write and the domain write shared one all-or-nothing unit,
because they were issued through the same fake transaction/request objects.
**Warning signs:** A green INTEG-05 test that would still pass even if the projector's mutation used
a totally separate (un-mocked) connection — that's the exact bug this phase fixes, so the test must
be structured to have caught it.

### Pitfall 4: Regressing the "log then rethrow" contract when fixing the projector
**What goes wrong:** `customerBillProjector.onApprove`/`onReject` currently `console.error(...)` then
`throw error` (see `customerBill.ts:29-32`, `:42-45`) — this is intentional so the engine's outer
`catch` still rolls back. A naive fix could accidentally swallow the error while changing the
connection source.
**Why it happens:** Refactoring the connection-acquisition logic touches the same `try/catch` block
that also carries this contract.
**How to avoid:** Preserve the exact `try { await onBillApproved(...) } catch (error) { console.error(...); throw error; }`
shape; only change what `onBillApproved` receives as its third argument (a `sql.Request` instead of
nothing) and how it acquires its request internally (parameter instead of `getPool()`).
**Warning signs:** A test that throws from `onBillApproved`'s domain query but observes the outer
`decide()` still returning `{success: true}` — that would mean the rethrow contract broke.

### Pitfall 5: `startInstance` idempotency test must simulate the DB-level race, not just call it twice
**What goes wrong:** Calling `startInstance()` twice in sequence in a test (both awaited) never
exercises the `isUniqueViolation()` catch branch, because the first call's transaction commits before
the second begins — there's no concurrency. INTEG-04 explicitly requires proving the *race* recovery
path, not just double-invocation idempotency.
**Why it happens:** Sequential test code is trivially "not concurrent"; the interesting bug only shows
up when two `INSERT`s land on the DB near-simultaneously and the loser gets a 2627/2601.
**How to avoid:** Mock `repo.insertInstance` (or the underlying `sql.Request.query`) to throw an
error shaped `{ number: 2627 }` on the first call (simulating "someone else won the race"), then
assert `startInstance()` catches it, re-reads via `repo.getOpenInstanceForObject`, and returns
`{success: true, data: <the other instance>}` rather than propagating the error.
**Warning signs:** A test that never causes `isUniqueViolation()` to return `true` is not actually
testing the race path, regardless of how many times `startInstance` is invoked.

## Code Examples

### Testing `canActOnInstance`'s 5-rule precedence (INTEG-03)
```typescript
// Source: derived from src/server/workflow/assignment.ts (read directly)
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

describe('canActOnInstance precedence', () => {
  it('rule 1: super_admin bypasses everything, even a pinned different assignee', async () => {
    const instance = makeInstance({ assignedUserId: 999 });
    const step = makeStep({ assigneeType: 'ROLE', assigneeRef: 'finance' });
    expect(await canActOnInstance(instance, step, 1, ['super_admin'])).toBe(true);
  });

  it('rule 2: pinned assignedUserId wins over the step\'s own PERSON/ROLE/GROUP', async () => {
    const instance = makeInstance({ assignedUserId: 42 });
    const step = makeStep({ assigneeType: 'ROLE', assigneeRef: 'finance' });
    expect(await canActOnInstance(instance, step, 1, ['finance'])).toBe(false); // role holder, but not the pin
    expect(await canActOnInstance(instance, step, 42, [])).toBe(true); // the pinned user, no role needed
  });

  it('rule 2b: pinned assignee\'s active delegate may act', async () => {
    const instance = makeInstance({ assignedUserId: 42 });
    const step = makeStep({ assigneeType: 'ROLE', assigneeRef: 'finance' });
    repo.getActiveDelegateUserId.mockResolvedValueOnce(7); // 42's delegate is user 7
    expect(await canActOnInstance(instance, step, 7, [])).toBe(true);
  });

  it('rule 3: PERSON step matches the referenced user id', async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: 'PERSON', assigneeRef: '5' });
    expect(await canActOnInstance(instance, step, 5, [])).toBe(true);
    expect(await canActOnInstance(instance, step, 6, [])).toBe(false);
  });

  it('rule 4: ROLE step matches roles.includes(assigneeRef)', async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: 'ROLE', assigneeRef: 'finance' });
    expect(await canActOnInstance(instance, step, 1, ['finance'])).toBe(true);
    expect(await canActOnInstance(instance, step, 1, ['branch_manager'])).toBe(false);
  });

  it('rule 5: GROUP step matches member id, or a delegate acting for a member', async () => {
    const instance = makeInstance();
    const step = makeStep({ assigneeType: 'GROUP', assigneeRef: 'QUOTATION_APPROVERS' });
    repo.listGroupMemberIds.mockResolvedValueOnce([10, 11]);
    expect(await canActOnInstance(instance, step, 10, [])).toBe(true);

    repo.listGroupMemberIds.mockResolvedValueOnce([10, 11]);
    repo.getPrincipalsForDelegate.mockResolvedValueOnce([10]); // user 99 delegates for member 10
    expect(await canActOnInstance(instance, step, 99, [])).toBe(true);
  });
});
```

### Testing `decide()` rollback on projector throw (INTEG-05)
```typescript
// Source: derived from src/server/workflow/engine.ts decide() (read directly, lines 180-293)
// Sketch — see Pattern 1 + Pattern 2 above for the full mock setup.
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

### Testing `startInstance` race recovery (INTEG-04)
```typescript
// Source: derived from src/server/workflow/engine.ts startInstance() (lines 84-155)
it('recovers from a concurrent unique-violation race by re-reading the winning instance', async () => {
  repo.getOpenInstanceForObject
    .mockResolvedValueOnce(null)       // first check: no instance yet
    .mockResolvedValueOnce({ id: 2, status: 'pending' /* the winner's instance */ });
  repo.insertInstance.mockRejectedValueOnce(Object.assign(new Error('dup'), { number: 2627 }));

  const result = await startInstance({ objectType: 'CUSTOMER_BILL', objectId: '9', initiatedBy: 1 });

  expect(result.success).toBe(true);
  expect(result.data?.id).toBe(2);
});
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|---------------|--------|
| CUSTOMER_BILL projector opens its own `getPool()` connection | All projectors use `ctx.request` bound to the engine's transaction | This phase (INTEG-01) | Closes the only known atomicity gap before Phase 3/4 add more approval volume through `decide()` |
| Zero automated tests for `src/server/workflow/` | Full test suite covering `decide()`, `canActOnInstance`, `startInstance` race, and projector atomicity | This phase (INTEG-02..05) | Establishes a regression safety net before any new object type (Phase 3/4) or SLA/escalation logic (Phase 2) is layered onto `decide()` |

**Deprecated/outdated:** None — this is the first hardening pass on a Wave-1 engine; no prior test
convention is being replaced, only extended into a previously-untested module.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Mocking `sql.Transaction`/`sql.Request` as constructor functions (via `vi.fn().mockImplementation()`) is the correct way to intercept `new sql.Transaction(pool)` under Vitest/ESM | Architecture Patterns, Pattern 1 | If Vitest's mock hoisting doesn't support mocking a class used with `new` inside a factory the way sketched, the planner may need to adjust to `vi.fn(function(this: unknown) {...})` or a small manual class shim — low risk, well-trodden Vitest pattern, but not verified against this exact codebase (no existing test currently constructs `new sql.Transaction`) |
| A2 | No other code path (route, script, cron) calls `onBillApproved`/`onBillRejected` besides the one projector | Summary, Half 1 | Verified via `grep -rn "onBillApproved\|onBillRejected" src/` returning only the definition + the one caller site — confidence is HIGH, not LOW, but flagging since a signature change would be a breaking change if a hidden caller exists (none found) |

**If this table is empty:** N/A — two low-risk assumptions logged above; both are backed by direct
tool verification (grep, and general Vitest mocking mechanics), not raw training-data recall.

## Open Questions

1. **Should `assignment.test.ts` also cover the ROLE-based path's interaction with `getPrincipalsForDelegate` for GROUP steps specifically, or is direct-membership + one delegate hop sufficient?**
   - What we know: `canActOnInstance`'s GROUP branch checks `memberIds.includes(userId)` OR
     `principals.some(p => memberIds.includes(p))` — i.e. one level of delegate indirection, not
     transitive delegate chains.
   - What's unclear: Whether a delegate-of-a-delegate scenario is a real business case worth testing,
     or purely hypothetical (the code doesn't support transitive delegation at all — `getActiveDelegateUserId`
     and `getPrincipalsForDelegate` are both single-hop).
   - Recommendation: Test only the single-hop case, matching the code's actual behavior — do not
     invent a transitive-delegation test since the code doesn't implement it (would be testing
     something that can't happen).

2. **Does the planner need a dedicated `repository.test.ts` in this phase, or is mocking `./repository` entirely inside `engine.test.ts`/`assignment.test.ts` sufficient for the 5 success criteria?**
   - What we know: `CONCERNS.md` flags `repository.ts`'s `updateInstanceStatus()` conditional SQL as
     testable-in-isolation, but none of INTEG-01..05's success criteria explicitly require testing
     `repository.ts` directly (they require testing `decide()`, `canActOnInstance`, `startInstance`,
     and projector atomicity — all of which can be verified via mocked repository calls).
   - What's unclear: Whether the planner wants a `repository.test.ts` as a nice-to-have or considers
     it out of this phase's scope (deferred to a later hardening pass).
   - Recommendation: Treat `repository.test.ts` as optional/stretch for this phase — the 5 stated
     success criteria are satisfiable without it, since `repository.*` functions are mocked as
     dependencies of `engine.ts`/`assignment.ts` tests, not tested for their own SQL correctness.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Test execution | ✓ | v24.12.0 | — |
| `mssql` (npm package) | `getPool`/`sql.Transaction` types & mocking surface | ✓ | 12.7.0 (registry) / `^12.2.1` (pinned) | — |
| `vitest` | `npm test` | ✓ | 4.1.4 | — |
| Live MSSQL Server connection | Not required — all tests mock `@/lib/db` | N/A | — | Mocking (this phase's chosen approach) means no live DB is needed for `npm test` |

**Missing dependencies with no fallback:** None.

**Missing dependencies with fallback:** None — no external service dependency exists for this phase's
test suite since the mock-based approach (matching repo convention) avoids needing a live database.

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V4 Access Control | Yes | `canActOnInstance`'s 5-rule precedence (`src/server/workflow/assignment.ts`) is the authorization gate for every workflow transition; this phase adds the first regression tests for it (INTEG-03) — no new access-control code is introduced, but its correctness is now verifiable |
| V5 Input Validation | No new surface | `decide()`/`startInstance` take `instanceId`/`userId`/`roles` already validated at the route boundary (zod); this phase does not add new external input paths |
| V6 Cryptography | No | Not applicable — no crypto in scope |
| V2 Authentication | No | Not applicable — this phase doesn't touch login/session code |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Authorization bypass via a regressed precedence rule in `canActOnInstance` (e.g. a future edit accidentally lets a ROLE-step be satisfied by any authenticated user) | Elevation of Privilege | INTEG-03's 5-rule test matrix — any future edit to `assignment.ts` that flips precedence or widens a rule must fail at least one existing test |
| Partial-commit data corruption (workflow says "pending", domain table says "APPROVED") — the exact CUSTOMER_BILL bug | Tampering / Repudiation (audit trail no longer matches domain state) | INTEG-01 fix (share `ctx.request`) + INTEG-05 test (proves rollback reverts both) |
| Idempotency-key/race exploitation — two near-simultaneous `startInstance` calls creating two open instances for one object, potentially letting two different approvers both believe they own the item | Tampering | The DB-level filtered unique index (`UX_wf_inst_open`) plus the `isUniqueViolation()` catch-and-reread path (INTEG-04 test) |

## Sources

### Primary (HIGH confidence)
- Direct source read: `src/server/workflow/engine.ts`, `repository.ts`, `assignment.ts`,
  `types.ts`, `projections/index.ts`, `projections/customerBill.ts`, `projections/quotation.ts`,
  `src/server/customerBills.ts` (lines 540-670), `src/lib/db.ts`, `vitest.config.ts`,
  `src/app/api/auth/login/route.test.ts`, `src/app/api/breakdowns/[id]/route.test.ts`
- `npm view mssql version` — confirms registry version 12.7.0, project floor `^12.2.1`
- `grep -rn "onBillApproved\|onBillRejected" src/` — confirms no hidden call sites outside the one
  projector

### Secondary (MEDIUM confidence)
- WebSearch, [node-mssql GitHub README](https://github.com/tediousjs/node-mssql/blob/master/README.md) —
  confirms `Transaction.begin/commit/rollback` semantics and the "always use Transaction class... one
  connection acquired... requests created via `transaction.request()`" pattern already used by
  `engine.ts`
- WebSearch, SQL Server error 2627/2601 semantics — confirms `isUniqueViolation()`'s existing dual
  error-code check is correct (2627 = constraint violation, 2601 = duplicate on a unique index),
  cross-referenced against [sqlbak.com](https://sqlbak.com/academy/violation-of-constraint-cannot-insert-duplicate-key-in-object-msg-2627/)
  and [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/955856/duplicate-key-in-object-(sqlstate-23000)-(error-26)

### Tertiary (LOW confidence)
- None — no unverified claims were needed for this phase; the codebase's own `ARCHITECTURE.md`,
  `CONCERNS.md`, and `TESTING.md` already contained an accurate, pre-verified diagnosis that this
  research confirmed against the live source.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — no new packages, existing versions confirmed via `npm view` and `package.json`
- Architecture: HIGH — every claim traced to a direct source read, not inference
- Pitfalls: HIGH — derived from reading `engine.ts`'s actual transaction/mock-boundary shape, not generic Vitest advice

**Research date:** 2026-07-12
**Valid until:** 2026-08-11 (30 days — stable internal codebase, no external API drift risk)
