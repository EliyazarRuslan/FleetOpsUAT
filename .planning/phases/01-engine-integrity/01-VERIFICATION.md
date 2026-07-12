---
phase: 01-engine-integrity
verified: 2026-07-12T16:05:00Z
status: passed
score: 5/5 must-haves verified
has_blocking_gaps: false
overrides_applied: 0
---

# Phase 1: Engine Integrity Verification Report

**Phase Goal:** The workflow engine's transactional guarantee is real (no corruption window) and covered by an automated test suite that would catch a regression before anything new is built on top of it
**Verified:** 2026-07-12T16:05:00Z
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | Approving/rejecting a customer bill mutates `fc_customer_bills` inside the same transaction as the workflow instance; engine rollback also reverts the bill status change (INTEG-01) | VERIFIED | `src/server/customerBills.ts:588-633` — `onBillApproved`/`onBillRejected` now take `request: sql.Request` as the last param and call `.input().query()` directly on it; no `getPool()` call remains in either function body (grep confirmed). `src/server/workflow/projections/customerBill.ts:31,44` forwards `ctx.request` as the trailing arg. `customerBill.test.ts` proves reference-identity forwarding (`.toBe(fakeRequest)`) — a fresh unrelated connection would fail this test. |
| 2 | `npm test` runs a suite covering `decide()` approve/reject/cancel transitions, incl. terminal-status and invalid-step handling, all green (INTEG-02) | VERIFIED | `src/server/workflow/engine.test.ts` (388 lines) — `describe('decide (approve/reject)')` (7 cases: terminal approve, terminal reject+projector, non-terminal approve, non-pending guard, missing-instance guard, missing-step guard, ASSIGNED_ELSEWHERE guard) + `describe('cancel')` (2 cases: happy path, non-pending guard). Ran independently: `npx vitest run` → 15/15 pass in this file. |
| 3 | Test suite proves `canActOnInstance`'s 5-rule precedence incl. delegate expansion, all green (INTEG-03) | VERIFIED | `src/server/workflow/assignment.test.ts` (147 lines, 14 tests) — read against `assignment.ts:66-100`'s actual branch order; every rule (super_admin, pinned assignee, PERSON, ROLE, GROUP) has a positive and negative case, plus single-hop delegate cases for rule 2b and rule 5, plus a default-deny fallthrough. Ran independently: 14/14 pass. |
| 4 | Test suite proves `startInstance` idempotency under a simulated concurrent unique-violation race, all green (INTEG-04) | VERIFIED | `engine.test.ts` `describe('startInstance idempotency & race')` — already-open short-circuit (asserts `insertInstance` never called), 2627 race recovery, 2601 race recovery, and a non-unique-error negative case. All green. |
| 5 | A simulated projector failure rolls back both the workflow instance state and the domain-table mutation in the same test, proving atomicity (INTEG-05) | VERIFIED (see WARNING below) | `engine.test.ts` `describe('atomicity (INTEG-05)')` — projector `onApprove` rejects; asserts `fakeTx.commit` never called, `fakeTx.rollback` called exactly once, `result.success === false`, using the same `fakeTx` object captured via `sql.Transaction.mockImplementation`. Confirmed by direct read of `engine.ts:256-282`: `ctx.request = new sql.Request(tx)` — the same `tx` that is committed/rolled back. Projector-boundary half independently locked by `customerBill.test.ts`'s reference-identity assertions. |

