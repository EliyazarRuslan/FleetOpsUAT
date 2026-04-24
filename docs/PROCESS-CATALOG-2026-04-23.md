# FleetOps Command Center — Business Process Catalog

**Date:** 2026-04-23
**Author:** Product Management / Business Process Analysis
**Audience:** Engineering + Operations leadership
**Scope:** Catalog of 20 business workflows (SOPs) that should be implemented on top of the current FleetOps data model, API surface, and UI modules, plus gap analysis and implementation roadmap.

---

## 1. Executive Summary

FleetOps Command Center is a Next.js 16 + Prisma (MSSQL) operational platform wrapping Goldbell Commercial Rental's (GBCR) fleet operations. After deep-inventorying the codebase, **the platform already has the data model, API surface, and UI shells for ~80% of the workflows an operation of this size needs**. What it systematically lacks is the *glue*: a workflow engine, scheduled jobs, SLA tracking, approval chains, notification fan-out beyond toasts/FCM, and persistent audit/reminder feeds.

The strongest areas today:

- **Vehicle lifecycle** — a real state machine (`src/server/status/transitions.ts`) with 8 codes and enforced transitions, fanning events via Socket.io.
- **Breakdown → Recovery → Workshop → Repair-Completed** — the most mature end-to-end flow, with fields for urgency, tow vendor, CCE assignment, recovery sub-state, claim type, workshop-side-effects, and even `section` flip to Repair Completed (`src/app/api/breakdowns/[id]/route.ts`, `src/app/api/workshop/route.ts`).
- **Detailing slot planner** — slot limits (9/9/7), auto-overflow to Wait List, real-time toasts via `detailing:added`, workshop sync side-effect (`src/app/api/detailing/route.ts`).
- **CCE Fleet Listing cascade** — VLOOKUP parity between sub-tabs (LTA, VEP, AVP, FMP, Keys, Recalls, Accidents) and `fc_fleet_listing`, documented in `docs/fleet-cascade-map.md`.
- **Mobile backend** — Field officers submit breakdown reports offline-safe via `/api/mobile/breakdown-reports`; FCM push is wired (`src/server/fcm.ts`).

What's weakest:

- **No scheduler anywhere.** No cron, no queue, no background worker. Reminder/SLA/expiry workflows do not exist.
- **No approval chain.** Quotation approve exists as a single endpoint but no thresholds, no escalation, no emails.
- **No email/SMS.** Only in-app toasts (`src/components/ui/Toast.tsx`) and FCM pushes (`src/server/fcm.ts`). Critical events (customer notifications, insurance handoff, invoice delivery) have no channel.
- **Booking lifecycle is a stub.** `POST /api/bookings` / `PATCH /api/bookings/[id]` only toggles status + flips vehicle status. No quote, no contract, no deposit, no inspection trigger, no invoice, no excess release, no late-return detection.
- **No PDF generation, no e-signature completion, no document storage tier** beyond `src/lib/file-storage.ts` (local disk/uploads).
- **Bookings, Customers, Agreements, Accidents** are modelled via raw MSSQL tables (`bookings`, `fc_customers`, `fc_agreements`, `fc_accident_cases`) not in `prisma/schema.prisma`. This makes workflow code harder to type-check and test.
- **No webhook ingestion.** GBCR Platform, Maximo, Fabric are all read-only pull.
- **Exception engine is passive.** `ExceptionItem` table exists but no detector emits into it — it's a display surface waiting for rules.

The **Top-5 must-build processes** below — booking lifecycle, LTA/compliance expiry monitor, servicing due monitor, accident claim workflow with excess calculation, and deposit/invoice/excess release close-out — each have >80% of underlying data and just need state machinery, a scheduler, and a notification channel. Building those five unlocks ~12 more directly.

---

## 2. Inventory Findings (Phase 1)

### 2.1 Data Model

**Prisma schema** — `prisma/schema.prisma` (741 lines, 27 models). Models authored by FleetOps (writeable) plus `User` which is shared with GBCR Platform (`@@map("users")` — do not recreate).

| Entity | Table | Purpose / Key Fields | Status / Enum-ish | Key Relations |
|---|---|---|---|---|
| **User** | `users` | Shared account, JWT subject | `status` (active/inactive/suspended), `role` (12 values via TS type) | Jobs, WorkshopJobs, Breakdowns, VehicleOverrides, VehicleEvents, ImportBatches |
| **Vehicle** | `vehicles` | Canonical asset. `externalId` → Fabric/Maximo ASSETNUM; `vehicleNumber` unique | `fleetSource` (FABRIC/EXCEL) | Master to every domain sub-module |
| **VehicleOverride** | `fc_vehicle_overrides` | User-editable overrides to Fabric-sourced fields | — | Vehicle (1:1) |
| **VehicleStatus** | `vehicle_statuses` | **State history** (SCD type 2 style), one `isCurrent=true` row per vehicle | `code`: AVAILABLE / REPLACEMENT_OUT / WORKSHOP / SHORT_TERM / PENDING_CLOSE / PENDING_QC / BREAKDOWN / RESERVED | Vehicle, Job |
| **VehicleServicing** | `vehicle_servicing` | Intervals + next/last service date/km | source (EXCEL_IMPORT, etc.) | Vehicle |
| **WorkshopJob** | `workshop_jobs` | WO, mileage in/out, quotation | `status`: CHECK_IN / PENDING / ONGOING / ADDITIONAL_QUOTE / COMPLETED / CANCELLED; `quotationStatus`: PENDING / APPROVED / REJECTED; `repairType`: SERVICING / ACCIDENT_REPAIR / LTA_INSPECTION / GENERAL_REPAIR / BODY_WORK | Vehicle, Job, createdBy |
| **Job** | `jobs` | Dispatch work item | `status`: PENDING / IN_PROGRESS / COMPLETED / PENDING_QC (etc.); `jobType` 17 enums (OPEN_RENTAL, CLOSE_RENTAL, WORKSHOP_SEND, WASH, DETAILING, LTA_INSPECTION, SERVICING, RECOVERY, EXCHANGE, …); `priority`, `driverType` | sourceVehicle, replacementVehicle |
| **ReplacementAssignment** | `fc_replacement_assignments` | Source↔replacement vehicle pairing | `status`: PLANNED / ACTIVE / CLOSED / CANCELLED | Job, two Vehicles |
| **BreakdownCase** | `breakdown_cases` | Full recovery flow | `status`: OPEN / RESOLVED; `severity`: NORMAL/HIGH/CRITICAL; `urgency`: URGENT/NON_URGENT; `recoveryStatus`: DISPATCHED/ONSITE/RECOVERED/CANCELLED; `claimType`: OWN_DAMAGE/THIRD_PARTY | Vehicle, Job, reporter, assignee, Photos |
| **VehicleEvent** | `vehicle_events` | **Event log** (append-only), source of truth for timeline | `eventType` (STATUS_CHANGED, BREAKDOWN_REPORTED, RECOVERY_DISPATCHED, BREAKDOWN_TO_WORKSHOP, JOB_CREATED, REPLACEMENT_ASSIGNED, WASH_SCHEDULED, RECOVERY_*, BREAKDOWN_ESCALATED, etc.) | Vehicle, Job, actor |
| **Photo** | `photos` | Polymorphic: vehicle OR breakdown OR workshop | — | Vehicle/Breakdown/Workshop + uploader |
| **Incentive** | `fc_incentives` | Driver bonuses | `status`: PENDING / APPROVED / PAID | — |
| **ImportBatch / ImportRow** | `import_batches`, `import_rows` | Excel/Fabric import observability | `status`: RUNNING / COMPLETED / FAILED; `mappingStatus` | — |
| **ExceptionItem** | `exception_items` | Ops inbox for data anomalies | `status`: OPEN/RESOLVED; `priority` | Vehicle/Job/Breakdown |
| **LtaInspection** | `fc_lta_inspections` | Statutory LTA inspection schedule | `daysLeft`, `svcDaysLeft`, `status` (free-text), `inspectionDueDate` | Vehicle |
| **AccidentCase** | `fc_accident_cases` | Accident ledger (48 fields). **The big one** for claims | `mxStatus`, `claimType`, free-text `section` (Active Backlog / In Workshop / Repair Completed) | Vehicle |
| **VepRecord** | `fc_vep_records` | Singapore VEP enrolment | `jpjStatus`, `status` | Vehicle |
| **ObuRecord** | `fc_obu_records` | OBU install + cash card | `sortStatus` | Vehicle |
| **MalaysiaVep** | `fc_malaysia_vep` | MY border permit | `vepStatus`, `expiryDate` | — |
| **VehicleKeyRecord** | `fc_vehicle_keys` | Keys held / missing | `missingKey` | Vehicle |
| **CarTrackRecord** | `fc_car_track` | Cartrack tracker contract | `contractState` | — |
| **AvpRecord** | `fc_avp_records` | AVP tracker due dates | `daysToDue` | Vehicle |
| **RecallCampaign** | `fc_recall_campaigns` | OEM recalls | `appointmentBooked` | Vehicle |
| **CceAssignment** | `fc_cce_assignments` | Sales → CCE owner, tow vendor | — | — (keyed by salesman name) |
| **FmpRecord** | `fc_fmp_records` | Workshop FMP servicing | `cannotMiss` | Vehicle |
| **MobileUser** | `mobile_users` | Field officer accounts (separate JWT) | `role` (FIELD_OFFICER default), `active` | Devices, BreakdownReports |
| **MobileDevice** | `mobile_devices` | FCM token registry | — | MobileUser |
| **BreakdownReport** | `breakdown_reports` | Mobile-first incident form (~30 fields) | — | MobileUser, BreakdownCase, Photos |
| **BreakdownReportPhoto** | `breakdown_report_photos` | — | — | Report |

