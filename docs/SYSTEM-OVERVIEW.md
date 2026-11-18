# FleetOps — System Overview

> Complete reference of every module, workflow, process and integration in the FleetOps
> Command Center. Written for understanding the system end-to-end, not as API docs.
> Generated 2026-06-23. Phase 1 (go-live target 01 Sep 2026).

---

## 1. What FleetOps Is

GBCR's in-house operational hub. Replaces Google Sheets, Jotform, WhatsApp and the legacy
**Pitstop** system with one system of record for after-sales fleet operations: customer
service requests → recovery/breakdown → workshop → driver/traffic → mobile field capture →
claims, billing and incentives.

Position in the Goldbell ecosystem:

```
CRM ──▶ FleetOps ──▶ Maximo ──▶ AX
(customer/      (GBCR ops hub)   (work orders)  (finance)
 contract)
```

Phase 1 integrations are **read-only**. Phase 2 retires Pitstop and upgrades Maximo to two-way.

---

## 2. Tech Stack & Architecture

| Layer | Tech |
|-------|------|
| Framework | Next.js 16 (App Router, Turbopack), React 19 |
| Language | TypeScript |
| ORM | Prisma 7 (SQL Server provider) |
| Raw SQL | `mssql` driver (parameterised) |
| Styling | Tailwind |
| Mobile | Next.js web console at `/m/*` **+** native Android app (`com.goldbell.fleetops`) |
| Tests | Vitest |
| CI | GitHub Actions → lint, test (tsc+vitest), build, container image → GHCR |
| Deploy | Docker container |

**Surface split**
- `/src/app/(dashboard)/*` — desktop web console (27 routes)
- `/src/app/m/*` — mobile web console (field staff)
- `/src/app/api/*` — REST API (~50 route groups)
- `/src/app/r/[token]` — public runner link (no login, token-gated)
- `/src/server/*` — server-only business logic (workflow engine, incentives, claims, status, audit)

---

## 3. Data Sources & Integrations

### 3.1 Databases — three sources

**A. GBCR_Platform** (MSSQL, host `GBITR01V`) — the FleetOps operational DB. Accessed three ways:

| Accessor | Env prefix | User | Use |
|----------|-----------|------|-----|
| `getPool()` write pool | `DB_*` | WriteUser | auth, user mutations |
| `getReadPool()` read pool | `PLATFORM_*` | ReadUser | operational reads, dashboards |
| Prisma client (`src/server/db.ts`) | `DATABASE_URL` | — | typed ORM models |

> `src/lib/db.ts` builds two cached `mssql` pools (max 10 conn, TLS on by default,
> `trustServerCertificate` for the internal self-signed cert). Raw SQL is used for the
> legacy `fc_*` tables; Prisma is used for the newer modelled tables (`Vehicle`, `Job`,
> `WorkshopJob`, `VehicleEvent`, etc.).

**B. Microsoft Fabric** (Azure AD auth) — upstream master data, **read-only Phase 1**:
- `FABRIC_MX_DATABASE=GBMXDB01V` — **Maximo (MX)**: vehicle master + customer agreement.
- `FABRIC_AX_DATABASE=dataverse_…` — **AX / Dataverse**: finance context.
- Reached via the Fabric SQL analytics endpoint (`FABRIC_SQL_ENDPOINT`).

**C. Redis** — optional, docker-compose only (`REDIS_URL`); not required for local dev.

### 3.2 The dual vehicle master (important)

Two vehicle masters coexist — **writes must cascade to both**:
- `fc_fleet_listing` — legacy/raw fleet listing (the Excel-sourced master, MX-tallied).
- `Vehicle` (Prisma) + `vehicle_statuses` — the modelled fleet + canonical status store.

`analytics` counts both: `totalVehicles` (fc_fleet_listing) vs `fabricVehicles` (Vehicle).
Status changes flow through `changeVehicleStatus()` → `vehicle_statuses` (is_current flag).

### 3.3 External services