**Score:** 5/5 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `src/server/customerBills.ts` | `onBillApproved`/`onBillRejected` accept `request: sql.Request`, no second `getPool()` | VERIFIED | Confirmed signatures at lines 588, 613; grep for `getPool()` inside the two function bodies (588-633) returns none; SQL text and `rowsAffected[0] === 0 → throw` guards preserved verbatim. |
| `src/server/workflow/projections/customerBill.ts` | Forwards `ctx.request` to domain helpers | VERIFIED | Lines 31, 44 — `ctx.request` passed as trailing arg; log-then-rethrow `try/catch` intact. |
| `src/server/workflow/projections/customerBill.test.ts` | Regression test, ≥40 lines | VERIFIED | 99 lines, 6 test cases (forwarding+reference-identity ×2, rethrow-after-log ×2, no-op-on-non-numeric-id ×2). Independently run: 6/6 pass. |
| `src/server/workflow/engine.test.ts` | decide()/startInstance transactional suite, ≥120 lines | VERIFIED | 388 lines, 15 tests across 4 describe blocks. Independently run: 15/15 pass. `sql.Transaction`/`sql.Request` mocked as real constructors (function expressions, not arrow) — confirmed working (no `TypeError: not a constructor`). |
| `src/server/workflow/assignment.test.ts` | 5-rule precedence + delegate-expansion suite, ≥80 lines | VERIFIED | 147 lines, 14 tests. Independently run: 14/14 pass. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|-----|-----|--------|---------|
| `customerBill.ts` | `customerBills.ts onBillApproved`/`onBillRejected` | third/fourth arg `ctx.request` | WIRED | Grep-confirmed at lines 31, 44; test asserts reference identity, not just call-with. |
| `customerBills.ts onBillApproved`/`onBillRejected` | `fc_customer_bills` UPDATE | `request.input().query()` | WIRED | Confirmed at lines 593-602, 619-628 — chains directly off the injected `request` param. |
| `engine.test.ts` | `engine.ts decide()`/`startInstance` | `vi.mock('@/lib/db')` constructor mock of `sql.Transaction`/`sql.Request` | WIRED | Confirmed the mock intercepts real `new sql.Transaction(pool)`/`new sql.Request(tx)` calls; harness captures `fakeTx` per test and assertions read `fakeTx.commit`/`fakeTx.rollback` directly. |
| `assignment.test.ts` | `assignment.ts canActOnInstance` | `vi.mock('./repository')` | WIRED | Confirmed `getActiveDelegateUserId`/`getPrincipalsForDelegate`/`listGroupMemberIds` mocked at the module boundary; production `assignment.ts` logic untouched and exercised directly. |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| All 3 phase test files pass in isolation | `npx vitest run engine.test.ts assignment.test.ts customerBill.test.ts` | 3 files, 35 tests, all passed | PASS |
| Typecheck is clean | `npx tsc --noEmit` | exit 0, no errors | PASS |
| No `getPool()` remains inside the two fixed functions | `grep -A6 "export async function onBillApproved" customerBills.ts \| grep getPool` | no match | PASS |
| No debt markers (TBD/FIXME/XXX/TODO/HACK/PLACEHOLDER) in phase-touched files | `grep -nE "TBD\|FIXME\|XXX\|TODO\|HACK\|PLACEHOLDER"` across the 5 phase files | no matches | PASS |
| Cited commits exist | `git cat-file -t b8932d3 cb6cc76 19f6e05 aa51ca3 2f1fef6` | all resolve to `commit` | PASS |

Note: `npm run build` and the full `npm test` (176 passed / 1 skipped, 19 files) were reported by the executor's post-merge gate; this verification independently re-ran the 3 phase-specific test files and `tsc --noEmit` directly rather than re-running the entire suite (per spot-check constraints), and both corroborate the claimed green state for the files in scope.

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|---|---|---|---|---|
| INTEG-01 | 01-01 | GB_BILL projector mutations execute inside the engine transaction via `ctx.request` | SATISFIED | `customerBills.ts` + `customerBill.ts` + `customerBill.test.ts` (reference-identity proof) |
| INTEG-02 | 01-02 | Engine test suite covers `decide()` transitions | SATISFIED | `engine.test.ts` `decide`/`cancel` describes, 9 tests |
| INTEG-03 | 01-03 | Tests cover `canActOnInstance` 5-rule precedence + delegate expansion | SATISFIED | `assignment.test.ts`, 14 tests |
| INTEG-04 | 01-02 | Tests cover `startInstance` idempotency and unique-violation race recovery | SATISFIED | `engine.test.ts` `startInstance idempotency & race` describe, 4 tests |
| INTEG-05 | 01-01, 01-02 | Tests prove projector atomicity | SATISFIED | Projector-level: `customerBill.test.ts` reference-identity + rethrow. Engine-level: `engine.test.ts` atomicity describe (commit-never/rollback-once/success:false). See WR-05 note below for a narrower completeness gap. |

No orphaned requirements — REQUIREMENTS.md maps exactly INTEG-01 through INTEG-05 to Phase 1, and all five are claimed across the three plans' frontmatter.

