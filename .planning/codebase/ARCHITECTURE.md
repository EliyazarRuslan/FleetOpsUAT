<!-- refreshed: 2026-07-12 -->
# Architecture

**Analysis Date:** 2026-07-12

## System Overview

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                        Client Surfaces (Next.js 16 App Router)            │
├───────────────────┬───────────────────┬───────────────┬───────────────────┤
│  Desktop console  │  Mobile console    │ Runner link   │  Native Android   │
│ `src/app/         │ `src/app/m/*`      │`src/app/r/    │  (Retrofit HTTP   │
│  (dashboard)/*`   │ (field staff,      │ [token]`      │   client, own     │
│  (27 routes)      │  offline queue)    │ (no login)    │   repo: `mobile/`)│
└─────────┬─────────┴─────────┬─────────┴───────┬───────┴─────────┬─────────┘
          │                   │                 │                 │
          ▼                   ▼                 ▼                 ▼
┌───────────────────────────────────────────────────────────────────────────┐
│                REST API — `src/app/api/*` (~50 route groups)              │
│   Every route: zod validation → server module call → {success,data,error} │
└───────────────────────────────────┬───────────────────────────────────────┘
                                     ▼
┌───────────────────────────────────────────────────────────────────────────┐
│           Server-only business logic — `src/server/*`, `src/lib/*`        │
│  workflow engine · incentives · claims/charges/bills · status resolver ·  │
│  audit · mailer · FCM · geocode · rental events · imports · dashboards    │
└───────┬─────────────────┬────────────────┬───────────────┬────────────────┘
        │                 │                │               │
        ▼                 ▼                ▼               ▼
┌───────────────┐  ┌───────────────┐ ┌─────────────┐ ┌─────────────────────┐
│ GBCR_Platform │  │  Prisma client│ │  Microsoft  │ │ Redis (optional) +  │
│ MSSQL, 2 pools│  │ `src/server/  │ │  Fabric     │ │ Socket.IO server    │
│ (write/read)  │  │  db.ts`       │ │ (Maximo/AX, │ │ (`server.ts`)       │
│ `src/lib/     │  │ modelled     │ │ read-only)  │ │ realtime fan-out    │
│  db.ts`       │  │ tables       │ │             │ │                     │
└───────────────┘  └───────────────┘ └─────────────┘ └─────────────────────┘
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| Desktop console | Office UI for CCE, traffic, workshop, finance, admin | `src/app/(dashboard)/*` |
| Mobile console | Field capture UI (drivers, recovery, workshop), offline-first | `src/app/m/*` |
| Runner link | Token-gated external upload page (no login) | `src/app/r/[token]` |
| REST API | Boundary validation, auth, thin orchestration over server modules | `src/app/api/*` |
| Workflow engine | Object-agnostic approval state machine, transactional | `src/server/workflow/{engine,repository,assignment,types}.ts` |
| Projectors | Domain-table mutation on workflow lifecycle events | `src/server/workflow/projections/*` |
| Status resolver | Derives composite vehicle status by priority | `src/server/status/statusResolver.ts` |
| Status transitions | Validates legal vehicle-status transitions | `src/server/status/transitions.ts` |
| Vehicle status mutation | Cascades a status change to both vehicle masters | `src/server/mutations/vehicleStatusChange.ts` |
| Claims/Charges/Bills | Money pipeline: claim → charge → bill → payment | `src/server/{customerClaims,customerCharges,customerBills}.ts` |
| Incentives | Rate resolution + ledger accrual for CCR/recovery jobs | `src/server/incentives.ts` |
| Replacement chain | Two-way move + chain history between availability pool and replacement pool | `src/server/replacements/chain.ts` |
| Offline queue | Client-side IndexedDB FIFO replay queue | `src/lib/offline/queue.ts` |
| Realtime | SSE/socket push for Command Center toasts | `src/server/events.ts`, `server.ts` |
| DB pools | Cached MSSQL pool factories (read/write split) | `src/lib/db.ts` |
| Prisma client | Typed ORM access to modelled tables | `src/server/db.ts` |
| Auth | JWT issuance/verification, SSO, RBAC field permissions | `src/lib/auth.ts`, `src/server/fieldPermissions.ts` |

## Pattern Overview

**Overall:** Layered monolith — Next.js App Router serves both UI and API from one
deployable, with a strict client/server module boundary (`src/server/*` is never
imported by client components) and a separate Socket.IO process for realtime fan-out.

**Key Characteristics:**
- Dual data-access style: legacy `fc_*` tables via raw parameterised `mssql`, newer
  modelled tables (`Vehicle`, `Job`, `WorkshopJob`, `VehicleEvent`) via Prisma — both
  coexist by design, not as unfinished migration debt.
- Read/write pool separation is enforced at the DB-access layer, not just by convention:
  `getPool()` (WriteUser) vs `getReadPool()` (ReadUser).
- Approval-bearing entities are modeled through one shared, object-agnostic workflow
  engine rather than bespoke per-feature status machines.
- Vehicle status is *derived*, not stored as free-form state — a single resolver
  function computes it by priority from underlying facts (breakdown, replacement,
  manual override).
- Every mutating API route returns the same envelope shape; every domain money value
  is `DECIMAL(12,2)` SGD, never floats/cents.
- Offline-first mobile flows assume network is unreliable by design (IndexedDB queue +
  idempotent server replay), not an afterthought bolted onto a request/response API.

## Layers

**Presentation (App Router pages):**
- Purpose: render UI, own client-side state (TanStack Query for server state)
- Location: `src/app/(dashboard)/*`, `src/app/m/*`, `src/app/r/[token]`
- Contains: Server/Client Components, page-local `_components/`, `_lib/query-keys.ts`
- Depends on: REST API (`fetch`/TanStack Query), never on `src/server/*` directly
- Used by: browser (desktop/mobile web), native Android app calls the API layer directly

**API (route handlers):**
- Purpose: HTTP boundary — auth, zod validation, envelope shaping, thin orchestration
- Location: `src/app/api/*/route.ts`
- Contains: `GET`/`POST`/`PATCH` handlers, no business logic beyond wiring
- Depends on: `src/server/*`, `src/lib/*` (auth, db)
- Used by: all client surfaces + native Android + public API consumers

**Server / domain logic:**
- Purpose: business rules, transactions, cross-table consistency (e.g. dual vehicle
  master cascade, money-pipeline state machines, workflow engine)
- Location: `src/server/*`
- Contains: pure logic + DB-calling modules, no HTTP concerns
- Depends on: `src/lib/db.ts` (mssql pools), `src/server/db.ts` (Prisma), Fabric client
- Used by: API route handlers only (never imported client-side)

**Data access:**
- Purpose: connection pooling, parameterised SQL, ORM models
- Location: `src/lib/db.ts` (raw mssql pools), `src/server/db.ts` (Prisma)
- Contains: pool caching on `globalThis`, `sql` re-export for typed parameters
- Depends on: MSSQL driver, Prisma client
- Used by: `src/server/*` modules and a handful of `src/lib/*` helpers

## Data Flow

### Primary Request Path (mutating action)

1. Client calls a REST endpoint, e.g. `POST /api/workshop/[id]/quotations`
   (`src/app/api/workshop/[id]/quotations/route.ts`)
2. Route handler resolves the user (`getUserFromRequest`), validates the body with `zod`
3. Route calls into a `src/server/*` module (e.g. `workshopQuotations.ts`) which runs
   parameterised SQL/Prisma against the write pool
4. For approval-bearing objects, the module calls `startInstance()` /
   `approve()`/`reject()` in `src/server/workflow/engine.ts` (see Workflow Engine below)
5. Response returned as `{ success, data?, error? }`; side effects (audit log, FCM push,
   SSE broadcast) fire from the same request where applicable

### Workflow / Approval Flow

1. A domain action creates a pending record and calls `startInstance({objectType,
   objectId, initiatedBy})` (`src/server/workflow/engine.ts:84`)
2. Engine looks up the active `WorkflowProcess` for the object type, finds the first
   non-START step, inserts a `WorkflowInstance` + `START` `WorkflowActionRecord`, and
   invokes the projector's `onStart` hook — all inside one SQL transaction
3. An approver calls `POST /api/workflow/instances/[id]/approve` or `/reject`
   (`src/app/api/workflow/instances/[id]/{approve,reject}/route.ts`)
4. `decide()` (`engine.ts:180`) takes an `UPDLOCK` on the instance row, checks
   `canActOnInstance()` (`assignment.ts`), computes the next step from
   `onApproveStepKey`/`onRejectStepKey`, updates instance state, inserts the audit
   action, and invokes the matching projector hook (`onApprove`/`onReject`/`onComplete`)
   — all in the same transaction, so workflow state and domain-table state commit or
   roll back atomically
5. UI: **My Approvals** (`src/app/(dashboard)/my-approvals/page.tsx`) polls
   `GET /api/workflow/my-approvals` every 30s via `listPendingForUser()`

### Vehicle Status Cascade (dual master)

1. Any code path that changes a vehicle's operational state calls
   `changeVehicleStatus()` (`src/server/mutations/vehicleStatusChange.ts`)
2. This writes the canonical `vehicle_statuses` row (`is_current` flag) **and** keeps
   `fc_fleet_listing` (legacy Excel-sourced master) in sync — both must move together
3. Composite status shown in UI is *derived*, not read directly off one column:
   `resolveVehicleStatus()` (`src/server/status/statusResolver.ts`) computes
   `BREAKDOWN > REPLACEMENT_OUT > <manual> > UNKNOWN` from live facts (active
   breakdown, active replacement assignment, manual override)
4. Legal transitions are enforced separately in `src/server/status/transitions.ts`

**State Management:**
- Server state: TanStack Query on the client, source of truth always the DB (no
  client-side caches treated as authoritative)
- Workflow state: `fc_workflow_instances.status` (`pending → approved | rejected |
  cancelled`) is the only authoritative approval state; domain tables mirror it via
  projectors, never the reverse
- Offline mobile state: IndexedDB FIFO queue (`src/lib/offline/queue.ts`) is
  client-authoritative until successfully replayed; server dedupes on
  `clientReportId` / `(mobileUserId, clientClaimId)`

## Key Abstractions

**Workflow Engine (object-agnostic state machine):**
- Purpose: single reusable approval/rejection state machine for any domain entity that
  needs multi-party sign-off, without hardcoding domain knowledge into the engine
- Examples: `src/server/workflow/engine.ts`, `types.ts`, `repository.ts`, `assignment.ts`
- Pattern: process/step graph (`WorkflowProcess` → `WorkflowStep[]`) walked by
  `currentStepKey`; every step declares `onApproveStepKey`/`onRejectStepKey`; terminal
  steps carry a `terminalStatus`. See "Workflow Engine Deep Dive" below.

**Projector (domain bridge):**
- Purpose: the *only* place workflow lifecycle events are allowed to mutate a real
  domain table; keeps the engine itself domain-ignorant
- Examples: `src/server/workflow/projections/{quotation,detailingReopen,
  userRegistration,customerBill}.ts`
- Pattern: implements a subset of `onStart`/`onApprove`/`onReject`/`onComplete`; runs
  inside the engine's SQL transaction via `ctx.request` (except `customerBill`, which
  intentionally uses its own pooled connection through domain helper functions — see
  concern noted in projections/customerBill.ts's own doc comment).

**Status Resolver (derived state):**
- Purpose: compute a vehicle's single source-of-truth status from multiple underlying
  facts rather than storing/trusting a mutable status column directly
- Examples: `src/server/status/statusResolver.ts`
- Pattern: pure function, priority-ordered `if` chain, returns `{code, vehicleId,
  source}` — testable in isolation (`statusResolver.test.ts`)

**Rental Events (immutable event log):**
- Purpose: rental movements recorded as an append-only log rather than mutable rows
- Examples: `src/server/rentalEvents.ts`, `rental_events` table
- Pattern: `CHECK_OUT`/`CHECK_IN`/`PICKUP`/`EXCHANGE_IN`/`EXCHANGE_OUT` events, each
  driving a vehicle-status cascade as a side effect

**API Envelope:**
- Purpose: uniform contract for every REST endpoint
- Examples: every `src/app/api/**/route.ts`
- Pattern: `{ success: boolean, data?: T, error?: string }`

## Entry Points

**Web server (Next.js):**
- Location: `next.config.ts`, App Router root `src/app/`
- Triggers: `npm run dev` (port 4010, Turbopack) / `npm run build` + `npm start`
- Responsibilities: serves all three web surfaces + REST API

**Socket server:**
- Location: `server.ts` (`npm run socket`, port `SOCKET_PORT=3002`)
- Triggers: started alongside Next via `npm run dev:all`
- Responsibilities: Socket.IO/SSE fan-out for realtime Command Center toasts
  (`src/server/events.ts`)

**REST API route handlers:**
- Location: `src/app/api/**/route.ts` (~50 groups)
- Triggers: HTTP requests from any client surface, native Android, or public API keys
- Responsibilities: auth, validation, delegate to `src/server/*`

**Migration/seed scripts:**
- Location: `scripts/*.ts` (run via `npx tsx scripts/<name>.ts`)
- Triggers: manual, explicit sign-off only (per `AGENTS.md`)
- Responsibilities: idempotent DDL (`migrate-*.ts`) and idempotent data seeding
  (`seed-*.ts`), e.g. `scripts/migrate-workflow-engine.ts`,
  `scripts/seed-workflow-processes.ts`, `scripts/seed-customer-bill-workflow.ts`

## Architectural Constraints

- **Threading:** Node.js single event loop per process; two Node processes run
  concurrently in dev (`next dev` + `server.ts` Socket.IO), coordinated only via Redis
  (optional) and the shared DB — no in-process shared state between them.
- **Global state:** MSSQL connection pools are cached on `globalThis` in `src/lib/db.ts`
  (max 10 connections per pool, one pool per DB role) to survive Next.js dev-server hot
  reload; this is the only intentional module-level singleton pattern in the codebase.
- **Transaction scope:** the workflow engine's transactional guarantee only covers code
  paths that use `ctx.request` bound to the engine's `sql.Transaction`. The
  `customerBill` projector intentionally steps outside this via `onApprove`/`onReject`
  (not `onComplete`) because `onBillApproved`/`onBillRejected` in
  `src/server/customerBills.ts` own their own pooled connection — noted explicitly in
  that projector's doc comment as a deliberate deviation, not an oversight.
- **Dual vehicle master:** any write that changes vehicle state must cascade to both
  `fc_fleet_listing` (legacy) and `Vehicle` + `vehicle_statuses` (Prisma/canonical) via
  `changeVehicleStatus()` — see `docs/fleet-cascade-map.md`. This is a protected
  invariant per `AGENTS.md`, not an incidental duplication.
- **No FK on group membership:** `fc_workflow_group_members.user_id` references
  `users.id` with no foreign-key constraint (per migration comment in
  `scripts/migrate-workflow-engine.ts`), since `users` is treated as a
  semi-external/shared table.

## Anti-Patterns

### Bespoke per-feature approval status columns

**What happens:** A new approval-bearing feature could easily add its own
`status ENUM('PENDING','APPROVED','REJECTED')` column plus ad-hoc approve/reject routes.
**Why it's wrong:** Duplicates permission resolution (PERSON/ROLE/GROUP + delegation),
audit trail, and reassignment logic that already exists centrally; breaks the single
**My Approvals** inbox.
**Do this instead:** Register a new `WorkflowObjectType`, write a projector
(`src/server/workflow/projections/`), and seed a process definition
(`scripts/seed-*-workflow.ts`) — mirror `GB_BILL`/`GB_QUOTA` exactly.

### Mutating a domain table outside a projector during a workflow transition

**What happens:** Calling `approve()`/`reject()` and then separately updating the
domain row from the route handler after the fact.
**Why it's wrong:** Breaks the atomic commit guarantee — a crash between the engine
transaction and the follow-up write leaves workflow state and domain state
inconsistent, exactly what the projector pattern exists to prevent.
**Do this instead:** Put the domain mutation inside the object's projector hook
(`onStart`/`onApprove`/`onReject`/`onComplete`), using `ctx.request` so it shares the
engine's transaction (see `src/server/workflow/projections/quotation.ts`).

### Updating only one vehicle master on a status-affecting write

**What happens:** Writing to `Vehicle`/`vehicle_statuses` (or `fc_fleet_listing`) directly
without going through `changeVehicleStatus()`.
**Why it's wrong:** The two masters silently diverge; `analytics.totalVehicles` vs
`analytics.fabricVehicles` disagree, and downstream consumers (dashboards, exports) read
whichever master they happen to query.
**Do this instead:** Always route vehicle-state-changing writes through
`changeVehicleStatus()` (`src/server/mutations/vehicleStatusChange.ts`).

## Error Handling

**Strategy:** Explicit `try/catch` at both the route-handler boundary and the
server-module boundary; errors never silently swallowed (fire-and-forget side effects
still `console.error`, per `AGENTS.md`).

**Patterns:**
- Route handlers wrap logic in `try { ... } catch (error) { console.error(...);
  return NextResponse.json({success:false,error:'...'}, {status:500}) }`
- Workflow engine functions (`engine.ts`) return `ApiResponse<T>` (`{success,data?,
  error?}`) rather than throwing across the public surface; internal transaction
  failures are caught, rolled back (`tx.rollback().catch(() => {})`), and re-thrown to
  an outer catch that converts them into a failed `ApiResponse`
- SQL unique-violations are detected (`isUniqueViolation()`) and treated as idempotent
  success where appropriate (e.g. concurrent `startInstance` calls)

## Cross-Cutting Concerns

**Logging:** `console.error` for failures (no structured logger); workflow/audit trail
persisted to `fc_workflow_actions` and `fc_audit_log` (`src/server/audit.ts`), not just
console output.

**Validation:** `zod` at every API route boundary; all SQL parameterised; identifiers
and bucket/table-name fragments come from constants only (never user input).

**Authentication:** JWT (`src/lib/auth.ts`) for web, separate 30-day JWT
(`MOBILE_JWT_SECRET`) for mobile, Azure AD/Entra SSO, hashed API keys for the public API.
RBAC is deny-by-default per-field (`fc_field_permissions`), `super_admin` bypasses.

---

## Workflow Engine Deep Dive

### Entities

| Entity | Table | Purpose |
|--------|-------|---------|
| `WorkflowProcess` | `fc_workflow_processes` | Definition: `process_key`, `object_type`, `revision`, `enabled`/`active` (one active+enabled row per object type, enforced by unique filtered index `UX_wf_proc_active`) |
| `WorkflowStep` | `fc_workflow_steps` | Ordered node in the process graph: `step_key`, `step_type` (START/APPROVAL/TERMINAL), `assignee_type`/`assignee_ref`, `on_approve_step_key`/`on_reject_step_key`, `terminal_status` |
| `WorkflowInstance` | `fc_workflow_instances` | One live run per `(object_type, object_id)`; `current_step_key`, `status` (`pending→approved|rejected|cancelled`), `assigned_user_id` (pinned override) |
| `WorkflowActionRecord` | `fc_workflow_actions` | Immutable audit row per transition: `action` (START/APPROVE/REJECT/REASSIGN/DELEGATE/CANCEL), `actor_user_id`, `comment` |
| `WorkflowGroup` / members | `fc_workflow_groups`, `fc_workflow_group_members` | Named approver pools (e.g. `QUOTATION_APPROVERS`); membership has no FK to `users` |
| `WorkflowDelegate` | `fc_workflow_delegates` | Date-ranged out-of-office proxy; one active delegate per user at a time |

### Transactional / atomicity model

- `startInstance`, `approve`/`reject` (`decide()`), and `cancel` each open an explicit
  `sql.Transaction`, take an `UPDLOCK`/`ROWLOCK` on the instance row (via
  `repo.getInstanceById(id, request, lock=true)`), and run the projector hook with a
  `sql.Request` bound to that same transaction — so workflow-state change + domain
  mutation commit or roll back together.
- Concurrent `startInstance` races are resolved via a filtered unique index
  (`UX_wf_inst_open`, implied by `isUniqueViolation()` handling): the loser re-reads and
  returns the winner's instance instead of failing — `startInstance` is idempotent.

### Permission resolution (`src/server/workflow/assignment.ts`)

`canActOnInstance(instance, step, userId, roles)` — first match wins:
1. `super_admin` role → always allowed.
2. `instance.assignedUserId` pinned (e.g. after REASSIGN) → only that user or their
   active delegate.
3. `PERSON` step → the referenced user id or their active delegate.
4. `ROLE` step → `roles.includes(step.assigneeRef)`.
5. `GROUP` step → member of the group, or an active delegate of a member.

### Seeded Workflow Processes

All seeds are idempotent (existence-checked per process/step/group/member) and are run
manually via `npx tsx scripts/<name>.ts` — never automatically. Every seeded process
uses the same 4-step shape: `START → APPROVAL → APPROVED | REJECTED` (both terminal).

#### GB_QUOTA — QUOTATION

- **Seed:** `scripts/seed-workflow-processes.ts`
- **Domain table:** `quotations` (+ syncs parent `workshop_jobs`)
- **Steps:** `START` (seq 10, no assignee) → `APPROVAL` (seq 20, `assigneeType=GROUP`,
  `assigneeRef='QUOTATION_APPROVERS'`) → `APPROVED` (seq 30, `terminalStatus='approved'`)
  / `REJECTED` (seq 40, `terminalStatus='rejected'`)
- **Approver pool:** group `QUOTATION_APPROVERS`, backfilled from legacy
  `fc_quotation_approvers` table if present
- **Projector:** `src/server/workflow/projections/quotation.ts` — `onComplete` only:
  - `approved` → `quotations.status='APPROVED'`, stamps `approved_by`/`approved_at`,
    clears `rejection_reason`; syncs `workshop_jobs.quotation_status='APPROVED'` and
    `quotation_amount = quotations.total_amount`
  - `rejected` → `quotations.status='REJECTED'`, stamps `rejection_reason`/
    `rejected_by`; syncs `workshop_jobs.quotation_status='REJECTED'`
- **Backfill:** existing `quotations` rows with `status='PENDING'` are backfilled into
  open instances at step `APPROVAL` (skipped if `created_by` is unresolvable)
- **Origin:** lifts side effects out of the legacy
  `src/app/api/workshop/quotations/[qid]/approve|reject/route.ts` routes into the engine

#### GB_REOPEN — DETAILING_REOPEN

- **Seed:** `scripts/seed-workflow-processes.ts`
- **Domain table:** `fc_detailing_jobs` (reopen-request columns from
  `scripts/migrate-detailing-reopen.ts`: `reopen_status`, `reopen_requested_by`,
  `reopen_requested_at`)
- **Steps:** identical START/APPROVAL/APPROVED/REJECTED shape;
  `assigneeType=GROUP`, `assigneeRef='REOPEN_APPROVERS'` (group seeded empty — members
  managed later in Settings; a legacy `requireRole` pre-check remains in the route
  during the transition, per the seed script's own comment)
- **Projector:** `src/server/workflow/projections/detailingReopen.ts` — uses
  `onStart`/`onApprove`/`onReject` (not `onComplete`):
  - `onStart` → marks the completed job `reopen_status='PENDING'`, stamps
    `reopen_requested_by`/`reopen_requested_at`
  - `onApprove` → flips job `status='IN_PROGRESS'`, clears `reopen_status`
  - `onReject` → job stays completed; clears `reopen_status`
- **Backfill:** `fc_detailing_jobs` rows with `reopen_status='PENDING'` are backfilled;
  `reopen_requested_by` (a display name/email string, not a user id) is resolved against
  `users.full_name`/`users.email`; unresolvable rows are skipped

#### GB_BILL — CUSTOMER_BILL

- **Seed:** `scripts/seed-customer-bill-workflow.ts` (separate script, run after
  `migrate-customer-bills.ts` and the engine migration)
- **Domain table:** `fc_customer_bills`
- **Steps:** identical START/APPROVAL/APPROVED/REJECTED shape;
  `assigneeType=ROLE`, `assigneeRef='finance'` (role-based, not group-based)
- **Projector:** `src/server/workflow/projections/customerBill.ts` — uses
  `onApprove`/`onReject` (deliberately *not* `onComplete`, and does *not* use
  `ctx.request`):
  - `onApprove` → calls `onBillApproved(billId, actorUserId)` from
    `src/server/customerBills.ts` (bill `SUBMITTED → APPROVED`)
  - `onReject` → calls `onBillRejected(billId, actorUserId, reason)` (bill
    `SUBMITTED → REJECTED`, stamps rejection reason)
  - Both helpers own their own pooled connection rather than sharing the engine
    transaction; they are documented as idempotent/status-guarded so a re-run is a
    no-op — an intentional, explicitly-noted deviation from the quotation projector's
    transaction-sharing pattern
- **No backfill script** — bills created after this seed enter the workflow going
  forward only

#### GB_SELFREG — USER_REGISTRATION (dormant)

- **Seed:** `scripts/seed-workflow-processes.ts`
- **Domain table:** `users`
- **Status:** seeded with `enabled=0, active=1` — dormant. Today's SSO login path
  auto-activates users; this process is staged for a future manual-approval
  registration flow and is not yet reachable from any route.
- **Steps:** identical shape; `assigneeType=ROLE`, `assigneeRef='super_admin'`
- **Projector:** `src/server/workflow/projections/userRegistration.ts` —
  `onApprove` sets `users.status='active'`; `onReject` sets `users.status='disabled'`
- **No backfill** — dormant process, nothing to backfill

### Operations exposed (`src/server/workflow/index.ts` — the only import surface other
modules should use)

`getActiveProcess`, `getInstanceForObject`, `getHistory`, `startInstance` (idempotent),
`approve`, `reject`, `cancel`, `reassign` (super_admin only, authorization enforced at
route layer), `setDelegate`/`clearDelegate`, `listPendingForUser`.

### API surface

`src/app/api/workflow/`:
- `instances/route.ts` — list/create
- `instances/[id]/{approve,reject,cancel,reassign,history}/route.ts` — per-instance actions
- `my-approvals/route.ts` — polled by the **My Approvals** UI every 30s
- `delegates/route.ts` — set/clear out-of-office delegation
- `admin/{processes,groups}/**` — CRUD for process/step/group definitions (admin only)

### UI

`src/app/(dashboard)/my-approvals/page.tsx` + `_components/{ApprovalQueueCard,
ApprovalHistory}.tsx` — inline Approve, modal Reject (reason required), History
disclosure, grouped by object type.

---

*Architecture analysis: 2026-07-12*
