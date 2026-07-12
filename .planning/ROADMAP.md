# Roadmap: FleetOps Workflow Engine Hardening

## Overview

The engine core is solid but has a live transactional-integrity bug and zero test
coverage — that gets fixed first, before anything else is built on top of it. Then the
engine gains the operational layer it's missing (SLA/escalation, real-time notifications)
so it's actually attractive to migrate onto. With that foundation in place, the two
money-bearing bespoke approval flows (incentives, customer claims) move onto the engine
as its first multi-step processes, followed by the two operational flows (breakdowns,
runner submissions) that complete the unified My Approvals inbox. The milestone closes by
fixing the N+1 permission-resolution scan (before/with the ~10x instance-volume growth
migration created) and retiring the legacy quotation fallback that's no longer needed.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

- [x] **Phase 1: Engine Integrity** - Fix the GB_BILL transaction bug and build the engine test suite (completed 2026-07-12)
- [x] **Phase 2: SLA, Escalation & Notifications** - Overdue instances auto-escalate; approvers get real-time push (completed 2026-07-12)
- [ ] **Phase 3: Money-Bearing Workflows** - Incentives and customer claims migrate onto the engine as 2-step processes
- [ ] **Phase 4: Operational Workflows** - Breakdowns and runner submissions migrate onto the engine; unified inbox complete
- [ ] **Phase 5: Performance & Cleanup** - Fix the N+1 approval-list scan; retire the legacy quotation fallback

## Phase Details

### Phase 1: Engine Integrity
**Goal**: The workflow engine's transactional guarantee is real (no corruption window) and covered by an automated test suite that would catch a regression before anything new is built on top of it
**Depends on**: Nothing (first phase)
**Requirements**: INTEG-01, INTEG-02, INTEG-03, INTEG-04, INTEG-05
**Success Criteria** (what must be TRUE):
  1. Approving or rejecting a customer bill mutates `fc_customer_bills` status inside the same transaction as the workflow instance — engine rollback also reverts the bill status change
  2. `npm test` runs a suite covering `decide()` approve/reject/cancel transitions, including terminal-status and invalid-step handling, all green
  3. Test suite proves `canActOnInstance`'s 5-rule precedence (super_admin bypass, pinned assignee, PERSON, ROLE, GROUP) including delegate expansion, all green
  4. Test suite proves `startInstance` idempotency under a simulated concurrent unique-violation race, all green
  5. A simulated projector failure rolls back both the workflow instance state and the domain-table mutation in the same test, proving atomicity
**Plans**: 3 plans
- [x] 01-01-PLAN.md — Route CUSTOMER_BILL projector mutations through ctx.request + regression test (INTEG-01, INTEG-05)
- [x] 01-02-PLAN.md — engine.test.ts: decide()/cancel transitions, startInstance race recovery, projector-throw atomicity (INTEG-02, INTEG-04, INTEG-05)
- [x] 01-03-PLAN.md — assignment.test.ts: canActOnInstance 5-rule precedence + delegate expansion (INTEG-03)

### Phase 2: SLA, Escalation & Notifications
**Goal**: Approvers see overdue work and get pushed live updates instead of relying on a 30s poll — making the engine worth migrating four more workflows onto
**Depends on**: Phase 1
**Requirements**: SLA-01, SLA-02, SLA-03, NOTIF-01, NOTIF-02, NOTIF-03
**Success Criteria** (what must be TRUE):
  1. A workflow step can define `sla_minutes`/`escalate_to_ref`; a new instance's `due_at` is computed and stored on step entry via an idempotent migration
  2. An instance left pending past its `due_at` auto-escalates (reassigns to its escalation target) with an immutable audit action row recorded
  3. My Approvals shows an overdue/due-soon indicator per instance
  4. Starting a new instance emits a Socket.IO event received by the resolved approver(s) without a page refresh
  5. Reassigning or escalating an instance emits a Socket.IO event to the new assignee, and My Approvals updates live from that event instead of waiting for the 30s poll