**Raw-SQL-only tables (not in schema.prisma)** — accessed via `getPool()` / `getReadPool()` in `src/app/api/**`:

| Table | Used by | Purpose |
|---|---|---|
| `bookings` | `src/app/api/bookings/route.ts`, `src/app/api/availability/route.ts` | Rental bookings. Columns: id, assetnum, customer_name, customer_code, start_date, end_date, status (PENDING/CONFIRMED/ACTIVE/COMPLETED/CANCELLED), daily_rate, total_amount, notes, created_by, updated_by |
| `fc_customers` | `src/app/api/customers/route.ts` | Customer directory — imported from Fabric (Maximo `pluspcustomer`). Columns: customer_code, customer_name, address, phone, email, agreement_count, earliest_start, latest_end, agreements, salesman |
| `fc_agreements` | `src/app/api/customers/[code]/agreements/route.ts` | Active rental agreements (Maximo mirror). 25+ columns including `third_party_excess`, `own_damage_excess`, `malaysia_excess`, `windscreen_excess`, `deposit_amount`, `liquidated_damage`, `airside_insurance`, `collision_damage`, `personal_accident_insurance`, `gst_rate`, `asset_registration_no`. See `prisma/migrations/202604210900_add_agreement_excess_and_vehicle_info/`. |
| `fc_fleet_listing` | many | "Coordinator's master list" — wide denormalised table; VLOOKUP cascade target (`docs/fleet-cascade-map.md`) |
| `fc_detailing_jobs` | `src/app/api/detailing/route.ts` | Slot-based daily detailing jobs |
| `fc_pickup_runners` | `src/app/api/settings/pickup-runners/**` | Directory of pickup runners (auto-ensured via DDL-if-not-exists) |
| `fc_field_permissions` | `src/server/fieldPermissions.ts` | Field-level RBAC matrix |
| `fc_audit_log` | `src/server/audit.ts`, `src/app/api/audit/route.ts` | Full change audit trail |
| `inspections`, `inspection_damages`, `inspection_photos`, `inspection_signatures` | `src/app/api/inspections/**` | Pre-rental / post-return / ad-hoc inspections with damage pins and signature canvas |
| `quotations`, `quotation_items` | `src/app/api/quotations/**` (via `getPlatformPool()`) | Quotation engine (draft → sent → approved/rejected) — lives in GBCR Platform DB |
| `incentives` | `src/app/api/incentives/**` (via `getPlatformPool()`) | Platform-wide incentives ledger (separate from `fc_incentives`) |

**Integration surfaces:**

- **Fabric lakehouse** (`src/server/fabric/sync.ts`, `src/lib/fabric-auth.ts`): Azure AD → Fabric SQL endpoint → reads Maximo `ASSET` table for vehicle master; reads `pluspagreement` / `pluspcustomer` for customer/agreement master (`scripts/import-customers-fabric.ts`).
- **Maximo** (`src/lib/maxdb.ts`, `getMaxPool()`): direct connection to `GBMXDB01V` used by AI chat context and fleet stats.
- **GBCR Platform DB** (`src/lib/platformdb.ts`, `getPlatformPool()`): hosts `quotations`, `incentives`, some customer agreement columns.
- **Local FleetOps DB** (`src/lib/db.ts`): all `fc_*` tables + Prisma-owned.
- **Anthropic / OpenAI**: AI chat + fleet analysis.
- **Firebase FCM** (`src/server/fcm.ts`): mobile push.

**Sync scripts** (`scripts/`):

- `import-customers-fabric.ts`, `import-vehicles-fabric.ts` — Fabric → local.
- `import-accidents.ts`, `import-detailing-list.ts`, `import-fleet-domains.ts`, `import-fleet-listing.ts`, `import-jobs.ts`, `import-replacement-status.ts`, `import-servicing.ts`, `import-vehicles.ts` — Excel → local.
- No on-demand sync endpoint except `POST /api/fabric/sync` (super_admin only).

### 2.2 API Surface (85 route files)

Grouped by domain with methods and role requirements:

| Group | Routes | Verbs | Auth / Role |
|---|---|---|---|
| **Auth** | `/api/auth/login`, `/logout`, `/me`, `/change-password`, `/sso`, `/sso/callback` | POST / GET | public (login/logout); auth required otherwise |
| **Command Center** | `/api/command-center` | GET | auth |
| **Daily planner** | `/api/daily-planner`, `/api/slots` | GET | auth |
| **Fleet (master)** | `/api/fleet` (GET/PATCH), `/api/fleet/[id]` (GET/PATCH), `/api/fleet/[id]/override` (POST), `/api/fleet/[id]/status` (POST), `/api/fleet/dashboard` (GET), `/api/fleet/vehicle-lookup` (GET) | — | auth |
| **Fleet (CCE sub-modules)** | `/api/fleet/accidents`, `/avp`, `/car-track`, `/cce-assignment`, `/fmp`, `/lta-inspections`, `/my-vep`, `/obu`, `/recalls`, `/replacements`, `/vehicle-keys`, `/vep` | GET / POST / PATCH | auth, field-permission filtered per role |
| **Bookings** | `/api/bookings` (GET/POST), `/api/bookings/[id]` (PATCH) | — | auth — no role gate |
| **Availability** | `/api/availability` | GET | auth |
| **Quotations** | `/api/quotations` (GET/POST), `/api/quotations/[id]` (GET/PATCH), `/api/quotations/[id]/approve` (POST) | — | auth; approve gated to super_admin/branch_manager/finance/cce |
| **Breakdowns** | `/api/breakdowns` (GET/POST), `/api/breakdowns/[id]` (PATCH) | — | auth |
| **Jobs** | `/api/jobs` (GET/POST), `/api/jobs/[id]` (PATCH) | — | auth |
| **Workshop** | `/api/workshop` (GET/POST/PATCH), `/api/workshop/reset` (POST), `/api/workshop/sync-from-detailing` (POST) | — | auth; `/workshop` UI gated to super_admin/branch_manager/workshop_staff |
| **Detailing** | `/api/detailing` (GET/POST/PATCH) | — | auth, field-permission filtered |
| **Servicing** | `/api/servicing` (GET) | — | auth |
| **Replacements** | `/api/replacements` (GET/POST), `/api/replacements/[id]` (PATCH) | — | auth |
| **Repair-completed** | `/api/repair-completed` (GET) | — | auth |
| **Inspections** | `/api/inspections` (GET/POST), `/api/inspections/[id]` (GET/PATCH), `/submit` (POST), `/signature` (POST/GET), `/damages` (GET/POST), `/damages/[id]` (PATCH/DELETE), `/photos` (POST) | — | super_admin/branch_manager/rental_officer/inspector |
| **Wash jobs** | `/api/wash-jobs` (GET/POST) | — | UI gated to super_admin/branch_manager/wash_vendor |
| **Traffic** | `/api/traffic` (GET) | — | UI gated to super_admin/branch_manager/traffic_controller |
| **Incentives** | `/api/incentives` (GET/POST), `/api/incentives/[id]` (PATCH) | — | auth |
| **Customers** | `/api/customers` (GET), `/api/customers/[code]/agreements` (GET) | — | auth (read-only) |
| **Analytics / AI** | `/api/analytics`, `/api/ai/chat`, `/api/ai/anomalies`, `/api/ai/forecast`, `/api/ai/maintenance`, `/api/chat` | GET / POST | auth; analytics UI gated to super_admin/branch_manager/finance |
| **Audit** | `/api/audit` | GET | auth |
| **Settings** | `/api/settings/users`, `/users/[id]`, `/field-permissions` (GET/POST), `/modules`, `/pickup-runners`, `/pickup-runners/[id]` | CRUD | super_admin |
| **Files / uploads** | `/api/uploads` (POST), `/api/uploads/[id]` (GET), `/api/files/[...path]` (GET) | — | auth |
| **Fabric** | `/api/fabric/sync` | POST | super_admin |
| **Export** | `/api/export/[type]` (GET) | — | auth |
| **Vouchers** | `/api/vouchers/[id]` | GET | auth |
| **Me** | `/api/me/permissions` | GET | auth |
| **Mobile** (separate JWT via `getMobileUserFromRequest`) | `/api/mobile/auth/login`, `/devices/register`, `/assignments`, `/breakdown-reports` (POST), `/breakdown-reports/[id]/photos` (POST) | — | mobile JWT, 30-day expiry |

### 2.3 UI Modules (17 pages)

All under `src/app/(dashboard)/*/page.tsx`. Layout is `src/app/(dashboard)/layout.tsx`; global providers include React Query, Socket.io connector, Toast, AI chat dock.

