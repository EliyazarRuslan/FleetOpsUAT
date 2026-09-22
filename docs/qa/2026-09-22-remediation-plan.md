# FleetOps QA remediation

The user approved fixing the 18 findings in `2026-09-22-deep-code-review.md` while retaining React Doctor 100/100. Preserve public workflows, SGD decimal amounts, projector-based approvals, dual-master status integration, and offline idempotency. No commits, deployments, live migrations, or live data corrections.

## Implementation and verification

- [x] Security (findings 1–5): verify image contents and attachment ownership/metadata; serve safe types; share desktop financial authorization with mobile; refresh current account authority; preserve suspension at all login bridges; synchronize password changes. Write denied/allowed and stale-session regression tests first. Own server auth, runner/photo routes, mobile finance routes, and their tests.
- [x] Billing (6–9): share locked source eligibility validation between creation/attachment; serialize bill edits; project terminal workflow outcomes only; make failed startup recoverable without losing approval integrity. Add source duplication, amount/customer mismatch, edit/status serialization and failed-start retry tests. Own billing/projector files and their tests.
- [x] Offline (10–11): owner-bound queue and service-worker replay, safe legacy-item handling, owner-bound retry/listing, retained business conflicts. Preserve unsent work across logout and prevent cross-user token replay. Convert audit evidence into desired-behavior tests. Own offline/client auth UI modules, public service worker and detailing page caller.
- [x] Operational submission/status/sync (12–18): resumable or atomic report effects; READY_RETURN transition; serialize vehicle-state validation; successful import checkpoint and periodic full reconciliation; preserve servicing fields; retain scheduler settings during outages; route events across processes. Add failure-injection/concurrency regressions before each implementation.
- [x] Review each group's behavior against the findings and inspect code quality. Fix issues found during integration.
- [x] Run full lint, nonincremental TypeScript, all Vitest suites, production build, React Doctor full and diff scans. Require score 100, with no rule-disable/config shortcuts to mask problems.
- [x] Document fixed findings, test evidence, and any remaining deployment or live-validation prerequisites.

Groups have disjoint file ownership; communicate before touching another group's files. Prior `docs/security/` evidence was preserved verbatim in `2026-09-22-prior-vapt-evidence.txt`; only assertions directly affected by the authorized authentication fixes were updated so the suite tests the corrected behavior. Unrelated observations remain recorded. Runtime/database mocking is required for tests; do not use live credentials or real mutation endpoints.
