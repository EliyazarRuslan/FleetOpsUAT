# Codebase Concerns

**Analysis Date:** 2026-07-12

## Tech Debt

### Workflow engine covers 4 of ~10+ approval-bearing business processes

- Issue: `WorkflowObjectType` (`src/server/workflow/types.ts:10-14`) only enumerates `QUOTATION`, `DETAILING_REOPEN`, `USER_REGISTRATION`, `CUSTOMER_BILL`. `scripts/seed-workflow-processes.ts` seeds only `GB_QUOTA` (QUOTATION), `GB_REOPEN` (DETAILING_REOPEN), and a dormant `GB_SELFREG` (USER_REGISTRATION, `enabled=0`). `scripts/seed-customer-bill-workflow.ts` adds CUSTOMER_BILL separately.
- Files: `src/server/workflow/types.ts`, `scripts/seed-workflow-processes.ts`, `scripts/seed-customer-bill-workflow.ts`, `src/server/workflow/projections/index.ts`
- Impact: Every other approval-bearing flow in the app (breakdown submissions, mobile/runner claim submissions, incentive payouts, customer claims, accident records) implements its own bespoke approve/reject endpoint with inline SQL and a locally-declared allowed-roles array. None of these get: a single audit trail (`fc_workflow_actions`), delegation, reassignment, or the `/my-approvals` unified inbox.
- Fix approach: Either (a) extend `WorkflowObjectType` and add projectors for `BREAKDOWN_SUBMISSION`, `RUNNER_SUBMISSION` (claim/mileage), `INCENTIVE`, `CUSTOMER_CLAIM` and migrate the ad-hoc routes onto the engine using the same "engine instance exists → engine path, else legacy" pattern already proven for quotations; or (b) explicitly document these as permanently out-of-scope for the engine and harden their standalone RBAC/audit instead. Currently neither decision is recorded — the gap is implicit.

### Duplicated hardcoded approver-role lists outside the engine

- Issue: `APPROVER_ROLES = ['super_admin', 'branch_manager', 'finance']` is copy-pasted verbatim in `src/app/api/runner/breakdown-submissions/[id]/approve/route.ts` and `src/app/api/runner/submissions/[id]/approve/route.ts` (and again in the paired `reject/route.ts` files). `src/app/api/incentive-ledger/[id]/reject|approve/route.ts` and `src/app/api/customer-claims/[id]/approve|reject/route.ts` each define their own `MUTATE_ROLES`/`CRUD_ROLES` constants with slightly different role sets.
- Files: `src/app/api/runner/breakdown-submissions/[id]/approve/route.ts`, `src/app/api/runner/breakdown-submissions/[id]/reject/route.ts`, `src/app/api/runner/submissions/[id]/approve/route.ts`, `src/app/api/runner/submissions/[id]/reject/route.ts`, `src/app/api/incentive-ledger/[id]/approve/route.ts`, `src/app/api/incentive-ledger/[id]/reject/route.ts`, `src/app/api/customer-claims/[id]/approve/route.ts`, `src/app/api/customer-claims/[id]/reject/route.ts`
- Impact: A role-policy change (e.g. adding `finance_manager` as an approver) requires editing N files by hand; a missed file silently keeps the old policy. There is no single source of truth for "who can approve X" outside the workflow engine's `fc_workflow_steps.assignee_ref`.
- Fix approach: Extract a shared `APPROVAL_ROLES` map per domain object into one module (e.g. `src/server/approvalPolicy.ts`) consumed by all these routes, as an interim step before/instead of full engine migration.

### Dual code path (engine + legacy inline) for QUOTATION approvals

- Issue: `src/app/api/workshop/quotations/[qid]/approve/route.ts` and the paired `reject/route.ts` branch on `engine.getInstanceForObject('QUOTATION', qid)`: if an instance exists, use the engine; if not (quotations created before the engine migration, or created without an instance for any reason), fall through to ~40 lines of inline `UPDATE quotations ...` + separate `db.workshopJob.update(...)` Prisma call.
- Files: `src/app/api/workshop/quotations/[qid]/approve/route.ts:37-101`, `src/app/api/workshop/quotations/[qid]/reject/route.ts`
- Impact: Two independently-maintained implementations of the same business rule must be kept in sync; the legacy path's own comment admits a partial-failure risk: "the quotation row is already APPROVED at this point — if this sync fails we return 500 with partial state... Acceptable tradeoff for now" (line 93-95). Bug fixes applied to the engine projector (`src/server/workflow/projections/quotation.ts`) are easy to forget applying to the legacy branch and vice versa.
- Fix approach: Backfill `fc_workflow_instances` for any remaining engine-less PENDING quotations (memory notes 3 rows with NULL `created_by` were deliberately skipped), then delete the legacy branch entirely.