| Page | Type | Primary users |
|---|---|---|
| `/command-center` | Real-time wallboard (hero metrics, dispatch, breakdown, replacement pool, exceptions, live feed) | CS, rental officer, branch manager, traffic controller |
| `/fleet` | CRUD + nested CCE sub-tabs (Accidents / LTA / VEP / OBU / Keys / AVP / Recalls / FMP / CCE Assignment / CarTrack) | CCE, branch manager, super admin |
| `/bookings` | CRUD + Gantt-style timeline of rentals | Rental officer, CS |
| `/customers` | Read-only directory + agreements drill-down | CS, CCE |
| `/quotations` | CRUD + approve/reject | Finance, CCE |
| `/workshop` | CRUD + status flow (CHECK_IN → PENDING → ONGOING → ADDITIONAL_QUOTE → COMPLETED) | Workshop staff |
| `/recoveries` | Breakdown + recovery workflow board | Recovery team, traffic controller |
| `/repair-completed` | Read-only accident cases closed | Finance, CCE |
| `/replacements` | Replacement pool + assignment | Traffic, rental officer |
| `/traffic` | Per-driver dispatch board (PIC grouping + incentives per day) | Traffic controller |
| `/wash-jobs` | CRUD for wash scheduling | Wash vendor |
| `/inspections`, `/inspections/[id]` | Pre/post-rental inspection with photos, damages, signature | Inspector, rental officer |
| `/incentives` | Driver bonus ledger | Finance, super admin |
| `/analytics` | KPI dashboard (LTA, accidents, servicing, VEP, AVP, replacement, CCE workload, top models) | Finance, branch manager |
| `/ai` | AI chat / fleet analysis | all |
| `/settings` | Users, field permissions, modules, pickup runners | super admin only |

No dedicated `/accidents` page — accidents surface in `/fleet` as a sub-tab plus `/recoveries` and `/repair-completed` as life-cycle destinations. There is no dedicated `/drivers` page — drivers are represented only as `coordinatorName` strings on jobs.

### 2.4 Roles (12)

From `src/types/auth.ts` and `src/lib/roles.ts`:

| Role | Route gates | Typical use |
|---|---|---|
| `super_admin` | all routes | owners, IT |
| `branch_manager` | `/settings` (read via UI), `/analytics`, `/traffic`, `/workshop`, `/wash-jobs`, `/recoveries` | line manager |
| `customer_service` | Command Center | front desk |
| `rental_officer` | Command Center, Inspections | sales |
| `inspector` | Inspections | QC/inspection staff |
| `driver` | — (no UI gate in `src/proxy.ts`) | drivers (web unused currently) |
| `finance` | `/analytics`, quotation approve | finance team |
| `recovery_team` | `/recoveries` | tow/recovery |
| `traffic_controller` | `/traffic`, `/recoveries`, Command Center | dispatch |
| `workshop_staff` | `/workshop` | workshop |
| `wash_vendor` | `/wash-jobs` | external wash partner |
| `cce` | Fleet CCE tabs, quotation approve | CCE owner |

Field-level permissions layered on top via `fc_field_permissions` + `filterEditableFields` (super_admin bypasses).

### 2.5 Real-time + Events

**Socket.io channels** (`src/server/events.ts`, `src/server/socket.ts`, port 3002):

| Channel | Emitted by | Client invalidates |
|---|---|---|
| `breakdown:new` | `POST /api/breakdowns` | `command-center`, `breakdowns` |
| `breakdown:updated` | `PATCH /api/breakdowns/[id]` | `command-center`, `breakdowns`, `fleet` |
| `status:changed` | `changeVehicleStatus()` mutation | `fleet`, `command-center`, `availability` |
| `job:created` | `POST /api/jobs` | `command-center`, `jobs`, `slots` |
| `job:updated` | `PATCH /api/jobs/[id]` | `command-center`, `jobs`, `slots` |
| `workshop:updated` | `PATCH /api/workshop` (not currently wired) | `workshop`, `fleet`, `command-center` |
| `fleet:updated` | `PATCH /api/fleet/[id]/override` (not currently wired) | `fleet` |
| `detailing:added` | `POST /api/detailing` | `detailing`, `command-center` + top-right toast (except self-echo) |

**FCM push** (`src/server/fcm.ts`): `sendPushToUser()`, triggered on breakdown report (`breakdown.assigned` type). Not used for any other event yet.

**`VehicleEvent` log** (`vehicle_events`) is written by many places — `STATUS_CHANGED`, `BREAKDOWN_REPORTED`, `RECOVERY_DISPATCHED`, `BREAKDOWN_TO_WORKSHOP`, `BREAKDOWN_RESOLVED`, `RECOVERY_*`, `BREAKDOWN_ESCALATED`, `JOB_CREATED`, `REPLACEMENT_ASSIGNED`, `WASH_SCHEDULED` — but it's a passive audit log, not a reactive bus.

### 2.6 Cross-system Data Flows

- **Fabric → FleetOps**: asset master (daily / manual via `POST /api/fabric/sync`), customer+agreements (manual via `scripts/import-customers-fabric.ts`), accident rows (via `scripts/import-accidents.ts`).
- **Maximo → FleetOps**: indirectly via Fabric mirror; AI chat pulls live stats via `getMaxPool()`.
- **FleetOps internal cascade** (VLOOKUP emulation, `docs/fleet-cascade-map.md`): editing an accident, CCE assignment, VEP, FMP, AVP, LTA, Keys, Recalls record cascades into `fc_fleet_listing.<matching_column>` via a side-effect SQL in each PATCH handler.
- **Detailing ↔ Workshop**: `src/server/sync/detailingToWorkshop.ts` — creates matching `workshop_jobs` row when `send_to_workshop` flipped on a detailing job.
- **Accident ↔ Workshop**: `section='In Workshop'` creates a `workshop_jobs` ACCIDENT_REPAIR row; completing the workshop job flips accident `section='Repair Completed'`.
- **Bookings ↔ Vehicle status**: `PATCH /api/bookings/[id]` flips vehicle status `RESERVED → SHORT_TERM → PENDING_CLOSE → AVAILABLE`.
- **Mobile breakdown report → BreakdownCase**: `POST /api/mobile/breakdown-reports` creates a `BreakdownReport` and optionally links to a `BreakdownCase`.

### 2.7 External docs (context used)

- `docs/ARCHITECTURE.md` — full system architecture + future integration plans (Maximo OSLC, DocuSign).
- `docs/MIGRATION_PLAN.md` — Sheets → DB one-way migration plan (4 workbooks, ~13 in-scope tabs, new `RentalAgreement` + `ManpowerPlan` models planned).
- `docs/UI-POLISH-AUDIT-2026-04-22.md` — UI consistency audit (typography, spacing, badges, icons).
- `docs/fleet-cascade-map.md` — VLOOKUP cascade contract.
- `docs/MOBILE_API.md` + `docs/MOBILE_APP.md` — mobile API contract + app blueprint.
- `docs/BACKUP_RUNBOOK.md`, `docs/CUTOVER_RUNBOOK.md`, `docs/INCIDENT_PLAYBOOK.md`, `docs/DATA_GOVERNANCE.md`, `docs/SLO.md` — operations runbooks.
- `docs/VLOOKUP_MAP.md`, `docs/FCM_SETUP.md`, `docs/openapi.yaml`.

---

## 3. Gap Analysis (Phase 2)

Gaps are the wedges between "data model + UI exist" and "end-to-end workflow operates without a spreadsheet". For each:

### G-1. Booking lifecycle is 20% complete

- **There**: `bookings` table, `POST /api/bookings`, `PATCH /api/bookings/[id]` transitions PENDING → CONFIRMED → ACTIVE → COMPLETED → CANCELLED and calls `changeVehicleStatus()`.
- **Missing**: no quote, no deposit capture, no excess calculation pull from `fc_agreements`, no e-signature contract, no auto-scheduled pre-rental inspection, no scheduled post-rental inspection trigger on `COMPLETED`, no invoice PDF, no late-return detection, no customer email/SMS.
- **Roles involved**: rental_officer, customer_service, finance, inspector, branch_manager.

### G-2. Accident claim end-to-end is fragmented

- **There**: `fc_accident_cases` (48 fields incl. `mx_accident_no`, claim type, excess amounts, workshop, dates), workshop-side-effect, `section` transitions (Active Backlog → In Workshop → Repair Completed), VLOOKUP cascade to fleet listing, excess columns now in `fc_agreements`.
- **Missing**: no customer-facing excess calculation ("you owe $X"), no undertaking letter PDF generation (`undertaking_letter` field exists but is free-text), no insurance surveyor SLA tracking (`surveyor_given_day` exists, no alarm), no third-party insurance claim submission, no vehicle-ready notification, no excess invoice handoff to finance.
- **Roles involved**: cce, customer_service, workshop_staff, finance, branch_manager.

### G-3. Compliance/expiry monitoring is inert

- **There**: `LtaInspection.daysLeft`, `VepRecord`, `MalaysiaVep.expiryDate`, `AvpRecord.daysToDue`, `CarTrackRecord.contractEnd`, `RecallCampaign.appointmentBooked`, `road_tax_expiry` on LTA.
- **Missing**: no scheduler to recompute `daysLeft`, no reminder emails/pushes at T-30/T-14/T-7/T-1/T-0, no auto-creation of LTA_INSPECTION jobs, no escalation chain for expired items, no dashboard aggregating all expiry types into one reminder inbox.
- **Roles involved**: cce, workshop_staff, branch_manager.

### G-4. Servicing-due is visible but not actionable