**Plans**: 5 plans
- [x] 02-01-PLAN.md — Migration + types + repository data layer + notify.ts HTTP-bridge client (SLA-01, NOTIF-01, NOTIF-02)
- [x] 02-02-PLAN.md — Engine due_at computation + inbox dueAt/slaMinutes + startInstance/reassign notify (SLA-01, SLA-03, NOTIF-01, NOTIF-02)
- [x] 02-03-PLAN.md — Escalation-aware actor resolution + transactional overdue sweep with NULL-actor ESCALATE (SLA-02, NOTIF-02)
- [x] 02-04-PLAN.md — Authenticated /internal/emit socket bridge + WORKFLOW_ESCALATION_CRON (SLA-02, NOTIF-01, NOTIF-02)
- [x] 02-05-PLAN.md — Admin SLA config route + overdue/due-soon indicator + live My Approvals socket updates (SLA-01, SLA-03, NOTIF-01, NOTIF-02, NOTIF-03)

### Phase 3: Money-Bearing Workflows
**Goal**: Incentive payouts and customer claims get the same auditable, delegable, multi-step approval as quotations and bills — no more bespoke hardcoded role arrays
**Depends on**: Phase 2
**Requirements**: WF-01, WF-02, WF-03, WF-04
**Success Criteria** (what must be TRUE):
  1. GB_INCENT is seeded as a 2-step INCENTIVE process (verify group → finance role); re-running the seed script is a no-op
  2. Approving/rejecting an incentive-ledger item with an existing engine instance routes through the engine, and the projector — not the route handler — owns the ledger status mutation
  3. GB_CUSTCLAIM is seeded as a 2-step CUSTOMER_CLAIM process (ops verify → finance approve); re-running the seed script is a no-op
  4. Approving/rejecting a customer claim with an existing engine instance routes through the engine, and approval correctly feeds the customer-charges pipeline
**Plans**: TBD

### Phase 4: Operational Workflows
**Goal**: Breakdown and runner submissions are approved through the same engine, completing a unified My Approvals inbox across every migrated object type
**Depends on**: Phase 3
**Requirements**: WF-05, WF-06, WF-07
**Success Criteria** (what must be TRUE):
  1. GB_BREAKDOWN is seeded as a single-step BREAKDOWN_SUBMISSION process; breakdown approve/reject routes route through the engine when an instance exists
  2. GB_RUNCLAIM is seeded as a single-step RUNNER_SUBMISSION process; runner submission approve/reject routes route through the engine when an instance exists
  3. My Approvals (web and mobile) lists pending items across all migrated object types — quotation, detailing reopen, customer bill, incentive, customer claim, breakdown, runner submission — with full action history visible per item
**Plans**: TBD

### Phase 5: Performance & Cleanup
**Goal**: The now-larger approval inbox stays fast under ~10x instance volume, and no dead legacy code remains that must be kept in sync with the engine by hand
**Depends on**: Phase 4
**Requirements**: PERF-01, CLEAN-01
**Success Criteria** (what must be TRUE):
  1. `listPendingForUser` resolves a user's pending items via SQL-level filtering on role/group/delegate — no full unfiltered open-instance scan with per-row permission resolution
  2. My Approvals load time does not visibly degrade as open-instance volume grows across the 7 migrated object types
  3. The legacy inline-SQL quotation approve/reject fallback branch is removed from the route handlers after backfilling remaining engine-less PENDING quotations — only the engine path remains
**Plans**: TBD

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Engine Integrity | 3/3 | Complete    | 2026-07-12 |
| 2. SLA, Escalation & Notifications | 5/5 | Complete    | 2026-07-12 |
| 3. Money-Bearing Workflows | 0/TBD | Not started | - |
| 4. Operational Workflows | 0/TBD | Not started | - |
| 5. Performance & Cleanup | 0/TBD | Not started | - |