| Integration | File / env | What it does |
|-------------|-----------|--------------|
| **Email (SMTP)** | `src/lib/mailer.ts`, `SMTP_*`, `MAIL_FROM` | Outbound mail via nodemailer (`smtp.goldbell.com.sg:25`). Configured under Settings → Email. |
| **Push (FCM)** | `src/server/fcm.ts`, `FCM_SERVICE_ACCOUNT_*` | Firebase Cloud Messaging → Android app. Fires on new breakdown assignment. Graceful no-op if unconfigured. |
| **AI assistant** | `src/app/api/chat`, `src/app/api/ai/chat`, `src/server/ai/`, `FLEETOPS_AI_SECRETS_KEY`, `FLEETOPS_AI_ALLOWED_HOSTS` | Provider per usage (Operations Assistant, AI Insights chat) from Settings → AI Providers (`fc_ai_providers`, keys AES-256-GCM encrypted); env `ANTHROPIC_API_KEY`/`OPENAI_API_KEY` as fallback when a usage has no assignment. |
| **WhatsApp** | `wa.me` deep links | Not an API — generates pre-filled `wa.me/?text=` links for runner dispatch + workshop customer updates. User picks the chat. |
| **Geocoding** | `src/server/geocode.ts` | Geocodes keyed-in addresses into `fc_location_pings` (fire-and-forget). |
| **Realtime (SSE)** | `src/server/events.ts`, `SOCKET_PORT=3002` | Server-sent events; e.g. `pushDetailingAdded` broadcasts new Command Center jobs for live toasts. |
| **File storage** | `FILE_STORAGE_ROOT=./storage`, `/api/files`, `/api/uploads` | Photos/documents on disk under `/uploads/` paths (validated against `^/uploads/` to block XSS). |
| **Public API** | `GBCR_API_KEYS_JSON`, `PUBLIC_API_RATE_LIMIT_PER_MINUTE=60` | Hashed API keys map to real service users; rate-limited. |

### 3.4 Authentication & RBAC

- **Web**: JWT (`JWT_SECRET`) via `src/lib/auth.ts` (`getUserFromRequest`).
- **SSO**: Azure AD / Microsoft Entra (`AZURE_AD_*`), callback `/api/auth/sso/callback`. Mobile SSO bridge at `/m/sso`.
- **Mobile**: separate 30-day JWT (`MOBILE_JWT_SECRET`), minted from web login via `/api/mobile/auth/from-web`, sent as `Bearer` on `/api/mobile/*`.
- **RBAC**: per-field edit permissions in `fc_field_permissions` (role::module::field, **deny-by-default**, `super_admin` bypass). Route-level role guards via `requireRole`.

Roles seen: `super_admin`, `branch_manager`, `finance`, `traffic_controller`, `rental_officer`, `recovery_team`, `inspector`, `wash`, CCE/customer-service roles.

---

## 4. Module Map (Phase 1 scope A–J)

| # | Module | Primary routes | Status |
|---|--------|----------------|--------|
| A | Fleet Listing | `fleet`, `/api/fleet` | 100% |
| B | Customer & Job Intake | `call-intakes`, `/api/jobs` | 100% |
| C | Recovery & Breakdown | `recoveries`, `/api/breakdowns`, `tow-dispatches`, `tow-vendors` | 100% |
| D | Traffic, Driver & Vehicle Movement | `traffic`, `command-center`, `replacements`, `self-collect`, `lta-inspections` | ~92% |
| E | Workshop Management | `workshop`, `quotations`, `servicing`, `repair-completed`, `job-completed` | ~95% |
| F | Claims, Billing & Incentives | `customer-claims`, `customer-bills`, `customer-charges`, `incentives`, `incentive-ledger` | ~95% |
| G | Mobile & Field Capability | `/m/*`, offline queue | ~90% |
| H | Master Data | `settings` (fleet upload, vendors), `customers` | ~90% |
| I | Integrations (read-only) | Fabric MX/AX | 100% |
| J | Dashboards & Reporting | `management-dashboard`, `analytics`, `command-center`, `/api/export` | ~95% |

---

## 5. End-to-End Operational Workflows

### 5.1 Customer & Job Intake (Module B)

```
Call/SMS/Email/WhatsApp
  └▶ POST /api/call-intakes              → fc_call_intakes (status OPEN)
     └▶ POST /api/call-intakes/[id]/classify
         classification: NON_RECOVERY (Non-Urgent/Urgent/Appointment)
                       | RECOVERY/BREAKDOWN | OPEN_RENTAL | SELF_COLLECT
         (smart defaults: RECOVERY→URGENT, SELF_COLLECT→NON_URGENT)
        └▶ POST /api/call-intakes/[id]/route-to-downstream
            ├ RECOVERY → creates breakdown_cases  (status OPEN)
            └ else      → creates jobs            (OPEN_RENTAL_HANDOFF / SELF_COLLECT_PREP / …)
            intake → status ROUTED (+ outcome_job_id | outcome_breakdown_id)
```