- **There**: `VehicleServicing.nextServiceDate/nextServiceKm`, `servingAlertLevel` computation (`src/server/servicing/alertLevel.ts`), Command Center shows counts.
- **Missing**: no scheduled recompute, no automatic SERVICING job creation, no booking-aware scheduling (don't schedule a service while rented out), no CCE assignment on auto-created jobs, no customer notification.
- **Roles involved**: workshop_staff, cce, traffic_controller.

### G-5. Workshop quotation approval is a single button

- **There**: `WorkshopJob.quotationAmount`, `quotationStatus` PENDING/APPROVED/REJECTED, `quotationNotes`.
- **Missing**: no threshold-based routing (e.g. <$500 auto-approve, $500–$2000 branch_manager, >$2000 finance), no email to customer for recoverable claims, no re-quote trigger when status flips to ADDITIONAL_QUOTE, no approval audit summary.
- **Roles involved**: branch_manager, finance, workshop_staff, cce, customer.

### G-6. Replacement matching is manual

- **There**: `ReplacementAssignment` with source+replacement vehicle, `PLANNED → ACTIVE → CLOSED` transitions, availability check via `/api/availability`.
- **Missing**: no auto-match by vehicle class/type on breakdown creation, no geographic proximity, no exchange job auto-creation, no swap inspection, no handoff job to delivery runner.
- **Roles involved**: traffic_controller, recovery_team, rental_officer.

### G-7. Inspections don't trigger anything

- **There**: `inspections` with type (pre_rental/post_return/ad_hoc), damages sub-table, photos, signatures; status `draft → in_progress → submitted → reviewed → approved / disputed / void`.
- **Missing**: submitting doesn't transition the booking, doesn't open a workshop job for new damage, doesn't fire excess billing, doesn't auto-create next flow step; no SLA on `reviewed`.
- **Roles involved**: inspector, rental_officer, finance.

### G-8. Driver / runner is a free-text string

- **There**: `Job.coordinatorName`, `fc_pickup_runners` directory, traffic controller view groups by PIC.
- **Missing**: no driver model, no shift roster, no availability check, no workload balancing, no incentive auto-compute per completed job, no no-show escalation.
- **Roles involved**: traffic_controller, driver, branch_manager.

### G-9. Customer onboarding is fully external

- **There**: `fc_customers` pulled from Fabric; customer directory read-only in UI.
- **Missing**: no lead capture, no KYC, no first-booking workflow, no contract setup wizard, no onboarding SLA.
- **Roles involved**: customer_service, rental_officer, finance.

### G-10. Exception engine is a display-only inbox

- **There**: `ExceptionItem` table with status/priority/type, Command Center aggregates open exceptions by type.
- **Missing**: no detector emits exceptions (no stale-record sweep, no overdue-return sweep, no missing-photo sweep, no SLA-breach sweep).
- **Roles involved**: all.

### G-11. Daily ops checklists don't exist

- **Missing entirely**: no shift-open / shift-close, no end-of-day reconciliation (confirm every rental out → returned, every breakdown triaged, every replacement accounted for), no morning standup brief.
- **Roles involved**: traffic_controller, branch_manager, customer_service.

### G-12. No data quality governance

- **There**: `ImportBatch` + `ImportRow` for audit.
- **Missing**: no duplicate detection, no orphan detection (vehicle with no status, customer with no agreement, job with no vehicle), no stale-record flagging.
- **Roles involved**: super_admin, branch_manager.

### G-13. Scheduled reporting absent

- **There**: `/analytics` real-time dashboard.
- **Missing**: no scheduled PDF/Excel exports (daily standup pack, weekly ops pack, monthly P&L), no email delivery.
- **Roles involved**: branch_manager, finance.

### G-14. Decommissioning flow absent

- **Missing entirely**: when a vehicle is sold or written off, there's no workflow — no final mileage capture, no key return, no de-activation of agreements, no OBU/cartrack contract termination.
- **Roles involved**: super_admin, cce, finance.

### G-15. Incentive payout not reconciled to payroll

- **There**: two disjoint `incentives` tables (`fc_incentives` Prisma-owned, `incentives` in Platform DB via `getPlatformPool()`), `status: PENDING / APPROVED / PAID`.
- **Missing**: no approve-in-batch UI, no export to payroll, no monthly close cutoff.
- **Roles involved**: finance, branch_manager, driver.

---

## 4. Process Catalog (Phase 3)

20 processes. Each references existing file paths where possible.

---

### P-01 Rental Booking Lifecycle

- **Category**: Booking
- **Trigger**: Manual (customer_service enters) OR GBCR Platform webhook (future).
- **Roles involved**: customer_service, rental_officer, finance, inspector, driver, cce.
- **State machine**:
  `DRAFT → QUOTED → CONFIRMED → DISPATCH_SCHEDULED → ACTIVE → PENDING_RETURN → INSPECTED → CLOSED`
  with branches `→ CANCELLED` from any pre-ACTIVE state and `→ DISPUTED` from `INSPECTED`.
  Currently only `PENDING → CONFIRMED → ACTIVE → COMPLETED / CANCELLED` lives in `src/app/api/bookings/[id]/route.ts:8`.
- **Steps**:
  1. CS drafts booking with customer + vehicle class → availability check via `/api/availability`.
  2. Generate quote with daily rate × days + GST + deposit + excess terms pulled from `fc_agreements` (malaysia/windscreen/own_damage/third_party).
  3. Customer confirms; deposit captured.
  4. System auto-assigns vehicle from `/api/availability`, creates `OPEN_RENTAL` Job, transitions vehicle `AVAILABLE → RESERVED`.
  5. Dispatch scheduled → delivery runner assigned; pre-rental inspection auto-created (`inspections` with `inspection_type='pre_rental'`).
  6. On activation → `changeVehicleStatus(SHORT_TERM)`, log `VehicleEvent('RENTAL_ACTIVATED')`.
  7. End-of-term → job created `CLOSE_RENTAL`; post-return inspection auto-created.
  8. Inspector submits; if damage → excess calc triggers workshop job + invoice line.
  9. Vehicle transitions `SHORT_TERM → PENDING_CLOSE → PENDING_QC → AVAILABLE`.
  10. Deposit released or applied; final invoice rendered.
- **Data touched**: `bookings`, `Job`, `VehicleStatus`, `VehicleEvent`, `inspections`, `fc_agreements` (read), `WorkshopJob` (conditional), `Photo`.
- **APIs**: `POST /api/bookings`, `PATCH /api/bookings/[id]`, `POST /api/jobs`, `POST /api/inspections`, `POST /api/inspections/[id]/submit`, `POST /api/workshop`.
- **SLA**: confirm within 4 hrs of quote; dispatch 2 hrs before start time; inspection within 2 hrs of return.
- **Notifications**: customer email (confirmation, dispatch, return, invoice); socket `job:created`; FCM push to runner; toast on CS screen.
- **Integrations**: Fabric (agreement excess), GBCR Platform (customer master), email provider (new).
- **Missing pieces**: extended state machine, quote generator, deposit capture, pre/post-rental inspection auto-trigger, invoice PDF, late-return detector, email provider, customer portal link for e-sign.
- **Priority**: P0. **Effort**: XL.

---

### P-02 Vehicle Availability & Reservation Conflict Detection

- **Category**: Vehicle
- **Trigger**: On-demand (availability query); background nightly conflict sweep.
- **Roles involved**: rental_officer, customer_service, traffic_controller.
- **State machine**: Vehicle status (`transitions.ts`) + reservation windows on `bookings`.
- **Steps**:
  1. Query `/api/availability` with `type`, `from`, `to`, `q`.
  2. Exclude vehicles whose `VehicleStatus.isCurrent` is in NON_AVAILABLE_STATUSES (`src/server/status/transitions.ts:45`).
  3. Exclude vehicles already booked in `[from,to)` in `bookings` table (currently done).
  4. Add: exclude vehicles with planned servicing / LTA inspection inside the window (`VehicleServicing.nextServiceDate`, `LtaInspection.inspectionDueDate`).
  5. Add: exclude vehicles with open recalls (`RecallCampaign.appointmentBooked` empty).
  6. Add: flag conflicts where a booking overlaps with a workshop job or breakdown case.
  7. Nightly job posts `ExceptionItem` for any conflicts detected.
- **Data touched**: `vehicles`, `vehicle_statuses`, `bookings`, `vehicle_servicing`, `fc_lta_inspections`, `fc_recall_campaigns`, `exception_items`, `workshop_jobs`, `breakdown_cases`.
- **APIs**: `GET /api/availability`, new `GET /api/exceptions` (list), new cron.
- **SLA**: conflict detection < 1 min lag.
- **Notifications**: toast to traffic_controller on conflict found.
- **Integrations**: none (internal).
- **Missing pieces**: servicing/LTA/recall filtering in availability; nightly sweep; exception emitter.
- **Priority**: P1. **Effort**: M.

---

### P-03 Vehicle Lifecycle State Machine Hardening

- **Category**: Vehicle
- **Trigger**: Every mutation that calls `changeVehicleStatus()`.
- **Roles involved**: all operational roles.
- **State machine**: `AVAILABLE ↔ REPLACEMENT_OUT / WORKSHOP / SHORT_TERM / PENDING_CLOSE / BREAKDOWN / RESERVED`, with `PENDING_QC` as post-workshop QA and `PENDING_CLOSE` as pre-close buffer (`src/server/status/transitions.ts`).
- **Steps**:
  1. On any transition, resolve current + new code.
  2. Validate via `canTransition(from, to)`.
  3. Close current `VehicleStatus` row (isCurrent=false, expiresAt=now), open new one.
  4. Write `VehicleEvent(STATUS_CHANGED)`.
  5. Emit `status:changed` socket event.
  6. Add: transition to PENDING_QC requires QC job creation. Add: PENDING_CLOSE transitions require open booking close-out.
- **Data touched**: `vehicle_statuses`, `vehicle_events`.
- **APIs**: internal `changeVehicleStatus()` (`src/server/mutations/vehicleStatusChange.ts`).
- **SLA**: transition latency < 200ms.
- **Notifications**: socket only.
- **Integrations**: none.
- **Missing pieces**: add QC job auto-create on PENDING_QC; enforce PENDING_CLOSE requires matching booking in ACTIVE status; bi-directional test coverage.
- **Priority**: P1. **Effort**: S.

---

### P-04 Breakdown → Recovery → Workshop → Close

- **Category**: Accident / Recovery
- **Trigger**: `POST /api/breakdowns` (web) OR `POST /api/mobile/breakdown-reports` (field officer) OR driver calling customer service.
- **Roles involved**: recovery_team, traffic_controller, cce, workshop_staff, customer_service, branch_manager.
- **State machine**:
  `OPEN → (auto-assign urgency URGENT/NON_URGENT) → recoveryStatus: DISPATCHED → ONSITE → RECOVERED | CANCELLED → RESOLVED (optionally → workshop)` (`src/app/api/breakdowns/[id]/route.ts:25`).
- **Steps**:
  1. Report breakdown (web form or mobile app) → auto-look-up CCE owner from `fc_fleet_listing`, auto-set urgency by severity + towRequired.
  2. Transition vehicle → `BREAKDOWN`; FCM push to assignee; socket `breakdown:new`.
  3. Recovery team dispatched → `recoveryStatus='DISPATCHED'`.
  4. On-site → `ONSITE`.
  5. Recovered → `RECOVERED` — with option to route to replacement or workshop.
  6. If workshop: `PATCH /api/breakdowns/[id]` with `sendToWorkshop=true` → creates `WorkshopJob` ACCIDENT_REPAIR, transitions vehicle WORKSHOP.
  7. Workshop completes → vehicle → PENDING_QC; accident case `section='Repair Completed'`.
- **Data touched**: `breakdown_cases`, `breakdown_reports` (mobile), `workshop_jobs`, `vehicle_statuses`, `fc_accident_cases` (section flip), `vehicle_events`, `photos`.
- **APIs**: `POST/PATCH /api/breakdowns`, `PATCH /api/workshop`, `POST /api/mobile/breakdown-reports`, FCM.
- **SLA**: URGENT acknowledged within 5 min; dispatched within 15 min; on-site within 45 min.
- **Notifications**: FCM push (`src/server/fcm.ts`), socket `breakdown:new`/`breakdown:updated`. **Missing**: customer SMS, insurance surveyor email, branch manager escalation if SLA breached.
- **Integrations**: GBCR tow vendor (external), insurance (external).
- **Missing pieces**: SLA timer + breach alert, customer SMS, insurance notifier, auto-match replacement (P-06).
- **Priority**: P0 for SLA add, otherwise strong. **Effort**: M.

---

### P-05 Accident Claim & Excess Collection

- **Category**: Accident
- **Trigger**: Accident case created (`POST /api/fleet/accidents`) OR breakdown resolves to workshop with repairType=ACCIDENT_REPAIR.
- **Roles involved**: cce, customer_service, finance, workshop_staff, branch_manager.
- **State machine**:
  `Active Backlog → In Workshop → Repair Completed → Claim Submitted → Insurance Paid | Customer Billed → Closed` (currently only first three states exist in `section`).
- **Steps**:
  1. Accident logged — CCE owner auto-populated from fleet listing, `claimType` selected (OWN_DAMAGE / THIRD_PARTY / NC_OD / NC_TP).
  2. Compute excess: pull `own_damage_excess` / `third_party_excess` / `malaysia_excess` / `windscreen_excess` from `fc_agreements` matching `asset_num`.
  3. Generate undertaking letter PDF (signed by customer before repair starts).
  4. Workshop repairs → `workshop_jobs` completes.
  5. If claim recoverable → submit to insurer (surveyor given day recorded); follow-up on `surveyor_given_day` SLA.
  6. Insurance paid → net excess to customer → invoice line created in GBCR Platform DB.
  7. Customer pays → case `Closed`.
- **Data touched**: `fc_accident_cases`, `fc_agreements` (read for excess), `workshop_jobs`, `quotations` (for surveyor quotes), Platform DB invoices.
- **APIs**: `POST/PATCH /api/fleet/accidents`, `POST /api/quotations`, `POST /api/quotations/[id]/approve`, new `POST /api/accidents/[id]/undertaking-letter` (PDF generator), new `POST /api/accidents/[id]/submit-claim`.
- **SLA**: undertaking letter before repair start; surveyor SLA per `surveyor_given_day`; insurance submission within 7 days.
- **Notifications**: email to customer with excess calculation + undertaking letter; email to insurer with claim pack; email to finance on close-out.
- **Integrations**: insurance carrier portal (external), email, PDF generator (new).
- **Missing pieces**: PDF generator; claim submission integration; SLA timer on `surveyor_given_day`; excess invoice handoff.
- **Priority**: P0. **Effort**: L.

---

### P-06 Replacement Vehicle Dispatch

- **Category**: Vehicle
- **Trigger**: Breakdown case created with `replacementNeeded=true` (mobile report) OR manual request.
- **Roles involved**: traffic_controller, recovery_team, driver, customer_service, cce.
- **State machine**:
  `REQUESTED → MATCHED → PLANNED → ACTIVE → CLOSED` on `ReplacementAssignment`.
- **Steps**:
  1. On breakdown with `replacementNeeded=true`, auto-query `/api/availability` filtered by matching vehicle class.
  2. Rank by proximity (location), availability, not-already-assigned.
  3. Surface candidates to traffic_controller for one-click match.
  4. Create `ReplacementAssignment(status=PLANNED)` + `REPLACEMENT_DELIVERY` Job.
  5. Replacement vehicle transitions `AVAILABLE → REPLACEMENT_OUT`; source vehicle already `BREAKDOWN` / `WORKSHOP`.
  6. Driver delivers; assignment → ACTIVE.
  7. Source vehicle returns from workshop → trigger swap job; replacement returns → `CLOSED`.
- **Data touched**: `fc_replacement_assignments`, `jobs`, `vehicle_statuses`, `vehicle_events`.
- **APIs**: `POST /api/replacements`, `PATCH /api/replacements/[id]`, `GET /api/availability`, new `POST /api/replacements/[id]/swap`.
- **SLA**: match within 30 min; deliver within 2 hrs.
- **Notifications**: socket `status:changed`; FCM to driver; customer SMS with ETA.
- **Integrations**: none.
- **Missing pieces**: auto-match ranking; swap job flow; customer SMS.
- **Priority**: P1. **Effort**: M.

---

### P-07 Workshop Work Order (Intake → QC Release)

- **Category**: Workshop
- **Trigger**: Workshop check-in (`POST /api/workshop`) OR breakdown/accident side-effect OR detailing sync.
- **Roles involved**: workshop_staff, cce, branch_manager, finance, customer (via quote approval).
- **State machine**:
  `CHECK_IN → PENDING → ONGOING → (ADDITIONAL_QUOTE ↔ ONGOING) → COMPLETED | CANCELLED` (`src/app/api/workshop/route.ts:20`).
- **Steps**:
  1. Check-in: mileage in, repair type, workshop name, estimated ready date.
  2. PENDING awaits parts/quote; ONGOING when repair begins.
  3. Quotation amount + status (PENDING/APPROVED/REJECTED) — if > threshold route to approval chain (missing).
  4. ADDITIONAL_QUOTE state pauses work until customer approval.
  5. COMPLETED → mileage out → auto-transition vehicle to `PENDING_QC` → QC job auto-created.
  6. If repairType=ACCIDENT_REPAIR → flip `fc_accident_cases.section='Repair Completed'`.
- **Data touched**: `workshop_jobs`, `vehicle_statuses`, `fc_accident_cases`, `quotations`.
- **APIs**: `POST/PATCH /api/workshop`, `POST /api/workshop/sync-from-detailing`, `POST /api/workshop/reset`.
- **SLA**: quote within 24 hrs of check-in; completion per `estimatedReadyAt`.
- **Notifications**: socket `workshop:updated` (emitter not currently wired — **missing**); customer email on quote; finance email on completion > $X.
- **Integrations**: none yet; future Maximo WO creation (see `ARCHITECTURE.md` §11).
- **Missing pieces**: quote approval chain (thresholds); customer email; socket emitter not hooked to `PATCH /api/workshop`; QC job auto-create.
- **Priority**: P0 (approval + QC hookup). **Effort**: M.

---

### P-08 Detailing Slot Planner

- **Category**: Detailing / Operations
- **Trigger**: Manual (`POST /api/detailing`) — auto-overflow to WAITLIST.
- **Roles involved**: cce, customer_service, traffic_controller, wash_vendor.
- **State machine**:
  Slot state per job: time_slot in {0930, 1130, 1330, RETURNS, WAITLIST, BREAKDOWN}; status (`src/app/api/detailing/route.ts:37`).
- **Steps**:
  1. CS adds detailing job with vehicle + desired slot.
  2. Enforce slot limits 9/9/7 (`SLOT_LIMITS` in `route.ts:160`); overflow → WAITLIST.
  3. Broadcast `detailing:added` socket event with toast.
  4. If `sendToWorkshop=true` → sync to `workshop_jobs` via `syncDetailingToWorkshop()`.
  5. At slot time, driver picks up vehicle; detailing begins; status advances.
  6. End of day close-out (missing today): unused slots auto-released; WAITLIST promoted to next day 0930.
- **Data touched**: `fc_detailing_jobs`, `workshop_jobs` (conditional), `vehicle_events`.
- **APIs**: `GET/POST/PATCH /api/detailing`.
- **SLA**: slot confirmation within 1 hr of booking.
- **Notifications**: toast (top-right) to all connected users (`pushDetailingAdded` in `src/server/events.ts:36`).
- **Integrations**: wash vendor (external).
- **Missing pieces**: EOD waitlist promotion; vendor API integration; time-slot performance metrics.
- **Priority**: P2. **Effort**: S.

---

### P-09 Pre-Rental & Post-Return Inspection

- **Category**: Inspection
- **Trigger**: Booking CONFIRMED (pre_rental) OR ACTIVE → PENDING_RETURN (post_return) OR ad-hoc (inspector initiative).
- **Roles involved**: inspector, rental_officer, customer_service, finance.
- **State machine**:
  `draft → in_progress → submitted → reviewed → approved | disputed | void` (`src/app/api/inspections/route.ts:29`).
- **Steps**:
  1. Booking CONFIRMED auto-creates a pre-rental `inspections` row (missing trigger today).
  2. Inspector opens on mobile/tablet, captures mileage, fuel, photos (`POST /api/inspections/[id]/photos`), damage pins (`POST /api/inspections/[id]/damages`), customer signature (`POST /api/inspections/[id]/signature`).
  3. `POST /api/inspections/[id]/submit` validates mileage + transitions to submitted.
  4. Rental_officer reviews → approved / disputed.
  5. On post-return approved, compare damage list vs pre-rental; new damage → create ACCIDENT_REPAIR workshop job + excess invoice line.
  6. Booking can now move to CLOSED.
- **Data touched**: `inspections`, `inspection_damages`, `inspection_photos`, `inspection_signatures`, `workshop_jobs`, `fc_accident_cases`.
- **APIs**: `POST/GET/PATCH /api/inspections`, `POST /api/inspections/[id]/submit`, `POST /api/inspections/[id]/signature`, `POST /api/inspections/[id]/damages`, `POST /api/inspections/[id]/photos`.
- **SLA**: inspector submit within 15 min of arrival; reviewer within 2 hrs of submit.
- **Notifications**: toast; email to customer with PDF copy; FCM to inspector on assignment.
- **Integrations**: e-signature already partial (`SignatureCanvas`); PDF generation missing.
- **Missing pieces**: auto-trigger from booking; damage diff engine; excess line-creation; SLA alert on `reviewed`.
- **Priority**: P1. **Effort**: M.

---

### P-10 LTA Statutory Inspection Reminder & Dispatch

- **Category**: Compliance
- **Trigger**: Daily cron (00:30 SGT).
- **Roles involved**: cce, workshop_staff, traffic_controller, branch_manager.
- **State machine**: LTA record status + job lifecycle.
- **Steps**:
  1. Cron nightly recomputes `days_left` = `inspection_due_date - today` for every LTA record (`fc_lta_inspections`).
  2. At T-30 / T-14 / T-7: email CCE owner.
  3. At T-14: auto-create LTA_INSPECTION Job if none exists.
  4. At T-7 without booked inspection: escalate to branch_manager.
  5. At T-0 without completion: open critical `ExceptionItem`.
  6. On inspection completed (workshop job with repairType=LTA_INSPECTION): update `inspection_open_date`, push `days_left` to next cycle (e.g. +365).
- **Data touched**: `fc_lta_inspections`, `jobs`, `exception_items`, `workshop_jobs`, `vehicle_events`.
- **APIs**: new cron-invoked; existing `/api/fleet/lta-inspections` PATCH; `/api/jobs` POST.
- **SLA**: never miss a statutory due date.
- **Notifications**: email + in-app badge + (optional) SMS on T-0.
- **Integrations**: GBCR Platform (for booking conflict), email.
- **Missing pieces**: scheduler, email provider, auto-job creation, escalation rules.
- **Priority**: P0. **Effort**: L.

---

### P-11 Servicing Due Monitor & Auto-Job

- **Category**: Vehicle
- **Trigger**: Daily cron.
- **Roles involved**: workshop_staff, cce, traffic_controller.
- **State machine**: `vehicle_servicing.alertLevel` ∈ {OK, SERVICING_DUE, OVERDUE} (from `src/server/servicing/alertLevel.ts`).
- **Steps**:
  1. Nightly sweep over `VehicleServicing` where `nextServiceDate` is set.
  2. Classify: OVERDUE if `nextServiceDate < today`; SERVICING_DUE if within 14 days.
  3. If vehicle AVAILABLE → auto-create SERVICING Job scheduled at workshop-preferred time.
  4. If vehicle SHORT_TERM / REPLACEMENT_OUT → create exception (`ExceptionItem type='SERVICING_CONFLICT'`) — CCE to negotiate.
  5. Email CCE owner at T-14 / T-7 / T-0 / T+7.
- **Data touched**: `vehicle_servicing`, `jobs`, `exception_items`, `fc_fmp_records` (for FMP-specific workshops).
- **APIs**: new cron; `POST /api/jobs`; existing `/api/servicing` GET.
- **SLA**: 95% of services done within 7 days of due date.
- **Notifications**: email to CCE owner; socket `job:created`.
- **Integrations**: workshop vendor scheduling (future), email.
- **Missing pieces**: scheduler, auto-create logic, conflict detector, email.
- **Priority**: P0. **Effort**: L.

---

### P-12 Workshop Quotation Approval Chain

- **Category**: Workshop / Finance
- **Trigger**: `PATCH /api/workshop` sets `quotationAmount` + `quotationStatus=PENDING`.
- **Roles involved**: workshop_staff (submits), cce (< $500 auto-approve for FMP customers), branch_manager (< $2000), finance (>= $2000), customer (for recoverable claims only).
- **State machine**:
  `PENDING → APPROVED | REJECTED`. Sub-state by threshold.
- **Steps**:
  1. Workshop submits quotation.
  2. Route by amount + claim type (recoverable? yes → customer; own_damage? yes → agreement excess applies, finance).
  3. Approver receives email with quotation line items + PDF.
  4. Approver clicks approve → `PATCH` with new `quotationStatus=APPROVED`.
  5. If rejected → workshop re-quotes (ADDITIONAL_QUOTE state).
  6. Once approved, workshop resumes ONGOING.
- **Data touched**: `workshop_jobs`, `quotations`, `quotation_items`, `fc_audit_log`.
- **APIs**: `POST /api/quotations`, `POST /api/quotations/[id]/approve` (currently only single endpoint, single step), new approval routing logic.
- **SLA**: approver response within 4 business hrs.
- **Notifications**: email to approver; toast on FleetOps when quote sits > 4 hrs.
- **Integrations**: email, PDF for line items.
- **Missing pieces**: threshold routing, email, re-quote flow, SLA breach alert.
- **Priority**: P0. **Effort**: M.

---

### P-13 Replacement Pool Ready-Level Management

- **Category**: Vehicle
- **Trigger**: Continuous (on every return/workshop-complete/wash-complete).
- **Roles involved**: traffic_controller, cce, customer_service.
- **State machine**: per vehicle — `AVAILABLE` with sub-readiness tag `{cleaned, fuelled, inspected}`.
- **Steps**:
  1. On workshop COMPLETED → vehicle → `PENDING_QC`; QC job auto-created (currently missing).
  2. QC inspector approves → vehicle → `AVAILABLE` but "pending clean" flag.
  3. Wash job auto-scheduled (`POST /api/wash-jobs`).
  4. Wash completed → "ready for dispatch" flag.
  5. Dashboard shows "Available (ready)" vs "Available (pending prep)".
  6. Rental officer cannot assign a non-ready vehicle to a new booking without override.
- **Data touched**: `vehicle_statuses`, `jobs` (type WASH / QC_INSPECTION), `vehicle_events`.
- **APIs**: existing wash-jobs + jobs; new readiness flags on `VehicleStatus.notes` or new column.
- **SLA**: prep cycle < 4 hrs post-workshop.
- **Notifications**: socket to CC.
- **Integrations**: wash vendor, QC inspector.
- **Missing pieces**: QC auto-create, readiness flags, dispatch-block without override.
- **Priority**: P1. **Effort**: M.

---

### P-14 Driver / Runner Daily Dispatch

- **Category**: Driver / Operations
- **Trigger**: Morning standup (08:30) + real-time as jobs arrive.
- **Roles involved**: traffic_controller, driver, branch_manager.
- **State machine**: Job status (PENDING → ASSIGNED → IN_PROGRESS → COMPLETED / NO_SHOW / FAILED) — currently the NO_SHOW / FAILED paths don't exist in `/api/jobs/[id]`.
- **Steps**:
  1. Morning: traffic_controller opens `/traffic` → sees jobs by PIC.
  2. Rebalance workload; reassign via drag or inline edit.
  3. As jobs complete, driver marks via mobile (FCM + API).
  4. On completion, `fc_incentives` row created if applicable.
  5. No-show detector: if job unmoved 30 min past `scheduledStartAt` → escalate to manager.
- **Data touched**: `jobs`, `fc_incentives`, `fc_pickup_runners`.
- **APIs**: existing `/api/traffic`, `/api/jobs`, new `POST /api/jobs/[id]/complete` (mobile), new `GET /api/drivers/roster`.
- **SLA**: no-show alert at +30 min.
- **Notifications**: FCM to driver on assignment; FCM to manager on no-show.
- **Integrations**: mobile app (existing `MobileUser`).
- **Missing pieces**: Driver model, roster, no-show detector, auto-incentive on complete.
- **Priority**: P1. **Effort**: M.

---

### P-15 Excess Release & Deposit Close-out

- **Category**: Billing
- **Trigger**: Booking reaches `CLOSED` state.
- **Roles involved**: finance, customer_service, cce.
- **State machine**:
  `PENDING_REFUND → PARTIAL_APPLIED → REFUNDED | HELD_FOR_DAMAGE`.
- **Steps**:
  1. At booking CLOSED, sum: damage excess (from post-return inspection), late return, fuel shortfall, admin fee.
  2. Generate net refund or net charge.
  3. If refund → create refund instruction in GBCR Platform.
  4. If charge → create invoice line.
  5. Email customer with statement PDF.
  6. Finance reviews and signs off.
- **Data touched**: `bookings`, `inspections`, `workshop_jobs` (post-return damage), Platform DB invoices/refunds.
- **APIs**: new `POST /api/bookings/[id]/close-out`, new `GET /api/bookings/[id]/final-statement`, integration into GBCR Platform.
- **SLA**: statement within 24 hrs of close; refund within 14 days.
- **Notifications**: email with statement PDF; in-app task for finance.
- **Integrations**: GBCR Platform (invoices), email, PDF generator.
- **Missing pieces**: all of the above.
- **Priority**: P0. **Effort**: L.

---

### P-16 Driver Incentive Monthly Payout

- **Category**: Driver / Finance
- **Trigger**: Monthly cutoff (25th).
- **Roles involved**: finance, branch_manager, driver.
- **State machine**: `PENDING → APPROVED → PAID` on `fc_incentives` / `incentives` (note two tables exist).
- **Steps**:
  1. Consolidate `fc_incentives` + Platform `incentives` rows for the period.
  2. Branch_manager reviews per-driver totals.
  3. Batch approve → rows flip PENDING → APPROVED.
  4. Export CSV to payroll system.
  5. Payroll confirms → rows flip APPROVED → PAID with `paidAt`.
- **Data touched**: `fc_incentives`, `incentives`.
- **APIs**: existing `GET/POST /api/incentives`, `PATCH /api/incentives/[id]`; new batch approve endpoint; new export endpoint.
- **SLA**: payroll cutoff 25th; paid by 5th of next month.
- **Notifications**: email to driver with statement; email to payroll.
- **Integrations**: payroll CSV, email.
- **Missing pieces**: reconcile the two tables; batch approve; export to payroll; statement PDF.
- **Priority**: P2. **Effort**: M.

---

### P-17 Fleet Exception Sweep (Data Quality + SLA Breach)

- **Category**: Operations / Compliance
- **Trigger**: Cron every 15 min.
- **Roles involved**: super_admin, branch_manager, all operational roles (via inbox).
- **State machine**: `ExceptionItem.status: OPEN → IN_REVIEW → RESOLVED | IGNORED`.
- **Steps**:
  Run rules, for each hit emit an `ExceptionItem`:
  1. **Orphan vehicle**: vehicle with no `VehicleStatus` or no `externalId` in last sync.
  2. **Stale booking**: ACTIVE booking with `end_date < today`.
  3. **Missed inspection**: pre_rental booking without inspection CREATED 2 hrs before `start_date`.
  4. **Workshop idle**: `workshop_jobs.status='ONGOING'` and `updated_at > 7 days`.
  5. **Breakdown no-progress**: `recoveryStatus='DISPATCHED'` > 2 hrs without ONSITE.
  6. **Duplicate customer**: matching phone in `fc_customers`.
  7. **Detailing slot breach**: slot over-limit despite overflow logic.
- **Data touched**: `exception_items` (write), everything else (read).
- **APIs**: new internal cron; new `GET /api/exceptions` list.
- **SLA**: rule engine runs every 15 min.
- **Notifications**: Command Center exception panel already exists (`src/app/api/command-center/route.ts:83`). Email on `CRITICAL` priority exceptions.
- **Integrations**: none.
- **Missing pieces**: the detector (!), exception list API, CRITICAL escalation email.
- **Priority**: P1. **Effort**: M.

---

### P-18 Daily Shift Open / Close Checklist

- **Category**: Operations
- **Trigger**: Scheduled (08:00 open, 20:00 close) + manual.
- **Roles involved**: traffic_controller, customer_service, branch_manager.
- **State machine**: Shift `OPEN → CLOSED` per branch per day.
- **Steps**:
  1. 08:00: system creates "Shift Open" checklist: breakdowns open > 24hr, replacements out > 7 days, workshop jobs > 14 days, LTA overdue, servicing overdue.
  2. Traffic_controller walks through, acknowledges each.
  3. During day, standard dispatch.
  4. 20:00: close checklist: all today's jobs COMPLETED or carried over, all breakdowns triaged, incentive counts match, detailing WAITLIST processed.
  5. Branch_manager signs off end-of-day.
  6. Daily brief emailed to branch_manager summarising counts.
- **Data touched**: new `shift_logs` table; reads everything.
- **APIs**: new `POST /api/shifts/open`, `POST /api/shifts/close`, `GET /api/shifts/[id]/checklist`.
- **SLA**: checklist completed within 30 min of shift start.
- **Notifications**: daily summary email; escalation if checklist incomplete.
- **Integrations**: email.
- **Missing pieces**: entire flow.
- **Priority**: P2. **Effort**: M.

---

### P-19 Vehicle Onboarding (New Fleet Addition)

- **Category**: Vehicle
- **Trigger**: Fabric sync picks up new ASSETNUM; or manual entry.
- **Roles involved**: cce, workshop_staff, super_admin.
- **State machine**:
  `IMPORTED → ENRICHED (model/class tagged) → KEYS_LOGGED → OBU_INSTALLED → VEP_REGISTERED → LTA_BASELINE → FIRST_SERVICING_PLANNED → READY (status=AVAILABLE)`.
- **Steps**:
  1. Fabric sync imports new vehicle row.
  2. System emits `ExceptionItem('NEW_VEHICLE_TO_ONBOARD')`.
  3. CCE enriches overrides (location, type, workshop pref) via `/api/fleet/[id]/override`.
  4. Create key record (`fc_vehicle_keys`), OBU record (`fc_obu_records`), VEP record (`fc_vep_records`).
  5. Schedule LTA baseline inspection (`fc_lta_inspections`).
  6. Plan servicing intervals (`vehicle_servicing`).
  7. Initial `VehicleStatus` row set to `AVAILABLE`.
  8. Vehicle appears in `/availability` for bookings.
- **Data touched**: every domain sub-module for a vehicle.
- **APIs**: all existing fleet sub-module POST endpoints; new `POST /api/fleet/[id]/onboarding/complete` to close checklist.
- **SLA**: onboarding within 5 business days of Fabric import.
- **Notifications**: Command Center badge; CCE email.
- **Integrations**: Fabric (existing), VEP/OBU/LTA external systems (external manual).
- **Missing pieces**: detector, checklist UI, SLA.
- **Priority**: P2. **Effort**: M.

---

### P-20 Vehicle Decommissioning (Sale / Write-off)

- **Category**: Vehicle / Compliance
- **Trigger**: Manual (super_admin action) OR Fabric master flip STATUS=DECOMMISSIONED.
- **Roles involved**: super_admin, cce, workshop_staff, finance.
- **State machine**: `ACTIVE → PREPARING_DECOMM → DEREGISTERED → SOLD | WRITTEN_OFF` on vehicle.
- **Steps**:
  1. Trigger decommissioning; vehicle must have no active booking or workshop job.
  2. Final mileage captured (inspection type `ad_hoc`).
  3. Keys returned (`fc_vehicle_keys.missing_key` cleared).
  4. OBU removed / cash card returned.
  5. VEP deregistered; LTA deregistration initiated.
  6. Tracker contract terminated (`fc_car_track.contract_state='TERMINATED'`).
  7. Open agreements flagged for termination.
  8. Vehicle `VehicleStatus` expired; `externalId` marked historical.
- **Data touched**: every sub-module; `fc_agreements` flagged.
- **APIs**: new `POST /api/fleet/[id]/decommission`, new checklist endpoints.
- **SLA**: complete within 10 business days of trigger.
- **Notifications**: email to finance; email to external registrars (manual).
- **Integrations**: LTA, OneMotoring, tracker vendor (external manual).
- **Missing pieces**: entire flow.
- **Priority**: P3. **Effort**: M.

---

## 5. Prioritization (Phase 4)

### 5.1 Top 5 must-build processes

1. **P-01 Rental Booking Lifecycle** — the single biggest gap. Current code toggles status but doesn't execute the rental SOP. Blocks P-09, P-15, and customer self-service. **Why urgent**: this is the revenue-generating workflow.
2. **P-10 LTA Statutory Inspection Reminder & Dispatch** — statutory risk. Singapore LTA fines for missed inspection are per-day. **Why urgent**: regulatory exposure.
3. **P-11 Servicing Due Monitor & Auto-Job** — same shape as P-10 (cron + email + auto-job); pairs with it at very low marginal cost.
4. **P-05 Accident Claim & Excess Collection** — cash flow. Excess amounts live in `fc_agreements` today but no one hands them off to finance automatically. **Why urgent**: operations already invest CCE time — just missing the last-mile billing handoff.
5. **P-15 Excess Release & Deposit Close-out** — rental can't truly close without it; leaves money on the table.

### 5.2 Quick wins (already 80%+ built, need state glue)

| Process | Gap shape | Effort |
|---|---|---|
| P-03 Vehicle state machine hardening | add QC auto-create, enforce PENDING_CLOSE reason | S |
| P-07 Workshop work order | hook `workshop:updated` emitter; approval routing | S-M |
| P-08 Detailing slot planner | end-of-day waitlist promotion | S |
| P-04 Breakdown → Recovery → Workshop | SLA timer on recoveryStatus; customer SMS | S-M |
| P-09 Pre/post-rental inspection | auto-trigger from booking; damage diff engine | M |

### 5.3 Structural gaps (platform-level)

- **No scheduler / cron** (anywhere). Blocks P-02, P-10, P-11, P-14, P-17, P-18.
- **No email/SMS channel.** Blocks every customer-facing notification.
- **No PDF generator.** Blocks invoice, undertaking letter, inspection report, statement of account.
- **No approval chain engine.** Blocks P-12 quotation approvals and future expansions.
- **No webhook ingress.** Blocks real-time GBCR Platform / Maximo event uptake.
- **Exception engine is passive.** `ExceptionItem` is a display; no detector writes to it.
- **Bookings / accidents / customers / agreements** are raw-SQL tables outside Prisma. Harder to type, harder to test, harder to evolve.
- **Two incentives tables** (`fc_incentives` in Prisma, `incentives` in Platform DB). Reconcile.
- **Driver is a free-text string** on jobs. No Driver model, no roster, no shift, no availability.
- **No persistent notification center.** Toasts vanish; FCM pushes are fire-and-forget.

### 5.4 Suggested 3–6 month implementation order

| Month | Theme | Deliver |
|---|---|---|
| M1 | **Foundations** | Scheduler (BullMQ + Redis OR pg-cron), email (Resend or SES), SMS (Twilio stub), PDF (Puppeteer or react-pdf), shared notification center table + API. Add `drivers` table with roster. Add Prisma models for `bookings`, `fc_customers`, `fc_agreements`, `fc_accident_cases`. |
| M2 | **Lifecycle core** | P-01 (Booking) + P-09 (Inspection auto-trigger) + P-03 (QC hookup). Wire `workshop:updated` emitter. Upgrade P-07 quotation approval routing. |
| M3 | **Compliance** | P-10 (LTA cron) + P-11 (Servicing cron) + P-19 onboarding checklist. |
| M4 | **Cash flow** | P-05 (Accident claim + PDF undertaking letter) + P-15 (Close-out & deposit release). Integrate with GBCR Platform invoices. |
| M5 | **Ops polish** | P-06 (Replacement auto-match) + P-13 (Ready-level) + P-14 (Driver dispatch w/ no-show) + P-17 (Exception sweeper). |
| M6 | **Scale-out** | P-12 approval chains expansion, P-16 incentive payout, P-18 shift checklist, P-20 decommissioning, P-02 conflict detection nightly sweep, reporting/export automation. |

---

## 6. Technical Enablers Needed (Phase 5)

| Enabler | Current state | Recommended | Why |
|---|---|---|---|
| **Scheduler / cron** | None | **BullMQ** (Redis-backed, plays with Next.js via a sidecar worker; same pattern as Socket.io on :3002) OR **pg-cron** (if DB-native acceptable). | Most processes above need time-based triggers. Reminders, expiries, SLAs, EOD checklists. |
| **Email provider** | None | **Resend** (dev-friendly, React Email templates) OR **AWS SES** (existing Goldbell infra likely). | Customer notifications, approval emails, daily briefs. |
| **SMS provider** | None | **Twilio**. | Breakdown customer alerts, dispatch ETAs. |
| **PDF generator** | None | **Puppeteer** (headless Chrome, works with React) OR **react-pdf**. | Invoices, undertaking letters, inspection reports. |
| **Document storage** | Local disk (`src/lib/file-storage.ts`) | **S3 / Azure Blob** with signed URLs. | Currently photos go to `storage/` on disk — single-server limit. |
| **E-signature** | Partial — `SignatureCanvas` in inspection UI | Complete the capture-to-storage flow; for contracts (P-01) consider **DocuSign** (ARCHITECTURE.md §12 already plans this). | Rental contracts, undertaking letters, inspection signoffs. |
| **Notification center** | Top-right toasts only (ephemeral); FCM pushes | Add `user_notifications` table + persistent inbox with read/unread + real-time socket channel `notification:new`. | Missed toasts = missed work. Users need a durable inbox. |
| **Workflow state machine library** | Hand-rolled transition maps in `src/server/status/transitions.ts` and inside route handlers (bookings, workshop, recovery) | **XState** for non-trivial flows (P-01 booking has 8+ states, P-05 accident claim has 6). Keep simple flows (vehicle status) as-is. | Reduces bugs; makes process visible. |
| **Audit log viewer** | `/api/audit` returns JSON, needs UI | Build `/audit` page with filters + diff viewer; already have `fc_audit_log` backing. | Compliance + debugging. |
| **SLA tracker** | None | New `sla_events` table keyed on entity+breach_at; cron checks and emits exceptions/emails. | Nearly every process above has an SLA that's currently implicit. |
| **Role-based approval chains** | Single-button approvals | Generic `approvals` table: `{entity_type, entity_id, required_role, approved_by, approved_at, threshold_amount}`. | P-12 quotations + future expense, refund, credit approvals. |
| **Webhook ingestion** | None | Add `/api/webhooks/[source]` with HMAC verification. GBCR Platform can push booking events; Maximo can push WO completion. | Closes the read-only loop with upstream systems. |
| **Redis** | None detected | Required for BullMQ; also useful for rate-limit sharing, socket adapter in multi-instance deploys. | Not a luxury once you have background jobs. |
| **Driver directory** | Free-text string on `Job.coordinatorName` | Proper `drivers` model + `driver_shifts` + `driver_assignments`. | Blocks P-14 no-show detection, P-16 incentives payout cleanly. |

---

## 7. Appendix

### 7.1 Role Matrix (roles × major modules)

Legend: **E** = edit (can POST/PATCH); **R** = read; **—** = no access.

| Module | super_admin | branch_manager | cs | rental_officer | inspector | driver | finance | recovery_team | traffic_controller | workshop_staff | wash_vendor | cce |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Command Center | E | E | R | R | — | — | R | — | R | — | — | R |
| Fleet (master) | E | E | R | R | — | — | R | — | R | R | — | E |
| Fleet CCE tabs (LTA/VEP/OBU/…) | E | E | — | — | — | — | R | — | — | R | — | E |
| Bookings | E | E | E | E | — | — | R | — | — | — | — | R |
| Availability | E | E | R | R | — | — | — | — | R | — | — | R |
| Quotations | E | E | R | — | — | — | E | — | — | R | — | E |
| Breakdowns / Recoveries | E | E | R | — | — | — | R | E | E | R | — | R |
| Jobs / Traffic | E | E | R | R | — | R | — | R | E | R | — | R |
| Workshop | E | E | — | — | — | — | R | — | — | E | — | R |
| Detailing | E | E | E | E | — | — | — | — | E | E | R | R |
| Wash jobs | E | E | — | — | — | — | — | — | R | — | E | — |
| Inspections | E | E | — | E | E | — | — | — | — | — | — | — |
| Incentives | E | E | — | — | — | R | E | — | — | — | — | — |
| Analytics | E | E | — | — | — | — | E | — | — | — | — | — |
| Settings | E | R | — | — | — | — | — | — | — | — | — | — |
| Audit | E | E | — | — | — | — | R | — | — | — | — | — |

### 7.2 Raw Data Model (Prisma-owned only; excludes `fc_*` raw-SQL tables)

Refer to `prisma/schema.prisma` for full field list. Summary of entities with enum-like `status` / `code`:

| Entity | State column(s) | Domain values |
|---|---|---|
| User | status | active / inactive / suspended |
| Vehicle | fleetSource | FABRIC / EXCEL |
| VehicleStatus | code, source | AVAILABLE / REPLACEMENT_OUT / WORKSHOP / SHORT_TERM / PENDING_CLOSE / PENDING_QC / BREAKDOWN / RESERVED — source BOOKING/BREAKDOWN_CASE/WORKSHOP_JOB/MANUAL/SYSTEM |
| WorkshopJob | status, quotationStatus, repairType | CHECK_IN/PENDING/ONGOING/ADDITIONAL_QUOTE/COMPLETED/CANCELLED — PENDING/APPROVED/REJECTED — SERVICING/ACCIDENT_REPAIR/LTA_INSPECTION/GENERAL_REPAIR/BODY_WORK |
| Job | status, jobType, priority, driverType | PENDING/IN_PROGRESS/COMPLETED/PENDING_QC — 17 job types — NORMAL/HIGH/URGENT — DRIVER/SELF_DRIVE/TOW/WORKSHOP_STAFF |
| ReplacementAssignment | status | PLANNED/ACTIVE/CLOSED/CANCELLED |
| BreakdownCase | status, severity, urgency, recoveryStatus, claimType | OPEN/RESOLVED — NORMAL/HIGH/CRITICAL — URGENT/NON_URGENT — DISPATCHED/ONSITE/RECOVERED/CANCELLED — OWN_DAMAGE/THIRD_PARTY |
| Incentive | status | PENDING/APPROVED/PAID |
| ImportBatch | status | RUNNING/COMPLETED/FAILED |
| ImportRow | mappingStatus | PENDING/MAPPED/FAILED |
| ExceptionItem | status, priority | OPEN/RESOLVED — NORMAL/HIGH/CRITICAL |
| MobileUser | role | FIELD_OFFICER (default), others possible |
| inspections (raw) | status, inspection_type | draft/in_progress/submitted/reviewed/approved/disputed/void — pre_rental/post_return/ad_hoc |
| bookings (raw) | status | PENDING/CONFIRMED/ACTIVE/COMPLETED/CANCELLED |
| quotations (Platform) | status | draft/sent/approved/rejected |
| fc_accident_cases | section, mx_status | "Active Backlog"/"In Workshop"/"Repair Completed" — free-text |

### 7.3 Socket.io event map

See §2.5 above.

---

**End of catalog.**
