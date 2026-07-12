# FleetOps Workflow Engine Hardening

## What This Is

Hardening and expansion of FleetOps' Maximo-inspired approval workflow engine (`src/server/workflow/`). Fixes a transactional-integrity bug, adds the missing operational layer (SLA timers, escalation, real-time notifications), and migrates the four remaining bespoke approve/reject flows (incentives, customer claims, breakdowns, runner submissions) onto the engine so every approval in the system shares one audit trail, one permission model, and one inbox.

## Core Value

Every approval-bearing action in FleetOps flows through one transactional, audited, delegable engine — no bespoke approve/reject routes with hardcoded role arrays.

## Requirements

### Validated

- ✓ SLA timers + auto-escalation: `sla_minutes`/`escalate_to_type`/`escalate_to_ref` on steps, `due_at`/`escalated_at` on instances, transactional overdue sweep with ESCALATE audit rows (migration script pending sign-off) — Phase 2
- ✓ Real-time notifications: HTTP bridge (`notify.ts` → secret-gated `/internal/emit`), `workflow:pending`/`workflow:reassigned`/`workflow:escalated` events, live My Approvals inbox with overdue/due-soon indicators — Phase 2
- ✓ GB_BILL projector runs inside the engine transaction (`onBillApproved`/`onBillRejected` accept injected `sql.Request`) — Phase 1
- ✓ Engine test suite: `decide()` transitions, `canActOnInstance` precedence, `startInstance` race recovery, projector rollback atomicity (35 tests) — Phase 1
- ✓ Object-agnostic workflow engine (process/step graph, `fc_workflow_*` tables, UPDLOCK transactions, idempotent `startInstance`) — existing
- ✓ Immutable audit trail via `fc_workflow_actions` — existing
- ✓ 5-rule permission resolution (`canActOnInstance`: super_admin, pinned assignee, PERSON, ROLE, GROUP + delegates) — existing
- ✓ Out-of-office delegation (`fc_workflow_delegates`) — existing
- ✓ Seeded processes: GB_QUOTA (QUOTATION), GB_REOPEN (DETAILING_REOPEN), GB_BILL (CUSTOMER_BILL), GB_SELFREG (dormant) — existing
- ✓ My Approvals unified inbox (30s poll) + mobile equivalent — existing
- ✓ Admin CRUD for processes/steps/groups — existing

### Active

- [ ] GB_INCENT: 2-step incentive payout workflow (verify group → finance role), routes migrated onto engine
- [ ] GB_CUSTCLAIM: 2-step customer claim workflow, routes migrated onto engine
- [ ] GB_BREAKDOWN: single-step breakdown submission workflow, routes migrated
- [ ] GB_RUNCLAIM: single-step runner submission workflow, routes migrated
- [ ] `listPendingForUser` N+1 fixed — user/role/group/delegate filter pushed into SQL
- [ ] Legacy quotation inline-SQL fallback retired after backfill

### Out of Scope

- Enabling GB_SELFREG — SSO auto-activation path must be redesigned first; race risk if both live
- Email/push notification channels — Socket.IO in-app only for this milestone
- Workflow history archival/retention policy — revisit when instance volume grows post-migration
- `fc_workflow_group_members` FK to `users` — needs separate DB referential-model decision
- `useReducer` refactors of flagged UI files — tracked separately (react-doctor baseline 85)

## Context

- Brownfield. Full codebase map at `.planning/codebase/` (2026-07-12): ARCHITECTURE.md has workflow engine deep-dive; CONCERNS.md documents every gap this project addresses.
- Engine core rated 9/10 in GSD assessment; coverage 4/10, ops features 3/10, tests 0/10. Overall 6.5/10.
- Bespoke routes to migrate: `api/incentive-ledger/[id]/approve|reject`, `api/customer-claims/[id]/approve|reject`, `api/runner/breakdown-submissions/[id]/approve|reject`, `api/runner/submissions/[id]/approve|reject` — each has duplicated hardcoded role arrays.
- Proven migration pattern: "engine instance exists → engine path, else legacy" (used by quotations).
- Known bug detail: `src/server/customerBills.ts:588-632` opens own `getPool()` connection instead of using `ctx.request` bound to engine transaction — engine rollback leaves bill durably APPROVED while instance reverts to pending.

## Constraints

- **Migrations**: schema changes to raw `fc_*` tables go through idempotent scripts in `scripts/` (`IF NOT EXISTS` guards); never run against live DB without explicit sign-off (AGENTS.md).
- **Money convention**: all amounts `DECIMAL(12,2)` SGD, never cents.
- **Read/write pools**: reads via `getReadPool()`, mutations via `getPool()`; engine transactions use explicit `sql.Transaction` + UPDLOCK.
- **Projector rule**: workflow lifecycle events mutate domain tables only inside projectors bound to the engine transaction.
- **Verification gate**: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build` all green before commit (CI runs all four).
- **Order matters**: N+1 fix (or at least SQL-level filtering) should land before/with the coverage expansion — open-instance volume grows ~10x after migration.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Fix GB_BILL transaction bug before anything else | Real corruption window; grows with any code added to `decide()` | — Pending |
| SLA/escalation + notifications before new workflows | Makes engine attractive to migrate onto; avoids migrating 4 flows onto a poll-only engine | — Pending |
| Money-bearing flows (incentive, customer claim) get 2-step approval | First multi-step processes; verify → finance matches business need | — Pending |
| Use "instance exists → engine, else legacy" migration pattern | Proven with quotations; zero-downtime, backfill-friendly | — Pending |
| Socket.IO only for notifications | Server already running; email/push deferred | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd:transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd:complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-07-12 after Phase 2 (SLA, Escalation & Notifications) completion*