### 5.2 Recovery & Breakdown + Tow (Module C)

```
breakdown_cases (OPEN)
  └▶ POST /api/breakdowns/[id]/tow-dispatch   → fc_tow_dispatches (REQUESTED)
                                                 mirrors breakdown.tow_required + vendor
     └▶ PATCH /api/tow-dispatches/[id]
         REQUESTED → DISPATCHED → ARRIVED → COMPLETED   (CANCELLED at any point)
         auto-stamps arrived_at / completed_at; COMPLETED requires costAmount
  └▶ Dispatch to mobile → mobile_dispatches (DISPATCHED) → recovery team app
```
Tow vendors maintained in `tow-vendors` / `fc_vendors`.

### 5.3 Command Center / Detailing (Module D)

Daily detailing board with time-slot scheduling.

```
GET /api/detailing?date=YYYY-MM-DD → slots {0930,1130,1330,RETURNS,WAITLIST}
  slot limits: 0930=9, 1130=9, 1330=7  (overflow → WAITLIST)
  hard cutoffs: 0930 closed after 11:00, 1130 after 14:00, 1330 after 15:00
PATCH /api/detailing → edit fields (role-gated via fc_field_permissions), stamps completed_by
POST  /api/detailing/[id]/dispatch → status IN_PROGRESS + mobile_dispatches (runner)
```

**Replacement vehicle Yes/No decision** (just added — closes the Traffic decision gap):
```
fc_detailing_jobs:
  replacement_vehicle set         → YES (assigned)
  replacement_decision = 'NONE'   → NO (reviewed, none needed)
  both empty                      → pending  [Assign] [No needed]

Assign flow:  Command Center "Assign" → AssignReplacementModal
              → PATCH /api/fleet/replacements {id, replacementFor}
              → fc_replacement_pool status auto = 'Replacement'
              → syncs fc_detailing_jobs.replacement_vehicle (+ clears NONE)
              → syncs canonical vehicle_statuses (REPLACEMENT_OUT) via changeVehicleStatus
```

### 5.4 Rentals (Module D)

Rental movements are an **immutable event log** (`rental_events`) plus vehicle-status cascade.

```
POST /api/rentals/check-out → rental_events CHECK_OUT → status RENTED
POST /api/rentals/check-in  → rental_events CHECK_IN
POST /api/rentals/pickup    → rental_events PICKUP    → status AVAILABLE
POST /api/rentals/exchange  → rental_events EXCHANGE_IN + EXCHANGE_OUT (both vehicles)
  each captures mileage / fuel / checklist / GPS; can issue a voucher
POST /api/vouchers          → fc_vouchers (type RECOVERY | EXCHANGE, atomic daily voucher_ref)
```
Surfaces: `open-rentals` (unassigned→awaiting→accepted), `close-rentals` (lookup + check-in modal).

### 5.5 Workshop (Module E)

```
POST /api/workshop                  → workshopJob CHECK_IN          (vehicle → WORKSHOP)
PATCH /api/workshop/[id]            → CHECK_IN → PENDING → ONGOING → [ADDITIONAL_QUOTE] → COMPLETED
                                       sets estimatedReadyAt, nextWorkshopJob, mileage
POST /api/workshop/[id]/quotations  → workshopQuotation PENDING (items, 9% GST, validUntil)
   → quotation approval runs through the WORKFLOW ENGINE (see §6)
POST /api/workshop/[id]/customer-update → wa.me deep-link + logs VehicleEvent WORKSHOP_CUSTOMER_UPDATE
COMPLETED → repair-completed / job-completed views; vehicle → AVAILABLE
```

### 5.6 LTA Inspection (Module D)

```
GET  /api/lta-inspections?status=&dueWithinDays=  → status + daysLeft, road-tax expiry
PATCH /api/lta-inspections/[id]                    → status, dates, road_tax_expiry, remarks
POST /api/lta-inspections/[id]/documents           → upload (INSPECTION_CERT|ROAD_TAX|TEST_DRIVE|OTHER, ≤15MB)
POST /api/lta-inspections/test-drive               → logs rental_events test-drive
```