### `fc_quotation_approvers` and `quotations.assigned_approver` kept for fallback, not retired

- Issue: `fc_quotation_approvers` is still read by `canDecideQuotation` (`src/server/workshopQuotations.ts`) for the legacy path even though the engine's `fc_workflow_groups`/`fc_workflow_group_members` (group `QUOTATION_APPROVERS`) is the new source of truth.
- Files: `src/server/workshopQuotations.ts`, `src/server/workflow/repository.ts` (`listGroupMemberIds`)
- Impact: Two overlapping approver-pool concepts must be kept consistent by hand; a user added to the workflow group but not `fc_quotation_approvers` (or vice versa) behaves inconsistently depending on which code path a given quotation takes.
- Fix approach: Tracked already in memory as a deferred cleanup ("Migrate fully + retire `quotations.assigned_approver` in a later cleanup") — worth scheduling once the legacy branch above is removed.

### `fc_workflow_group_members.user_id` has no foreign key to `users`

- Issue: `scripts/migrate-workflow-engine.ts` documents `user_id refs users.id, NO FK`.
- Files: `scripts/migrate-workflow-engine.ts`
- Impact: A deleted or renumbered user leaves an orphaned group-membership row; `listGroupMemberIds` will silently include a dangling id that resolves to nothing (or a different reused id) in `canActOnInstance`/`resolveStepActors`, either shrinking the effective approver pool without warning or in a worst case granting approval rights to a reused user id.
- Fix approach: Add the FK if the `users` table's referential model allows it, or add a periodic reconciliation query/report that flags orphaned `fc_workflow_group_members` rows.

### Widespread `useState`-pile forms flagged for `useReducer` refactor (self-documented, not yet done)

- Issue: 21 files carry a `// TODO: refactor to useReducer` comment (react-doctor convention), covering pages with 5-21 co-located `useState` calls handling mixed form/filter/modal concerns.
- Files (representative): `src/app/(dashboard)/command-center/page.tsx` (15 useState), `src/app/(dashboard)/recoveries/page.tsx` (15), `src/components/runner/ClaimForm.tsx` (21), `src/app/(dashboard)/quotations/page.tsx` (10), `src/app/(dashboard)/workshop/page.tsx` (8), `src/app/(dashboard)/inspections/page.tsx` (8), `src/app/(dashboard)/bookings/page.tsx` (8), `src/components/incentives/RunnerClaimsTab.tsx` (8), `src/components/incentives/BreakdownClaimsTab.tsx` (8)
- Impact: These components are harder to reason about and more prone to stale-state bugs (independent `useState` updates that should be atomic) but are functioning and intentionally deferred (per `fleetops-pending-items` memory: "documented-intentional" as of the 2026-07-12 react-doctor 85 baseline).
- Fix approach: Opportunistic — refactor when touching a file for unrelated feature work, per the file's own TODO. `src/components/runner/ClaimForm.tsx` is explicitly noted as skipped ("refactor delta > 50 lines").

### `daily-planner` uses a hardcoded manpower placeholder

- Issue: `projected: 14, // TODO: read from Manpower import` — a fixed constant stands in for a real data source.
- Files: `src/app/api/daily-planner/route.ts:208`
- Impact: Daily planner capacity projections are wrong for any team whose actual manpower differs from 14; silently wrong numbers rather than an error.
- Fix approach: Wire to the actual Manpower import table/source once available.

## Known Bugs

### Vehicle-master drift between `vehicles` (Prisma) and `fc_fleet_listing` (raw MSSQL)

- Symptoms: Command Center / Traffic / Workshop / Breakdowns (which read `vehicles`) can show different `cce_owner`/`customer_name`/`model`/`backup_cce` than the Fleet Listing page / Replacement Pool (which read `fc_fleet_listing`) for the same vehicle.
- Files: `src/app/api/fleet/route.ts` (PATCH), `src/app/api/fleet/cce-assignment/route.ts` (PATCH) — the two paths with a fixed cascade; any other write path to a shared field is a latent instance of this bug if it forgets the second `UPDATE vehicles ...`.
- Trigger: Any write to a shared vehicle field that doesn't cascade to both tables (per project memory, only the two files above are confirmed fixed since commit `f7aa7f8`).
- Workaround: None generalized; `AGENTS.md` marks the dual-master cascade as protected — any new write path touching a shared field must be manually audited against `docs/fleet-cascade-map.md`.

