# Testing Patterns

**Analysis Date:** 2026-07-12

## Test Framework

**Runner:**
- Vitest 4.x (`vitest`), config at `vitest.config.ts`.
- Environment: default (Node) for unit/route tests; `jsdom` is a devDependency (for future/at-hand React component tests) but no `environment: 'jsdom'` is set globally in `vitest.config.ts` — components would need an explicit `// @vitest-environment jsdom` pragma or a config override. No `*.test.tsx` files exist yet in `src/`.
- E2E: Playwright (`@playwright/test`), config at `playwright.config.ts`, `testDir: './tests/e2e'`.

**Assertion Library:**
- Vitest's built-in `expect` (Jest-compatible API). `@testing-library/jest-dom` and `@testing-library/react` are installed but currently unused by any test file in `src/` (no component tests exist).

**Run Commands:**
```bash
npm test              # vitest run (single pass, all *.test.ts under src/, excluding tests/e2e and .next)
npx vitest             # watch mode (not scripted in package.json, run directly)
npm run test:e2e      # playwright test
```
No coverage script is defined in `package.json` and no `@vitest/coverage-v8` / `@vitest/coverage-istanbul` package is installed — coverage is not currently measured or enforced anywhere in this repo (CI runs `npm test` with no `--coverage` flag).

## Test File Organization

**Location:**
- Colocated with source, sibling file: `src/app/api/breakdowns/[id]/route.ts` → `src/app/api/breakdowns/[id]/route.test.ts`.
- A few pure-logic modules have a dedicated test alongside the module: `src/server/status/transitions.ts` → `src/server/status/transitions.test.ts`; `src/server/servicing/alertLevel.ts` → `src/server/servicing/alertLevel.test.ts`.
- One `__tests__` directory exists as an exception: `src/lib/__tests__/availabilityStatus.test.ts` (tests `src/lib/availabilityStatus.ts`). Prefer the colocated-sibling pattern for new tests; only fall back to `__tests__/` if that is the existing convention for the specific module being touched.
- E2E specs live under top-level `tests/e2e/*.spec.ts`, outside `src/`.