### 5.7 Runner / CCR-SRT Link (field staff without login)

```
POST /api/runner/link              → fc_runner_tokens (token + jobRef CRSVC#####/CRBD#####, 48h expiry)
                                      WhatsApp deep-link to https://…/r/[token]
POST /api/runner/[token]/verify    → token valid? (optional bcrypt PIN; new tokens token-only)
POST /api/runner/[token]/upload    → fc_runner_submissions (photos + remarks)
POST /api/runner/revoke            → sets revoked_at
```

---

## 6. Workflow / Approval Engine

Maximo-inspired, **object-agnostic** engine in `src/server/workflow/`. Only mutates workflow
state; domain-table changes are delegated to **projectors** that run in the same SQL transaction
(atomic commit of workflow + domain state).

**Entities**: `WorkflowProcess` (definition, `processKey`, revision), `WorkflowStep` (START /
APPROVAL / TERMINAL, with `onApproveStepKey` / `onRejectStepKey`), `WorkflowInstance` (one per
object), `WorkflowActionRecord` (immutable audit), `WorkflowDelegate` (out-of-office proxy,
date-ranged), `WorkflowGroup` (approver pool).

**Statuses**: `pending → approved | rejected | cancelled`.

**Operations**: `startInstance` (idempotent), `approve`, `reject`, `cancel`, `reassign`
(super_admin), `setDelegate`/`clearDelegate`, `listPendingForUser`. Permission resolved by
`canActOnInstance()` across PERSON / ROLE / GROUP + active delegation.

### Approval-bearing entities (seeded processes)

| Process | Object | Domain table | Approver | State machine |
|---------|--------|--------------|----------|---------------|
| `GB_QUOTA` | QUOTATION | `quotations` (+ `workshop_jobs`) | GROUP `QUOTATION_APPROVERS` | PENDING → APPROVED / REJECTED |
| `GB_REOPEN` | DETAILING_REOPEN | `fc_detailing_jobs` | GROUP `REOPEN_APPROVERS` | reopen PENDING → job IN_PROGRESS / stays COMPLETED |
| `GB_BILL` | CUSTOMER_BILL | `fc_customer_bills` | ROLE `finance` | SUBMITTED → APPROVED / REJECTED |
| `GB_SELFREG` | USER_REGISTRATION | `users` | ROLE `super_admin` | dormant (SSO auto-activates today) |

```
START ──onApprove──▶ APPROVAL ──approve──▶ APPROVED (terminal, projector.onComplete)
                        └──────reject──────▶ REJECTED (terminal, reason captured)
```

UI: **My Approvals** (`/my-approvals`) polls `/api/workflow/my-approvals` every 30s, grouped by
object type; inline Approve, modal Reject (reason required), History disclosure.

Seed: `scripts/seed-workflow-processes.ts` (GB_QUOTA/REOPEN/SELFREG + backfill of pending rows),
`scripts/seed-customer-bill-workflow.ts` (GB_BILL).

---

## 7. Vehicle Status Model

Composite status **derived** (not workflow-driven) in `src/server/status/`:

```
priority:  Breakdown OPEN?          → BREAKDOWN
           else Replacement ACTIVE? → REPLACEMENT_OUT
           else manual status set?  → <manual>
           else                     → UNKNOWN
```

Valid codes & transitions (`transitions.ts`): `AVAILABLE, REPLACEMENT_OUT, WORKSHOP, SHORT_TERM,
PENDING_CLOSE, PENDING_QC, BREAKDOWN, RESERVED`. `changeVehicleStatus()` writes the canonical
`vehicle_statuses` store (is_current). Sources tagged: BREAKDOWN_CASE, REPLACEMENT_POOL /
REPLACEMENT_ASSIGNMENT, MANUAL, SYSTEM.

---

## 8. Money Flow — Claims → Charge → Bill → Incentive (Module F)

All amounts **DECIMAL(12,2) SGD** (never cents).