### Replacement-pool status vs `vehicle_statuses` are separate stores (documented low-priority bug)

- Symptoms: A vehicle's replacement-pool status and its `vehicle_statuses` record can disagree.
- Files: replacement pool logic under `src/server/replacements/` (see `chain.ts`), `vehicle_statuses` writes via `changeVehicleStatus()`.
- Trigger: Any status change made through one store without an equivalent update to the other.
- Workaround: Accepted as a known, low-priority inconsistency per project memory (`vehicle-data-consistency`, "BUG 4").

### `pick_up_by` / `job_pic` are free-text, not FK-backed

- Symptoms: Renaming a salesperson/CCE does not update historical `pick_up_by`/`job_pic` values on past jobs.
- Files: booking/job tables referencing these free-text fields (see `src/app/api/salespersons/[id]/route.ts` for the rename cascade that does NOT reach these fields).
- Trigger: Renaming a person after jobs referencing them by free-text name already exist.
- Workaround: Accepted as an intentional per-job snapshot per project memory ("BUG 7") — not treated as a defect to fix.

## Security Considerations

### Approval authorization is fragmented across ad-hoc role arrays

- Risk: Because breakdown/runner/incentive/claims approvals each hardcode their own role list (see Tech Debt above) instead of going through the workflow engine's `canActOnInstance` (which centralizes the `super_admin` bypass + PERSON/ROLE/GROUP + delegate resolution rules), a future edit to one file can silently diverge from the others, widening or narrowing who can approve financial/operational actions without anyone noticing in review.
- Files: `src/app/api/runner/breakdown-submissions/[id]/approve/route.ts`, `src/app/api/runner/submissions/[id]/approve/route.ts`, `src/app/api/incentive-ledger/[id]/*/route.ts`, `src/app/api/customer-claims/[id]/*/route.ts`
- Current mitigation: Each route does perform a role check before mutating (no route is unauthenticated), and all use parameterized queries.
- Recommendations: Centralize the role lists (see Tech Debt fix) and/or migrate these object types onto the workflow engine so authorization logic lives in one audited place (`src/server/workflow/assignment.ts`).

### `fc_field_permissions` is nearly empty — RBAC deny-by-default currently blocks most roles from a real feature

- Risk: `AGENTS.md` states RBAC is deny-by-default via `fc_field_permissions` (`role::module::field`), with `super_admin` bypassing. Per project memory (2026-07-12), `fc_field_permissions` has only 1 row, meaning every non-`super_admin` role (ccr×20, branch_manager, customer_service, srt) is currently blocked from a Command Center "promote" action pending a seed of `detailing::timeSlot` + `jobDate` rows.
- Files: RBAC checks reading `fc_field_permissions` (Command Center promote flow); seed script not yet written per memory.
- Current mitigation: Deny-by-default means the failure mode is "feature unavailable," not "unauthorized access" — safe but functionally broken for affected roles until the seed lands.
- Recommendations: Track as a functional gap, not just tech debt — confirm with the user which roles should get `detailing::timeSlot`/`jobDate` promote rights, then write the idempotent seed (already flagged in `fleetops-pending-items` memory).

### `USER_REGISTRATION` workflow process is seeded but dormant while SSO auto-activates users

- Risk: `GB_SELFREG` (`enabled=0`) plus `userRegistrationProjector` exist and work, but the live registration path (SSO auto-activation) bypasses them entirely. If someone flips `enabled=1` without also disabling the SSO auto-active path, two different activation mechanisms could race or double-activate a user.
- Files: `src/server/workflow/projections/userRegistration.ts`, `scripts/seed-workflow-processes.ts` (GB_SELFREG definition), SSO auto-activation path (auth/login flow, not in `src/server/workflow/`)
- Current mitigation: Dormant by design (`enabled=0`); no current risk while it stays disabled.
- Recommendations: Before ever enabling `GB_SELFREG`, explicitly gate/replace the SSO auto-active branch so there is exactly one activation path.

## Performance Bottlenecks

### `listPendingForUser` is an N+1 permission-resolution loop, polled every 30s