**Naming:**
- Unit/integration: `<module>.test.ts` (never `.spec.ts` for Vitest files).
- E2E: `<feature>.spec.ts` under `tests/e2e/` (Playwright convention, distinct suffix from unit tests so `vitest.config.ts`'s `exclude: ['**/tests/e2e/**']` cleanly separates the two runners).

**Structure (full inventory as of this analysis, excluding `.next/standalone` build output copies):**
```
src/app/api/audit/buildWhere.test.ts
src/app/api/audit/route.test.ts
src/app/api/auth/login/route.test.ts
src/app/api/auth/sso/callback/route.test.ts
src/app/api/auth/sso/route.test.ts
src/app/api/breakdowns/[id]/route.test.ts
src/app/api/breakdowns/route.test.ts
src/app/api/detailing/route.test.ts
src/app/api/runner/[token]/submit-breakdown/route.test.ts
src/app/api/runner/[token]/upload/route.test.ts
src/app/api/runner/[token]/verify/route.test.ts
src/lib/__tests__/availabilityStatus.test.ts
src/server/fieldPermissions.test.ts
src/server/servicing/alertLevel.test.ts
src/server/status/statusResolver.test.ts
src/server/status/transitions.test.ts
tests/e2e/command-center.spec.ts
```
This is a small, targeted suite (16 unit/integration files + 1 e2e spec) — not full-codebase coverage. See "Test Coverage Gaps" below for the workflow-engine-specific gap.

## Test Structure

**Suite Organization** (pure-logic module — no mocking needed):
```typescript
// src/server/status/transitions.test.ts
import { describe, it, expect } from 'vitest';
import { canTransition, getAllowedTransitions } from './transitions';

describe('canTransition', () => {
  it('allows AVAILABLE → REPLACEMENT_OUT', () => {
    expect(canTransition('AVAILABLE', 'REPLACEMENT_OUT')).toBe(true);
  });
  it('rejects AVAILABLE → PENDING_QC (must go through workshop)', () => {
    expect(canTransition('AVAILABLE', 'PENDING_QC')).toBe(false);
  });
});
```
Tests are grouped in `describe` blocks per exported function; `it` descriptions read as behavior specs ("allows X → Y", "rejects ... (reason)", "returns empty for unknown status") rather than "should ..." phrasing.

**Patterns:**
- Setup: a top-level `beforeEach(() => { vi.clearAllMocks(); ...mock.mockResolvedValue(happy-path-default)... })` establishes the happy-path default for every mock, so individual `it` blocks only override the one mock relevant to that scenario (`mockResolvedValueOnce`).
- Teardown: none needed — no real DB/network connections are ever opened; `vi.clearAllMocks()` in `beforeEach` is sufficient isolation between tests.
- Assertion: route tests assert on `res.status` first, then drill into `res.json()` body and/or `expect(mock).toHaveBeenCalledWith(expect.objectContaining({...}))` to verify the exact shape of DB/service calls without over-specifying unrelated fields.

## Mocking

**Framework:** Vitest's built-in `vi.mock` + `vi.fn()` + `vi.hoisted()`.

**Patterns:**
```typescript
// src/app/api/breakdowns/[id]/route.test.ts
const m = vi.hoisted(() => ({
  getUserFromRequest: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  changeVehicleStatus: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getUserFromRequest: m.getUserFromRequest,
  AuthError: class AuthError extends Error { status = 401; },
}));
vi.mock('@/server/db', () => ({
  db: { breakdownCase: { findUnique: m.findUnique, update: m.update } },
}));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({
  changeVehicleStatus: m.changeVehicleStatus,
}));

import { PATCH } from './route'; // import AFTER vi.mock calls

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserFromRequest.mockResolvedValue({ userId: 1, email: 'u@x.com' });
  m.findUnique.mockResolvedValue({ /* happy-path row */ });
});
```
- **`vi.hoisted()` is mandatory** whenever mock functions are referenced inside a `vi.mock()` factory — Vitest hoists `vi.mock` calls to the top of the file, so any mock object referenced inside must itself be created via `vi.hoisted()` to avoid a temporal-dead-zone error. Every mocking test file in this repo follows this exact `const m = vi.hoisted(() => ({...}))` → `vi.mock(...)` → `import { X } from './route'` ordering.
- **Raw SQL mocking:** for routes that call `getPool()`/`getReadPool()` directly (bypassing Prisma), tests build a fake chainable request object:
```typescript
// src/app/api/auth/login/route.test.ts
function makePool(recordset: unknown[] = []) {
  const chain = {
    input: vi.fn(() => chain),
    query: vi.fn(async () => ({ recordset })),
  };
  return { request: vi.fn(() => chain) };
}
mocks.getPool.mockResolvedValue(makePool([{ id: 7, email: 'a@b.com', ... }]));
```
`sql.VarChar`/`sql.Int`/`sql.NVarChar` are stubbed as no-op passthroughs in the `vi.mock('@/lib/db', ...)` factory since only `.input()`/`.query()` call shape matters, not real type binding.
- **Partial-interface mocking:** when only one method of a wide interface is exercised, mock just that shape and cast: `src/app/api/audit/buildWhere.test.ts` builds a `Pick<MssqlRequest, 'input'>`-shaped fake and casts with `as unknown as MssqlRequest` rather than instantiating a real `mssql.Request`.

**What to Mock:**
- Every module boundary that would touch a live SQL Server connection: `@/lib/db` (`getPool`/`getReadPool`/`sql`), `@/server/db` (Prisma `db.*`), `@/lib/auth` (`getUserFromRequest`, `AuthError`, `comparePassword`, `signToken`, `setTokenCookie`), `@/lib/rate-limit` (`checkRateLimit`), and any `@/server/mutations/*` cascade helper (`changeVehicleStatus`).

**What NOT to Mock:**
- Pure logic under test (`canTransition`, `getAllowedTransitions`, `buildAuditWhere`, `canEditField`'s internal decision logic) is exercised directly, never mocked — only its I/O dependencies are.
- Zod schemas and validation logic inside the route handler are exercised for real (tests send malformed bodies/enums and assert the resulting `400`), not stubbed out.

## Fixtures and Factories

**Test Data:**
- No shared fixture/factory library (no `factory.ts`, no `faker`). Each test file builds small inline literal objects shaped exactly like the DB row or request body it needs, e.g.:
```typescript
// src/server/fieldPermissions.test.ts
function setRows(rows: Array<{ role: string; module: string; field_name: string; can_edit: boolean | number }>) {
  queryMock.mockResolvedValueOnce({ recordset: rows });
}
setRows([{ role: 'manager', module: 'jobs', field_name: 'status', can_edit: true }]);
```
- Request builders are small local helper functions per test file, not shared: `patchReq(body)` / `postReq(body, headers)` wrapping `new NextRequest(url, { method, headers, body: JSON.stringify(body) })`.

**Location:**
- No `fixtures/` directory — all test data is inline in the `.test.ts` file that needs it.

## Coverage

**Requirements:** None enforced. No coverage tool installed, no coverage script, no CI coverage gate or threshold.

**View Coverage:**
Not currently possible without first adding `@vitest/coverage-v8` (or `-istanbul`) as a devDependency and a `test:coverage` script with `vitest run --coverage`.

## Test Types

**Unit Tests:**
- Pure functions with no I/O: `src/server/status/transitions.test.ts`, `src/server/servicing/alertLevel.test.ts`, `src/lib/__tests__/availabilityStatus.test.ts`, `src/app/api/audit/buildWhere.test.ts`.

**Integration Tests:**
- Route-handler tests that exercise the full `PATCH`/`POST`/`GET` function against mocked DB/auth boundaries, asserting HTTP status + response body + exact downstream mock call shape: `src/app/api/breakdowns/[id]/route.test.ts`, `src/app/api/auth/login/route.test.ts`, `src/app/api/runner/[token]/*/route.test.ts`, `src/app/api/detailing/route.test.ts`. This is the dominant test type in the repo.

**E2E Tests:**
- Playwright, `tests/e2e/command-center.spec.ts` — currently a single smoke test verifying unauthenticated redirect to `/login`. No authenticated-flow or multi-step E2E scenarios exist yet.

## Common Patterns

**Async Testing:**
```typescript
it('200 happy path — signs token, sets cookie, returns user', async () => {
  mocks.getPool.mockResolvedValue(makePool([{ id: 7, ... }]));
  const res = await POST(postReq({ email: 'a@b.com', password: 'pw' }));
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.data.id).toBe(7);
});
```
All route handlers are `async`; tests always `await` the handler call and, when body content matters, `await res.json()` before asserting.

**Error Testing:**
- Every route test file includes explicit negative-path cases: malformed JSON body (`400`), unauthenticated (`401`), forbidden/wrong-state (`403`/`409`), not-found (`404`), rate-limited (`429`), and invalid domain-state transitions (`400` with a specific error-message assertion, e.g. `expect(body.error).toMatch(/Cannot transition recovery from RECOVERED to ONSITE/)`).
- Timing-safety regression tests exist for auth: `'401 when user not found (still calls comparePassword for timing)'` in `src/app/api/auth/login/route.test.ts` asserts `comparePassword` is still invoked even when no user row is found, guarding against a timing side-channel regression.

## Workflow Engine Test Coverage (`src/server/workflow/`)

**Current state: no test files exist for the workflow engine.** None of `engine.ts`, `repository.ts`, `assignment.ts`, `index.ts`, or any file under `projections/` (`quotation.ts`, `detailingReopen.ts`, `userRegistration.ts`, `customerBill.ts`, `index.ts`) has a colocated `.test.ts`. This is the single largest testing gap in the codebase relative to the engine's role as the protected, transactional core described in `AGENTS.md` ("Don't mutate domain tables outside a projector for approval-bearing entities").

**What untested logic is highest-risk, and how to test it following this repo's existing conventions** (mock `@/lib/db`'s `getPool`/`sql` the same way `src/app/api/auth/login/route.test.ts` does, using a fake chainable `sql.Transaction`/`sql.Request`):

- `decide()` in `engine.ts` (the shared approve/reject core, lines ~180-293): status-guard branches (`instance.status !== 'pending'` → early return without calling the projector), permission-guard branch (`canActOnInstance` returning `false` → `ASSIGNED_ELSEWHERE` without mutating anything), terminal-vs-non-terminal step resolution (`nextStep.stepType === 'TERMINAL'` vs. continuing to another `APPROVAL` step), and — critically — that a projector hook throwing causes `tx.rollback()` to run and the error to propagate as a `fail()` envelope rather than a partial commit.
- `startInstance()`'s idempotent-race handling (`isUniqueViolation` catch path, lines ~143-154): needs a test that simulates a duplicate-key error (`{ number: 2627 }`) and asserts the function re-reads and returns the existing instance rather than surfacing a failure.
- `assignment.ts`'s `canActOnInstance` precedence rules (lines 66-100): the 5-branch priority order (super_admin bypass → pinned `assignedUserId` → PERSON step → ROLE step → GROUP step) is exactly the kind of ordered-precedence logic that regresses silently without a dedicated test matrix — e.g. a test asserting a pinned `assignedUserId` on the instance wins over the step's own `PERSON`/`GROUP` declarative assignment.
- Each projector's `onApprove`/`onReject`/`onComplete` hook (`projections/*.ts`): specifically that a thrown error from the domain helper (e.g. `onBillApproved` in `customerBill.ts`) is logged via `console.error` and then rethrown (not swallowed) so the engine's transaction rolls back — this "log then rethrow" contract is stated in code comments but has no test enforcing it.
- `repository.ts`'s `updateInstanceStatus()` conditional SQL (lines 485-501): the `completed` ternary that nulls `current_step_key` and stamps `completed_at` only when `status !== 'pending'` is pure-enough logic to unit test by asserting the exact SQL string/bound params passed to a fake `request.query()`, following the `buildAuditWhere.test.ts` pattern of asserting query text/bindings rather than a real DB round-trip.

**Recommended approach:** Given the transactional nature of `engine.ts` (every mutating function opens its own `sql.Transaction`), the most direct path following existing conventions is to mock `@/lib/db`'s `getPool` to return an object whose `.transaction()`/`new sql.Transaction()` construction resolves to a fake with `.begin()`, `.commit()`, `.rollback()` all as `vi.fn()`, and mock `src/server/workflow/repository.ts` functions individually (the way `src/app/api/breakdowns/[id]/route.test.ts` mocks `@/server/db`) so `engine.ts` tests can assert call order and rollback-on-throw behavior without needing a real `sql.Request` chain.

---

*Testing analysis: 2026-07-12*