```
Mobile claim (ERP/PARKING/PETROL/DAMAGES + photos)
  └▶ fc_customer_claims  SUBMITTED → APPROVED → BILLED
                         (idempotent on mobileUserId+clientClaimId; ref CLM-YYYYMMDD-NNNN)
     └▶ promoteClaimToCharge() ─atomic─▶ fc_customer_charges (DRAFT, ref CC-YYYYMMDD-NNNN)
        source_type: BREAKDOWN | JOB | QUOTATION | CLAIM
        └▶ fc_customer_bills  DRAFT → SUBMITTED → APPROVED → BILLED → PAID  (/ REJECTED / CANCELLED)
           lines from CLAIM | CHARGE | ADHOC; ref CB-YYYYMMDD-NNNN
           APPROVED step runs through GB_BILL workflow (finance)

Incentives (CCR / recovery):
  job completion → resolveRate(jobType, role) from fc_incentive_rules
                 → accrueIncentiveForJob() inserts fc_incentives PENDING (idempotent)
                 → ledger: PENDING → APPROVED → PAID (/ REJECTED), period_month bucketed
  endpoints: /api/incentive-ledger/[id]/approve | reject | paid
```

---

## 9. Mobile & Offline (Module G)

**Routes** (`/m/(app)/*`): assignments (breakdown report capture, detailing completion), claims
(new claim form), recoveries, rentals (check-in/out), vouchers, customer-charges, lta. Auth via
`MobileAuthProvider` (localStorage 30-day JWT).

**Offline queue** (`src/lib/offline/queue.ts`): IndexedDB FIFO (`fleetops-offline`). Queues JSON,
Blob/File, FormData, or `PhotoUploadBody` envelopes. Replay rules:
- `2xx / 409` → drop (success or server dedupe); also clears the item's stable client id (see
  below) via its `scope`, if it carried one
- `400/401/403/404/413/422` → retry, mark `failed` after 3 attempts; exponential in-memory backoff
  (30s → 30min) between attempts on a permanent-rejection item
- `5xx / network` → keep for next pass; stop on network loss (preserve order)

Every item records attempt bookkeeping (`attempts`, `lastStatus`, `lastError`, `lastAttemptAt`) for
the `/m/sync` screen (`src/app/m/(app)/sync/`), which lists queued items with per-item retry/discard
(`retryQueued`/`discardQueued`; `queueDescribe.ts` renders human labels) plus a session-expired
prompt. `retryAuthRejected()` resets every item last rejected 401/403 — called from
`MobileAuthProvider.applySession` on every fresh login so items set aside against an expired token
get another chance, followed by `requestImmediateFlush()` so they don't wait out the normal cadence.