**Documentation note (non-blocking):** `.planning/REQUIREMENTS.md`'s checkbox list and status table (lines 10-14, 71-75) still show all five INTEG requirements as unchecked / "Pending", even though `ROADMAP.md` marks Phase 1 complete and all three plans checked off. This is a doc-sync gap, not a code gap — recommend updating REQUIREMENTS.md's status table in a follow-up commit.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `src/server/customerBills.ts` | 504-537 | `addLinesFromClaims`'s UPDLOCK re-read checks claim `status = 'APPROVED'` but attachment never changes that status, so the same claim can be billed on two different bills (double-billing) | Critical (per code review, CR-01) — **out of this phase's scope**: this function was not touched by any 01-01/01-02/01-03 task; it is a pre-existing bug unrelated to the INTEG-01..05 requirements (workflow-engine transaction atomicity), not a regression introduced by this phase. Recommend a backlog item / dedicated follow-up phase; does not block Phase 1's stated goal. |
| `src/server/workflow/projections/customerBill.ts` | 13-19 | Header comment claims re-running the projector is "intentionally idempotent... a re-run is a no-op" — factually false; a second APPROVE would throw and roll back (WR-01) | Warning — pre-existing risk (single-approval-step process today masks it), not introduced by this phase's tasks; only the call-signature changed, not the wiring-on-`onApprove` decision. Recommend as follow-up. |
| `src/server/workflow/projections/customerBill.ts` | 27, 40 | Silent no-op on non-finite `objectId` lets the engine commit `approved` while the bill stays `SUBMITTED` (WR-02) | Warning — pre-existing guard shape, not modified by this phase (guard existed before Task 1; only the trailing `request` arg was added). Recommend follow-up fix + test update. |
| `src/server/workflow/engine.test.ts` | 145-158, 349-369 | No assertion connects the `sql.Request` instance passed as `ctx.request` to the specific `sql.Request(tx)` call for that transaction (WR-05) — the suite proves rollback/commit ordering but not "the projector's request came from this transaction" independently of the projector-boundary test | Warning — non-blocking for this phase's roadmap Success Criterion 5 (which is satisfied as literally stated), but is a genuine completeness gap relative to the phase's broader stated goal ("...covered by a test suite that would catch a regression"). A regression at the engine layer (`ctx.request = new sql.Request(pool)` instead of `new sql.Request(tx)`) would not be caught by this suite alone, though it would still be caught if it also broke the projector-forwarding contract tested in `customerBill.test.ts`. Recommend adding `expect(sqlMock.Request.mock.results.map(r => r.value)).toContain(ctx.request)`-style assertion per the review's suggested fix. |
| `src/server/workflow/engine.test.ts` | 371-387 | Duplicate atomicity test, assertion-for-assertion identical to the one above it, adds no additional protection (IN-02) | Info — cleanup opportunity, not a functional gap. |

No `TBD`/`FIXME`/`XXX` debt markers found in any of the 5 phase-touched files (gate check passed).

### Human Verification Required

None. This phase is pure backend/test-suite work (workflow engine transaction handling and its regression suite) with no UI, visual, or external-service-dependent behavior — every truth was verifiable by direct code inspection and by independently re-running the test files and `tsc --noEmit`.

### Gaps Summary

No blocking gaps. All five roadmap Success Criteria for Phase 1 are independently verified against the actual codebase (not just SUMMARY.md claims): the CUSTOMER_BILL projector now mutates its domain table through the engine's transaction-bound `sql.Request` (INTEG-01), and three new test files (`engine.test.ts`, `assignment.test.ts`, `customerBill.test.ts` — 35 tests total, independently re-run and confirmed green) lock `decide()`'s transition/guard behavior (INTEG-02), `canActOnInstance`'s 5-rule precedence (INTEG-03), `startInstance`'s race-recovery idempotency (INTEG-04), and projector-throw atomicity (INTEG-05).

Two non-blocking items are worth carrying forward, both already correctly identified by the phase's own code review (01-REVIEW.md) and neither invalidating the phase goal:

1. **WR-05** (test completeness): `engine.test.ts`'s atomicity test doesn't independently assert that `ctx.request` is the same object as the transaction's `sql.Request(tx)` — it proves rollback/commit ordering, but a regression that swapped in a non-tx-bound request at the engine layer specifically (as opposed to the projector layer, which IS locked) could theoretically slip past this file alone. The actual code today is correct (verified by direct read of `engine.ts:256-282`).
2. **CR-01** (pre-existing, out-of-scope critical bug): `addLinesFromClaims` in `customerBills.ts` has a claim double-billing hole unrelated to workflow-engine transaction atomicity. It was not introduced by this phase and is not covered by the INTEG-01..05 requirement set; flagged here for visibility and recommended as a follow-up backlog item / phase, not as a Phase 1 blocker.

---

_Verified: 2026-07-12T16:05:00Z_
_Verifier: Claude (gsd-verifier)_
