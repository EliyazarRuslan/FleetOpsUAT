---
phase: 01-engine-integrity
reviewed: 2026-07-12T08:00:00Z
depth: standard
files_reviewed: 5
files_reviewed_list:
  - src/server/customerBills.ts
  - src/server/workflow/projections/customerBill.ts
  - src/server/workflow/projections/customerBill.test.ts
  - src/server/workflow/engine.test.ts
  - src/server/workflow/assignment.test.ts
findings:
  critical: 1
  warning: 5
  info: 5
  convention: 3
  total: 11
status: issues_found
---

# Phase 01: Code Review Report

**Reviewed:** 2026-07-12T08:00:00Z
**Depth:** standard
**Files Reviewed:** 5
**Status:** issues_found

## Summary

Reviewed the CUSTOMER_BILL projector transaction fix and the first workflow-engine test suite. The headline change is sound: `onBillApproved`/`onBillRejected` now accept an injected `sql.Request`, the engine mints a fresh `new sql.Request(tx)` per projector hook (no parameter-name collisions), and the projector rethrows so a domain failure rolls back the workflow transition. All 35 tests pass (`vitest run`, 3 files).

However, the review found one BLOCKER in `customerBills.ts`: the claim-attachment guard in `addLinesFromClaims` does not deliver the concurrency guarantee its comment claims, and nothing prevents the same APPROVED claim from being billed multiple times — a financial double-billing path reachable through the public API today. Five warnings follow: the projector is wired on `onApprove`/`onReject` (fires on every transition, not just terminal ones) with a doc comment that falsely claims re-runs are no-ops; a silent no-op guard that can let workflow state diverge from bill state; `createBill` skipping the claim invariants that `addLinesFromClaims` enforces (creating unbillable APPROVED bills); unvalidated date filters; and an engine-test gap that leaves the phase's central INTEG-01 property (tx-bound request handed to the projector) unasserted at the engine layer.

## Narrative Findings (AI reviewer)

### Critical Issues

#### CR-01: `addLinesFromClaims` allows the same APPROVED claim to be billed multiple times — the UPDLOCK guard is ineffective

**File:** `src/server/customerBills.ts:504-537`
**Severity:** BLOCKER
**Issue:** The in-transaction locked re-read (lines 511-526) checks only that the claim's `status` is still `'APPROVED'`. But attaching a claim to a bill **never changes the claim's status** — claims only flip to `BILLED` much later, in `promoteClaimToCharge` during `markBillBilled` (`customerClaims.ts:577-581`). Consequences, all verified against the code:

1. **The comment's guarantee is false.** "two concurrent bills cannot both attach the same APPROVED claim" — transaction B blocks on the `UPDLOCK` until A commits, then reads `status = 'APPROVED'` (unchanged) and attaches the same claim anyway.
2. **Sequential double-attach is trivial.** Two `POST /api/customer-bills/[id]/lines` calls (same or different bills) both succeed; there is no `NOT EXISTS` check against `fc_customer_bill_lines` and no unique constraint on `claim_id`.
3. **Duplicate ids within one call succeed.** `claimIds: ['X', 'X']` inserts two lines for the same claim on one bill (the route's zod schema does not dedupe either).
4. **The money diverges silently.** Each attachment adds the claim amount into that bill's `subtotal`/`total_amount`. When both bills are later BILLED, the first `promoteClaimToCharge` creates the charge; the second hits the idempotent early-return (`status === 'BILLED' && charge_id`) and reports success — so the customer is invoiced twice via bill totals while only one `fc_customer_charges` row exists. No error is ever raised.

**Fix:** Make attachment itself the guarded state change. Options (any one closes the hole; the first is smallest):
```sql
-- Inside the existing transaction, replace/augment the locked status read:
SELECT c.status
FROM fc_customer_claims c WITH (UPDLOCK, ROWLOCK)
WHERE c.id = @claimId
  AND c.status = 'APPROVED'
  AND NOT EXISTS (
    SELECT 1
    FROM fc_customer_bill_lines l
    JOIN fc_customer_bills b ON b.id = l.bill_id
    WHERE l.claim_id = @claimId
      AND b.status NOT IN ('REJECTED', 'CANCELLED')
  );
```
Throw when no row returns. Additionally dedupe `claimIds` (`[...new Set(claimIds)]`) at the top of `addLinesFromClaims`, and consider a filtered unique index on `fc_customer_bill_lines(claim_id)` (idempotent `scripts/` migration) as the durable backstop.

**Resolution:** fixed in eac42f1 — `claimIds` deduped, locked re-read replaced with the UPDLOCK + `NOT EXISTS` guard above (state-guard error keeps the `APPROVED` token so the route's 409 mapping holds), concurrency comment corrected, and `src/server/customerBills.test.ts` added (duplicate ids collapse to one line; already-attached claim rejected with rollback; guard SQL shape pinned). The filtered **unique** index backstop was deliberately not created: bill lines are never deleted on REJECTED/CANCELLED bills, so a claim legitimately re-billed after a rejection would violate it, and SQL Server filtered indexes cannot reference `fc_customer_bills.status`. Instead `scripts/migrate-bill-line-claim-unique.ts` (idempotent, not yet run — needs migration sign-off) documents this and adds a non-unique filtered index on `claim_id` to keep the `NOT EXISTS` probe an index seek.

### Warnings

#### WR-01: Projector wired on `onApprove`/`onReject` fires on every transition; the "re-run is a no-op" comment is false and any multi-step process deadlocks

**File:** `src/server/workflow/projections/customerBill.ts:13-49` (doc comment lines 15-19; wiring 24-49)
**Severity:** WARNING
**Issue:** `engine.ts` `decide()` invokes `projector.onApprove` on **every** APPROVE transition, terminal or not (engine.ts:263-265). The quotation projector deliberately uses `onComplete` for exactly this reason (fires once, on terminal status only). The bill projector's comment claims the helpers are "intentionally idempotent + status-guarded so a re-run is a no-op" — this is factually wrong: `onBillApproved` **throws** when the bill is not `SUBMITTED` (customerBills.ts:604-606), and the projector rethrows, rolling back the engine transaction. This is only safe today because the seeded process (`scripts/seed-customer-bill-workflow.ts`) has exactly one APPROVAL step. If the process is ever revised to two approval levels: the first approve flips the bill `SUBMITTED → APPROVED` while the workflow is still pending; the second approve calls `onBillApproved` again → 0 rows → throw → rollback — **every subsequent approval fails permanently**, and a reject after an intermediate approve fails the same way. That is a latent hard deadlock hidden behind a comment asserting the opposite.
**Fix:** Wire the bill projection on `onComplete` keyed off terminal status (mirror `quotationProjector`), or guard inside the hooks: `if (ctx.status !== 'approved') return;` / `if (ctx.status !== 'rejected') return;`. Correct the doc comment either way.

#### WR-02: Silent no-op on non-finite `objectId` lets the workflow commit `approved` while the bill stays `SUBMITTED`

**File:** `src/server/workflow/projections/customerBill.ts:27,40`
**Severity:** WARNING
**Issue:** `if (!Number.isFinite(billId)) return;` silently skips the domain mutation, but the engine then proceeds to commit the workflow transition — the instance reaches terminal `approved` while `fc_customer_bills.status` remains `SUBMITTED`. That is precisely the workflow/domain divergence the INTEG-01 fix exists to prevent, reintroduced for malformed ids. The guard is also the wrong shape: `Number('')` and `Number('   ')` are `0` (finite), so those "non-numeric" ids pass the guard, call `onBillApproved(0, …)`, and fail with the misleading error "Bill cannot be approved (not found or not in SUBMITTED state)"; `Number('5.5')` passes a non-integer to an `sql.Int` parameter. (`customerBill.test.ts:59-65,91-97` locks the silent-no-op behavior in, so the tests need updating together with this fix.)
**Fix:**
```typescript
const billId = Number(objectId);
if (!Number.isInteger(billId) || billId <= 0) {
  throw new Error(`CUSTOMER_BILL projector received invalid objectId '${objectId}'`);
}
```
Throwing makes the engine roll back the transition instead of committing a divergent state.

#### WR-03: `createBill` accepts CLAIM lines without a claim id or APPROVED check — produces APPROVED bills that can never be BILLED

**File:** `src/server/customerBills.ts:405-461` (line insert path 441-443, 337-363)
**Severity:** WARNING
**Issue:** `addLinesFromClaims` enforces claim existence + APPROVED status; `createBill` inserts `NewBillLine` rows verbatim with no `sourceKind` invariants. Via the public `POST /api/customer-bills` (whose zod schema marks `claimId` optional), a caller can create a bill containing (a) a `CLAIM` line with `claimId: null`, or (b) a `CLAIM` line referencing a non-existent/REJECTED claim with an arbitrary `unitPrice`. Case (a) is a dead end: once the bill is APPROVED, `markBillBilled` throws `CLAIM line ${id} is missing a claim id` **inside** the transaction (line 704-706) and rolls back every time — and no line-removal API exists, so the bill is permanently stuck in APPROVED. Case (b) bypasses the double-billing guard entirely and lands in `failed[]` at billing time with the amount already baked into the bill total.
**Fix:** In `createBill` (and `insertLine` callers generally), validate per line: `CLAIM` ⇒ `claimId` required and the claim exists in `APPROVED` status (reusing the CR-01 locked check); `CHARGE` ⇒ `chargeId` required. Reject otherwise with a clear error. Tighten the route schema with a zod `superRefine` as defence-in-depth.

#### WR-04: `listBills` passes unvalidated strings to `new Date()` — invalid filters become a 500 instead of a 400

**File:** `src/server/customerBills.ts:258-265`
**Severity:** WARNING
**Issue:** `filters.from`/`filters.to` come straight from `GET /api/customer-bills` query params with no validation (the route validates `status` against a whitelist but passes `from`/`to` raw). `new Date('garbage')` yields `Invalid Date`; feeding it to `sql.DateTime2` makes the driver throw, surfacing as a generic 500. AGENTS.md requires input validation at the boundary; neither layer does it for these two fields.
**Fix:**
```typescript
if (filters.from) {
  const from = new Date(filters.from);
  if (Number.isNaN(from.getTime())) throw new Error('Invalid "from" date filter');
  conditions.push('created_at >= @from');
  req.input('from', sql.DateTime2, from);
}
```
(Same for `to`.) Or validate with zod (`z.coerce.date()`) in the route.

#### WR-05: engine.test.ts never asserts that the projector receives a transaction-bound request — the phase's core INTEG-01 property is untested at the engine layer

**File:** `src/server/workflow/engine.test.ts:145-158,349-369`
**Severity:** WARNING
**Issue:** The suite asserts `onReject`/`onApprove` were *called* and that commit/rollback ordering is right, but never inspects the `ProjectionContext` the engine builds. A regression where `decide()` passed `pool.request()` (the exact pre-fix bug) instead of `new sql.Request(tx)` would still turn every test green — the projector unit test only proves forwarding *from* `ctx`, not that `ctx.request` is tx-bound. The chain has a hole exactly at the seam this phase fixed. The engine tests also never assert `reason`/`actorUserId` propagation into the ctx.
**Fix:** In the reject test:
```typescript
const rejectCtx = onReject.mock.calls[0][1];
expect(sqlMock.Request).toHaveBeenCalledWith(fakeTx);
expect(sqlMock.Request.mock.results.map((r) => r.value)).toContain(rejectCtx.request);
expect(rejectCtx).toMatchObject({ actorUserId: 1 });
```
(Requires `makeChain()` results to be capturable — return them from the mocked constructor as it already does.)

### Info

#### IN-01: Stale `WorkflowObjectType` cast and comment on `BILL_OBJECT_TYPE`

**File:** `src/server/customerBills.ts:30-36`
**Issue:** The comment says the union "does not yet include 'CUSTOMER_BILL' — that edit lands with the integration agent". It has landed: `workflow/types.ts:14` includes `'CUSTOMER_BILL'` and `projections/index.ts:49` registers the projector. The `as WorkflowObjectType` cast and the four-line justification are dead.
**Fix:** `const BILL_OBJECT_TYPE: WorkflowObjectType = 'CUSTOMER_BILL';` and delete the comment.

#### IN-02: Duplicate atomicity test adds no protection despite claiming to guard against false greens

**File:** `src/server/workflow/engine.test.ts:371-387`
**Issue:** The second test is assertion-for-assertion identical to the first (349-369); the comment says it "proves the real test above is not vacuously true", but running the same assertions twice cannot detect a vacuous harness — both would pass or fail together. Misleading dead weight.
**Fix:** Delete it, or make it a genuine inverse check: assert `fakeTx.commit` **is** called when the projector resolves (already covered by the terminal-approve test — so deletion is fine).

#### IN-03: `ctx.actorUserId ?? 0` is dead code that would misattribute approvals if ever live

**File:** `src/server/workflow/projections/customerBill.ts:31,44`
**Issue:** `ProjectionContext.actorUserId` is a required `number` (`projections/index.ts:26`), so `?? 0` never fires; if the type ever loosened, writing `approved_by_user_id = 0` would silently misattribute a financial approval (and likely violate an FK).
**Fix:** Drop `?? 0`; if defensiveness is wanted, throw on a missing actor instead of defaulting.

#### IN-04: Delegate tests don't pin the principal passed to `getActiveDelegateUserId`

**File:** `src/server/workflow/assignment.test.ts:81-86,100-105`
**Issue:** The rule-2b and rule-3 delegate tests stub `getActiveDelegateUserId` with `mockResolvedValueOnce(…)` but never assert it was called with the correct principal (42 / 5). An implementation that looked up the wrong principal could still return the stubbed value and pass.
**Fix:** Add `expect(repo.getActiveDelegateUserId).toHaveBeenCalledWith(42);` (and `…With(5)` in the PERSON test).

#### IN-05: Approve/reject paths never assert the audit action is recorded

**File:** `src/server/workflow/engine.test.ts:130-220`
**Issue:** Only the cancel test asserts `insertAction` (with `action: 'CANCEL'`). The approve/reject tests leave the `APPROVE`/`REJECT` audit-trail write unlocked — dropping `repo.insertAction` from `decide()` would pass the suite.
**Fix:** Add `expect(repo.insertAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'APPROVE', actorUserId: 1 }), expect.anything());` to the terminal-approve test (and the REJECT equivalent).

## Convention Findings (advisory — never blocking)

*Emitted by the shared convention rule packs (`gsd-tools.cjs verify conventions`), deduplicated.*

#### CV-01: Catch block flagged as swallowing

**File:** `src/server/customerBills.ts:579`
**Deviation:** catch block swallows the error (no rethrow).
**Convention:** architectural-split: error handling — swallowed catches hide failures.
**Suggested fix:** rethrow, wrap (`throw new Error(…, { cause })`), or log-and-handle deliberately.
**Reviewer note:** this catch does `console.error` and implements the documented fire-and-forget `startInstance` hook contract (AGENTS.md permits logged fire-and-forget). Advisory only; no action strictly required — but see WR-01/WR-03 discussion of stuck states for why a recovery path for SUBMITTED-bills-without-instances would be worth designing.

#### CV-02: PascalCase local identifier `TransactionImpl`

**File:** `src/server/workflow/engine.test.ts:38` (repeated at line 118)
**Deviation:** identifier casing is Pascal (`TransactionImpl`).
**Convention:** identifier-casing should be camel.
**Suggested fix:** rename to `transactionImpl` (named function expressions used purely so `new` works; camelCase is fine).

#### CV-03: PascalCase local identifier `RequestImpl`

**File:** `src/server/workflow/engine.test.ts:41` (repeated at line 121)
**Deviation:** identifier casing is Pascal (`RequestImpl`).
**Convention:** identifier-casing should be camel.
**Suggested fix:** rename to `requestImpl`.

---

## Verification Evidence

- `npx vitest run` on the three test files: **3 files, 35 tests, all passed** (146ms).
- Cross-referenced (read, not modified): `workflow/engine.ts`, `workflow/assignment.ts`, `workflow/projections/index.ts`, `workflow/projections/quotation.ts`, `workflow/types.ts`, `server/money.ts`, `server/customerClaims.ts` (status lifecycle), `scripts/seed-customer-bill-workflow.ts`, `api/customer-bills/route.ts`, `api/customer-bills/[id]/lines/route.ts`.
- Confirmed sound (checked, no finding): fresh `sql.Request(tx)` per projector hook (no parameter collisions); money math consistent between `createBill`/`recomputeBillTotals` via `money.ts` rounding; all SQL in scope is parameterized; `markBillBilled` post-commit promotion loop isolates per-claim failures and logs them per the no-silent-swallow rule; `startInstance` unique-violation recovery (2601/2627) matches `isUniqueViolation`.

---

_Reviewed: 2026-07-12T08:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