**Stable client ids** (`src/lib/offline/clientId.ts` + `useStableClientId.ts`): `clientReportId` /
`clientClaimId` persist per scope (`breakdown:<id>`, `detailing:<id>`, `claim:new`) in localStorage
as `{id, ts}`, so a remount (e.g. Android killing the tab mid-submit) reuses the same id instead of
minting a new one and double-submitting. A TTL (24h default, 15min for claims) plus a
once-per-page-load sweep bound growth. Cleared when the write is sent (live or via a later queue
drain, using the item's `scope`) and, for scopes with nothing still queued, on logout
(`clearAllStableClientIds(keep)` spares any scope still in the queue).

Idempotency via per-item `id` + `clientReportId`/`clientClaimId`. `useOfflineQueue()` polls pending
every 5s, auto-flushes on `online` event; `OfflineBanner` shows count + manual flush. Photos rebuilt
into multipart FormData at replay. The React Query cache persists via `idbStorage.ts` +
`queryPersistence.ts` (`MobileQueryProvider`), capped at 24h, wiped on logout and on a new session
landing over a stale one. Full action trail in `vehicle_events`.

Native Android (`com.goldbell.fleetops`): Compose + Material 3, EncryptedSharedPreferences, FCM,
WorkManager + Room offline queue, Retrofit → `/api/mobile/*`.

---

## 10. Dashboards & Reporting (Module J)

`/management-dashboard` (OPERATIONS) replaced the legacy `/dashboards` page on 2026-09-04;
`/dashboards` now redirects there. Four tabs, each its own access-control module
(`mgmt-dash-jobs|cce|incentives|crew`), fed by `fc_detailing_jobs` / dispatch / ledger data.
In-process cache keyed by the resolved filter window (60s). Period buckets (day/week/month)
built from constant SQL fragments (never user input). Fullscreen TV mode cycles the tabs.

| Dashboard | Endpoint | Highlights |
|-----------|----------|-----------|
| Daily Jobs | `/api/management-dashboard/jobs` | created/completed/cancelled/failed per bucket, completion %, weekday × slot heat, job drill-down |
| CCE Productivity | `/api/management-dashboard/cce` | active CCE headcount vs avg jobs per CCE, leaderboard with sparkline, CCE × bucket matrix |
| Incentives | `/api/management-dashboard/incentives` | per-crew detailing/recovery/roster-duty payout, 6-month trend, projected month end |
| Crew Performance | `/api/management-dashboard/crew` | assigned vs completed per crew, completion %, failed, OT hours, completion trend |
| Analytics | `/api/analytics` | fleet/customer/job/event/accident counts, status & type breakdowns |
| Limousine Analytics | `/limousine` → Analytics; `/api/limousine/analytics` | Monthly completed-job hours by driver (total, Limousine, Chauffeur) and by car; Limousine Transfer end time is optional, with at-or-before pickup times treated as next-day |

**Excel export** — `GET /api/export/[type]` (xlsx), 26+ types, role-gated, row caps (1k–5k):
`fleet, jobs, workshop, servicing, breakdowns, incentives, customer-bills, customer-claims,
recovery, traffic-productivity, mgmt-dash-jobs/cce/incentives/crew (multi-sheet), open-rentals, close-rentals, vouchers,
customer-charges, quotations, replacements, lta-inspections, customers, bookings, self-collect,
wash-jobs, job-completed, repair-completed, cce-followups, inspections, command-center`.

---

## 11. Cross-Cutting Patterns

- **API envelope**: `{ success, data?, error? }`.
- **Money**: DECIMAL(12,2) SGD everywhere.
- **Idempotency**: claims (mobileUserId+clientClaimId), offline items (id), daily refs (retry on collision).
- **Audit**: `src/server/audit.ts` → `fc_audit_log` (per-field old/new); workflow actions → `fc_workflow_actions`.
- **Reads vs writes**: read pool (ReadUser) for queries/dashboards, write pool (WriteUser) for mutations.
- **SQL safety**: all user input parameterised; identifiers/bucket fragments from constants only.
- **Photo XSS guard**: stored URLs must match `^/uploads/`.

---

## 12. Phase 2 (Indicative)

Pitstop decommission & data/function migration · two-way Maximo integration · CRM integration ·
AI (chatbot, analytics) · Accident Management module · Spare-part inventory · Vehicle location count.

---

## 13. File Reference Index

| Concern | Path |
|---------|------|
| DB pools | `src/lib/db.ts` · Prisma `src/server/db.ts` |
| Auth | `src/lib/auth.ts` · mobile `src/lib/mobile/` |
| Field permissions | `src/server/fieldPermissions.ts` (`fc_field_permissions`) |
| Workflow engine | `src/server/workflow/{engine,repository,assignment,types}.ts` + `projections/` |
| Workflow seeds | `scripts/seed-workflow-processes.ts`, `scripts/seed-customer-bill-workflow.ts` |
| Vehicle status | `src/server/status/{statusResolver,transitions}.ts` · `src/server/mutations/vehicleStatusChange.ts` |
| Incentives | `src/server/incentives.ts` |
| Claims/Charges/Bills | `src/server/{customerClaims,customerCharges,customerBills}.ts` |
| Rental events | `src/server/rentalEvents.ts` · voucher `src/server/voucherIssue.ts` |
| Offline | `src/lib/offline/{queue,submitOrQueue,useOfflineQueue,queueDescribe}.ts` · client ids `src/lib/offline/{clientId,useStableClientId}.ts` · cache `src/lib/offline/{idbStorage,queryPersistence}.ts` · sync screen `src/app/m/(app)/sync/` |
| Mailer / FCM / geocode / events | `src/lib/mailer.ts` · `src/server/fcm.ts` · `src/server/geocode.ts` · `src/server/events.ts` |
| Export | `src/app/api/export/[type]/route.ts` |
| Detailing / replacement | `src/app/api/detailing/route.ts` · `src/app/api/fleet/replacements/route.ts` |

---

*Generated from source. Percentages reflect the 2026-06-23 code-verified assessment, not the
signed scope doc.*