- Problem: `GET /api/workflow/my-approvals` and the mobile equivalent (`src/app/api/mobile/workflow/my-approvals/route.ts`) call `engine.listPendingForUser`, which first loads **every** open (`status='pending'`) instance across **all** object types via `repo.listOpenInstances()` (no filter, no pagination, no per-user narrowing at the SQL level — `src/server/workflow/repository.ts:765-783`), then loops over every instance calling `canActOnInstance` (`src/server/workflow/engine.ts:451-488`). Steps are cached per `(processId, stepKey)`, but each `canActOnInstance` call still hits `getActiveDelegateUserId`/`listGroupMemberIds`/`getPrincipalsForDelegate` freshly per instance — none of that is cached across the loop.
- Files: `src/server/workflow/engine.ts:451-488`, `src/server/workflow/repository.ts:765-783`, `src/app/(dashboard)/my-approvals/page.tsx:91` (`refetchInterval: 30_000`)
- Cause: The engine resolves "can this user act on this instance" one row at a time instead of pushing the user/role/group/delegate filter into the SQL query that fetches open instances.
- Improvement path: Push a single SQL query that joins `fc_workflow_instances` → `fc_workflow_steps` → (assignee resolution) filtered to the requesting user's roles/groups/delegate chain, or at minimum cache group-membership and delegate lookups per request instead of per instance. Documented in project memory as a deferred MEDIUM-priority review item, not yet actioned. Cost scales linearly with total open instances across the whole system (not just the requesting user's queue), so it will degrade as adoption of the engine grows to more object types.

### No SLA timers, escalation, or reminder mechanism anywhere in the workflow engine

- Problem: An approval instance can sit in `pending` indefinitely with no automatic escalation to a backup approver, no reminder notification, and no visibility into how long it has been waiting beyond the raw `created_at` timestamp shown in the UI.
- Files: `src/server/workflow/engine.ts`, `src/server/workflow/repository.ts`, `src/server/workflow/types.ts` — no `dueAt`/`slaMinutes`/`escalatedAt` concept exists in `WorkflowStep`/`WorkflowInstance`; no cron/scheduled job references SLA breach anywhere in `src/server/workflow/`.
- Cause: Deliberately out of scope for the initial (Wave-1) build — the engine's docstring positions it as Maximo-inspired process/step/instance/action machinery only.
- Improvement path: If business need arises, add `sla_minutes` to `fc_workflow_steps`, a scheduled check (cron or on-read lazy check) that flags/escalates overdue instances, and a notification hook (see next item) fired on breach.

### No notification integration for workflow — approvers must poll

- Problem: The app already has a working Socket.IO server used for other real-time features (mobile assignment check-ins, runner submission events — see `src/server/socket.ts`), but `startInstance`/`approve`/`reject`/`reassign` in `src/server/workflow/engine.ts` never emit a socket event or trigger an email/push notification. Approvers only learn about new pending items when the `/my-approvals` page's `refetchInterval: 30_000` polls, or when they happen to open the page.
- Files: `src/server/workflow/engine.ts` (no `io.emit`/notification call anywhere), `src/server/socket.ts` (infra exists but unused by workflow)
- Cause: Not built in Wave-1.
- Improvement path: Emit a socket event (or write a notification row, if one exists elsewhere in the app) from `startInstance` (new item assigned) and `reassign` (ownership changed) so the approval inbox can update live and/or trigger a toast/badge instead of relying on the 30s poll.

### `fc_workflow_actions` and `fc_workflow_instances` open-ended growth with no archival

- Problem: Every START/APPROVE/REJECT/REASSIGN/CANCEL is appended to `fc_workflow_actions` forever; `listActionsByInstance` and `listOpenInstances` have no date-range or row-count guard.
- Files: `src/server/workflow/repository.ts` (`listActionsByInstance`, `listOpenInstances`)
- Cause: No retention/archival policy defined yet — reasonable at current volume (4 seeded object types, Wave-1 scale).
- Improvement path: Revisit once the engine covers more object types (breakdowns/claims/incentives would add much higher instance volume); add pagination to `listActionsByInstance` and an index-backed date filter if history views become slow.

## Fragile Areas

### CUSTOMER_BILL projector breaks the engine's "one transaction" invariant

