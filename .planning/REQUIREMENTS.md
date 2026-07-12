# Requirements: FleetOps Workflow Engine Hardening

**Defined:** 2026-07-12
**Core Value:** Every approval-bearing action in FleetOps flows through one transactional, audited, delegable engine — no bespoke approve/reject routes with hardcoded role arrays.

## v1 Requirements

### Integrity

- [x] **INTEG-01**: GB_BILL projector mutations (`onBillApproved`/`onBillRejected`) execute inside the engine transaction via `ctx.request` — engine rollback also rolls back the bill status change
- [x] **INTEG-02**: Engine test suite covers `decide()` transitions (approve, reject, cancel; terminal statuses; invalid-step handling)
- [x] **INTEG-03**: Tests cover `canActOnInstance` 5-rule precedence (super_admin bypass, pinned assignee, PERSON, ROLE, GROUP) including delegate expansion
- [x] **INTEG-04**: Tests cover `startInstance` idempotency and unique-violation race recovery
- [x] **INTEG-05**: Tests prove projector atomicity — a projector failure rolls back both workflow state and domain mutation

### SLA & Escalation

- [x] **SLA-01**: Workflow steps can define `sla_minutes` and `escalate_to_ref`; instances carry `due_at` computed on step entry (idempotent migration script)
- [x] **SLA-02**: Overdue instances auto-escalate (reassign to escalation target) with an immutable audit action row
- [x] **SLA-03**: My Approvals surfaces overdue / due-soon indicators per instance

### Notifications

- [x] **NOTIF-01**: `startInstance` emits a Socket.IO event to resolved approvers (new pending item)
- [x] **NOTIF-02**: `reassign` and escalation emit events to the new assignee
- [x] **NOTIF-03**: My Approvals inbox updates live (badge/refresh) from socket events instead of relying solely on the 30s poll

### New Workflows

- [ ] **WF-01**: GB_INCENT seeded — 2-step INCENTIVE process (verify group → finance role), idempotent seed script
- [ ] **WF-02**: Incentive-ledger approve/reject routes migrated onto engine ("instance exists → engine, else legacy" pattern), projector owns ledger status mutations
- [ ] **WF-03**: GB_CUSTCLAIM seeded — 2-step CUSTOMER_CLAIM process (ops verify → finance approve)
- [ ] **WF-04**: Customer-claim approve/reject routes migrated onto engine, projector feeds customer-charges pipeline
- [ ] **WF-05**: GB_BREAKDOWN seeded — single-step BREAKDOWN_SUBMISSION process; breakdown approve/reject routes migrated
- [ ] **WF-06**: GB_RUNCLAIM seeded — single-step RUNNER_SUBMISSION process; runner submission approve/reject routes migrated
- [ ] **WF-07**: All migrated object types appear in My Approvals (web + mobile) with full action history

### Performance & Cleanup

- [ ] **PERF-01**: `listPendingForUser` pushes user/role/group/delegate filtering into SQL — no unfiltered full open-instance scan with per-row permission resolution
- [ ] **CLEAN-01**: Legacy quotation inline-SQL approve/reject fallback removed after backfilling remaining engine-less PENDING quotations

## v2 Requirements

### Notifications

- **NOTIF-04**: Email/push notification channels for approvals
- **NOTIF-05**: Reminder cadence for pending-but-not-overdue items

### Governance

- **GOV-01**: Workflow history archival/retention policy with paginated history views
- **GOV-02**: `fc_workflow_group_members` FK or reconciliation report for orphaned memberships

## Out of Scope

| Feature | Reason |
|---------|--------|
| Enabling GB_SELFREG | SSO auto-activation must be redesigned first; double-activation race if both live |
| Email/push notifications | Socket.IO in-app only this milestone; channels are v2 |
| Workflow archival/retention | Volume too low today; revisit post-migration |
| `useReducer` UI refactors | Tracked separately under react-doctor baseline |
| Accident-record workflow | Not yet scoped; needs business process definition first |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| INTEG-01 | Phase 1 | Complete |
| INTEG-02 | Phase 1 | Complete |
| INTEG-03 | Phase 1 | Complete |
| INTEG-04 | Phase 1 | Complete |
| INTEG-05 | Phase 1 | Complete |
| SLA-01 | Phase 2 | Complete |
| SLA-02 | Phase 2 | Complete |
| SLA-03 | Phase 2 | Complete |
| NOTIF-01 | Phase 2 | Complete |
| NOTIF-02 | Phase 2 | Complete |
| NOTIF-03 | Phase 2 | Complete |
| WF-01 | Phase 3 | Pending |
| WF-02 | Phase 3 | Pending |
| WF-03 | Phase 3 | Pending |
| WF-04 | Phase 3 | Pending |
| WF-05 | Phase 4 | Pending |
| WF-06 | Phase 4 | Pending |
| WF-07 | Phase 4 | Pending |
| PERF-01 | Phase 5 | Pending |
| CLEAN-01 | Phase 5 | Pending |

**Coverage:**
- v1 requirements: 20 total
- Mapped to phases: 20
- Unmapped: 0 ✓

---
*Requirements defined: 2026-07-12*
*Last updated: 2026-07-12 after roadmap creation (5 phases, 100% coverage)*