- Files: `src/server/workflow/projections/customerBill.ts`, `src/server/customerBills.ts:588-632` (`onBillApproved`, `onBillRejected`)
- Why fragile: The module-level docstring for every other projector states "All mutations run inside the engine transaction via `ctx.request`" and `src/server/workflow/projections/index.ts` documents projectors as running "inside the engine's transaction... so they commit atomically." The CUSTOMER_BILL projector is the one exception: `onBillApproved`/`onBillRejected` call `getPool()` and open their **own** pooled connection/request rather than using `ctx.request` (which is bound to the engine's `sql.Transaction`). This is called from `engine.ts`'s `decide()` *before* `tx.commit()`. If the bill update succeeds but a later step in the same `decide()` call throws (e.g. `insertAction`, or the transaction's own `tx.commit()` fails for an infrastructure reason), the engine transaction rolls back — the workflow instance reverts to `pending` and no action is recorded — while `fc_customer_bills.status` has already durably committed as `APPROVED`/`REJECTED` on the separate connection. This produces a bill whose domain status is final but whose workflow instance still says "pending," an inconsistent state the UI/API do not defend against.
- Safe modification: Do not add more logic between the `onApprove`/`onReject` call and `tx.commit()` in `engine.ts`'s `decide()` without first fixing this — the risk window grows with more code in between. The proper fix is to have `onBillApproved`/`onBillRejected` accept a `sql.Request` (bound to the passed-in transaction, i.e. `ctx.request`) the way `quotation.ts`/`detailingReopen.ts`/`userRegistration.ts` already do, rather than opening a second connection.
- Test coverage: No test exercises this failure mode (see Test Coverage Gaps below).

### The workflow engine has zero automated test coverage

- Files: `src/server/workflow/engine.ts`, `src/server/workflow/repository.ts`, `src/server/workflow/assignment.ts`, `src/server/workflow/projections/*.ts` — no `*.test.ts` file exists anywhere under `src/server/workflow/`.
- Why fragile: This is the shared approval substrate for four object types (soon more, per the Tech Debt gap above) with non-trivial concurrency handling (`UPDLOCK` inside explicit `sql.Transaction`s, a unique-violation race-recovery branch in `startInstance`), permission resolution (`canActOnInstance`'s five-rule precedence), and delegation. None of this is covered by unit or integration tests; correctness currently depends entirely on manual QA and code review.
- Safe modification: Any change to `decide()`, `canActOnInstance`, or a projector should be manually traced through every existing call site (`src/app/api/workflow/instances/[id]/approve/route.ts`, the quotation/reopen/bill routes, the mobile equivalents) since there is no test suite to catch a regression.
- Test coverage: 0% for `src/server/workflow/`. Highest-priority gap in the whole test suite given the engine's blast radius (money-bearing CUSTOMER_BILL and QUOTATION approvals flow through it).

### Legacy quotation approve/reject inline SQL duplicates the projector's business rule

- Files: `src/app/api/workshop/quotations/[qid]/approve/route.ts:70-101`, `src/app/api/workshop/quotations/[qid]/reject/route.ts`, `src/server/workflow/projections/quotation.ts`
- Why fragile: The `WHERE ... AND status = 'PENDING'` guard, the `workshop_jobs` sync, and the exact column set touched must independently match between the projector and the legacy inline branch. A future column addition to quotations (e.g. an approval note field) that's added to the projector but forgotten in the legacy branch (or vice versa) creates divergent behavior depending on whether a given quotation happens to have an engine instance.
- Safe modification: Treat `src/server/workflow/projections/quotation.ts` as the source of truth; any change there must be manually mirrored into the legacy route until it is deleted (see Tech Debt fix above).
- Test coverage: No test file exercises either path (`src/app/api/workshop/quotations/[qid]/approve/route.ts` has no corresponding `.test.ts`).

### `getUserFromRequest`-based ad-hoc auth checks vs. `requireRole`/engine `canActOnInstance` — three different authorization idioms in play

- Files: `src/app/api/runner/breakdown-submissions/[id]/approve/route.ts` (manual `if (!APPROVER_ROLES.includes(user.role))`), `src/app/api/incentive-ledger/[id]/reject/route.ts` (`requireRole` throwing `AuthError`), `src/server/workflow/engine.ts`/`assignment.ts` (`canActOnInstance`, roles-array based, delegate-aware)
- Why fragile: Three distinct authorization patterns coexist in the same "approve a pending thing" problem space, with different error-handling conventions (manual 401/403 JSON vs. thrown `AuthError` vs. an `ApiResponse.error` string mapped via `engineErrorStatus`). A reviewer or new contributor has to learn all three to safely add a new approval endpoint, and it's easy to pick the wrong one (e.g. reintroducing a hardcoded role array instead of reusing `requireRole` or the engine).
- Safe modification: Prefer `requireRole` for any new single-role-gate endpoint; prefer the workflow engine for anything that needs an audit trail, delegation, or multi-step approval.
- Test coverage: Partial — some routes have `.test.ts` siblings (e.g. `src/app/api/runner/[token]/submit-breakdown/route.test.ts`), but the approve/reject endpoints reviewed here do not.

## Scaling Limits

### `listOpenInstances()` has no pagination or object-type filter

- Current capacity: Fine at current adoption (4 object types, Wave-1 volumes: quotations, detailing reopens, customer bills).
- Limit: Once breakdown submissions, runner claims, incentives, and/or customer claims are migrated onto the engine (see Tech Debt gap), total open-instance volume could grow by an order of magnitude; every `/my-approvals` poll (every 30s, per active approver session) re-scans the full open-instance table and re-resolves permissions per row.
- Scaling path: Add a SQL-level filter for the requesting user's roles/groups/delegate chain (see Performance section) before broadening the engine's object-type coverage.

## Dependencies at Risk

Not assessed in depth for this pass (tech-focus mapping covers package inventory); no dependency-specific breakage was observed during this concerns review. Flag: the workflow engine's transaction handling is hand-rolled directly against the `mssql` package's `sql.Transaction`/`sql.Request` API rather than an ORM-managed transaction — any future migration of the connection layer (e.g. onto Prisma for raw tables) would need to reimplement the `UPDLOCK` + explicit transaction pattern used throughout `src/server/workflow/engine.ts` and `repository.ts`.

## Missing Critical Features

### No escalation/delegation-aware SLA enforcement (see Performance section for detail)

- Problem: Delegation exists (`fc_workflow_delegates`, `setDelegate`/`clearDelegate`) but is purely opt-in and manual (a user sets an out-of-office delegate themselves) — there is no automatic escalation if an approver neither acts nor sets a delegate within a time window.
- Blocks: Any business requirement for "if not approved within N hours, escalate to the approver's manager" is currently unimplementable without engine changes.

### No notification/reminder integration (see Performance section for detail)

- Problem: Covered above — approvers rely on manual polling of `/my-approvals`.
- Blocks: Timely approvals for anything routed through the engine; worsens as more object types (and therefore approval volume) are migrated onto it.

## Test Coverage Gaps

### Workflow engine core (`src/server/workflow/`) — 0% coverage

- What's not tested: Transition logic (`decide`/`approve`/`reject`/`cancel`), the unique-violation race-recovery branch in `startInstance`, `canActOnInstance`'s five-rule precedence (super_admin bypass, pinned assignee, PERSON, ROLE, GROUP + delegate expansion), all four projectors, `listPendingForUser`'s permission-resolution loop.
- Files: `src/server/workflow/engine.ts`, `src/server/workflow/repository.ts`, `src/server/workflow/assignment.ts`, `src/server/workflow/projections/*.ts`
- Risk: A regression in permission resolution could silently grant or deny approval rights incorrectly; a regression in the transition graph could leave an instance stuck or double-terminal without any test catching it before production.
- Priority: High — this is the shared substrate for money-bearing (CUSTOMER_BILL, QUOTATION) and operational (DETAILING_REOPEN) approvals.

### Legacy quotation approve/reject inline fallback — untested

- What's not tested: `src/app/api/workshop/quotations/[qid]/approve/route.ts`'s legacy branch (lines 57-101) and the paired reject route.
- Files: `src/app/api/workshop/quotations/[qid]/approve/route.ts`, `src/app/api/workshop/quotations/[qid]/reject/route.ts`
- Risk: This is the code path most likely to be forgotten during maintenance (see Fragile Areas), and it is completely untested.
- Priority: Medium — low remaining traffic (only the 3 pre-engine PENDING quotations noted in memory), but the code stays live until explicitly retired.

### Non-engine approval endpoints (breakdown/runner/incentive/claims) — untested

- What's not tested: Role-gating and status-transition guards (`WHERE ... AND approval_status = 'PENDING'`) in `src/app/api/runner/breakdown-submissions/[id]/approve|reject/route.ts`, `src/app/api/runner/submissions/[id]/approve|reject/route.ts`, `src/app/api/incentive-ledger/[id]/approve|reject/route.ts`, `src/app/api/customer-claims/[id]/approve|reject/route.ts`.
- Files: as listed above.
- Risk: These are exactly the endpoints most likely to drift from each other (duplicated role arrays, no shared test harness to assert consistent behavior).
- Priority: Medium-High — approval endpoints gating financial (incentive payout, customer claim) and operational (breakdown) state changes with no regression safety net.

---

*Concerns audit: 2026-07-12*
