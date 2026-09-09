# FleetOps Command Center — Architecture & Integration Guide

> **Version:** 1.0 | **Date:** 2026-04-18 | **Maintainer:** FleetOps Engineering

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Technology Stack](#2-technology-stack)
3. [System Architecture Diagram](#3-system-architecture-diagram)
4. [Application Structure](#4-application-structure)
5. [Database Architecture](#5-database-architecture)
6. [Authentication & Authorization](#6-authentication--authorization)
7. [API Reference](#7-api-reference)
8. [Real-Time Communication](#8-real-time-communication)
9. [AI & Intelligence Layer](#9-ai--intelligence-layer)
10. [Integration Architecture](#10-integration-architecture)
11. [Future Integration: IBM Maximo](#11-future-integration-ibm-maximo)
12. [Future Integration: DocuSign](#12-future-integration-docusign)
13. [Deployment & Infrastructure](#13-deployment--infrastructure)
14. [Security Architecture](#14-security-architecture)
15. [Appendix: Environment Variables](#15-appendix-environment-variables)

---

## 1. System Overview

FleetOps Command Center is a **full-stack fleet management operations platform** built for Goldbell Commercial Rental (GBCR). It provides real-time operational visibility across vehicle dispatch, breakdowns, workshop operations, inspections, detailing, and fleet analytics.

### Core Capabilities

| Domain | Description |
|--------|-------------|
| **Command Center** | Real-time wallboard with hero metrics, dispatch pulse, breakdown desk, replacement pool, exception queue |
| **Fleet Management** | 50+ field vehicle registry with CCE tabs (accidents, LTA, VEP, OBU, recalls, keys, AVP, FMP, CarTrack) |
| **Dispatch & Jobs** | Job creation, scheduling, driver assignment, slot management, daily planning |
| **Breakdown & Recovery** | Breakdown reporting, severity triage, tow vendor assignment, recovery workflow |
| **Workshop Operations** | Check-in, quotation, repair tracking, status workflow, detailing sync |
| **Inspections** | Pre-rental/post-return inspections with photo capture, damage mapping, digital signatures |
| **Replacements** | Replacement vehicle pool management, source-to-replacement pairing |
| **Bookings & Rentals** | Rental booking lifecycle, availability checking, rate management |
| **Detailing & Wash** | Slot-based scheduling (0930/1130/1330), waitlist, vendor management |
| **Analytics & Reporting** | Fleet KPIs, utilization dashboards, servicing alerts, data exports (CSV/Excel) |
| **AI Assistant** | Natural language fleet queries, anomaly detection, forecasting, maintenance predictions |
| **Audit System** | Full change audit trail with user attribution, field-level diff logging |
| **Settings & Admin** | User management, role-based access control, field-level permissions, module visibility |

---

## 2. Technology Stack

### Runtime & Framework

| Layer | Technology | Version | Purpose |
|-------|-----------|---------|---------|
| **Runtime** | Node.js | 20+ | Server-side JavaScript runtime |
| **Framework** | Next.js | 16.2.3 | Full-stack React framework (App Router) |
| **Language** | TypeScript | 5.x | Type-safe JavaScript |
| **UI Library** | React | 19.2.4 | Component-based UI |

### Database & ORM

| Technology | Version | Purpose |
|-----------|---------|---------|
| **Microsoft SQL Server** | — | Primary database (hosted on `GBITR01V.goldbell.com.sg`) |
| **Prisma** | 7.7.0 | ORM for schema management, migrations, typed queries |
| **@prisma/adapter-mssql** | 7.7.0 | MSSQL adapter for Prisma |
| **mssql (tedious)** | 12.2.1 | Raw SQL connection pools for read-heavy/legacy queries |

### Real-Time & Communication

| Technology | Version | Purpose |
|-----------|---------|---------|
| **Socket.io** | 4.8.3 | WebSocket server for real-time event broadcasting |
| **socket.io-client** | 4.8.3 | Client-side WebSocket connections |

### AI & External APIs

| Technology | Version | Purpose |
|-----------|---------|---------|
| **@anthropic-ai/sdk** | 0.89.0 | Claude AI integration (assistant chat) |
| **openai** | 6.34.0 | GPT-4o-mini integration (fleet analysis, streaming) |

### Frontend Libraries

| Technology | Version | Purpose |
|-----------|---------|---------|
| **Tailwind CSS** | 4.x | Utility-first CSS framework |
| **@tanstack/react-query** | 5.97.0 | Data fetching, caching, real-time invalidation |
| **Recharts** | 3.8.1 | Chart and data visualization |
| **Zod** | 4.3.6 | Runtime schema validation (API request/response) |

### Authentication

| Technology | Version | Purpose |
|-----------|---------|---------|
| **jose** | 6.2.2 | JWT signing and verification (HS256) |
| **bcryptjs** | 3.0.3 | Password hashing (12 salt rounds) |

### Testing

| Technology | Version | Purpose |
|-----------|---------|---------|
| **Vitest** | 4.1.4 | Unit testing |
| **Playwright** | 1.59.1 | End-to-end testing |
| **@testing-library/react** | — | React component testing |

### Data Processing

| Technology | Version | Purpose |
|-----------|---------|---------|
| **xlsx** | 0.18.5 | Excel file parsing for bulk imports |

---

## 3. System Architecture Diagram

```
┌──────────────────────────────────────────────────────────────────────────┐
│                         CLIENT (Browser)                                  │
│                                                                          │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────┐  │
│  │  React 19 UI    │  │ TanStack Query  │  │  Socket.io Client       │  │
│  │  (Tailwind CSS) │  │  (Data Cache)   │  │  (Real-time Updates)    │  │
│  └────────┬────────┘  └────────┬────────┘  └───────────┬─────────────┘  │
│           │                    │                        │                │
└───────────┼────────────────────┼────────────────────────┼────────────────┘
            │ HTTPS              │ HTTPS                  │ WSS
            ▼                    ▼                        ▼
┌───────────────────────────────────────────┐  ┌──────────────────────────┐
│        Next.js 16 (App Router)            │  │   Socket.io Server       │
│        Port 4010                          │  │   Port 3002              │
│                                           │  │                          │
│  ┌─────────────────────────────────────┐  │  │  Events:                 │
│  │  API Routes (src/app/api/)          │  │  │  • breakdown:new         │
│  │  • 70+ REST endpoints              │──┼──│  • status:changed         │
│  │  • JWT auth middleware              │  │  │  • job:created/updated    │
│  │  • Zod validation                  │  │  │  • workshop:updated       │
│  │  • Rate limiting                   │  │  │  • fleet:updated          │
│  └──────────┬──────────────────────────┘  │  └──────────────────────────┘
│             │                             │
│  ┌──────────┼──────────────────────────┐  │
│  │  Server Logic (src/server/)         │  │
│  │  • Status state machine             │  │
│  │  • Servicing alert engine           │  │
│  │  • Field permission cache           │  │
│  │  • Audit logger                     │  │
│  │  • Sync engines                     │  │
│  └──────────┬──────────────────────────┘  │
└─────────────┼─────────────────────────────┘
              │
   ┌──────────┼──────────────────────────────────────────────────┐
   │          ▼                                                   │
   │  ┌──────────────┐  ┌──────────────┐  ┌──────────────────┐  │
   │  │  Prisma ORM  │  │  MSSQL Pools │  │  Fabric Pool     │  │
   │  │  (Write/Read)│  │  (Read-heavy) │  │  (Azure AD Auth) │  │
   │  └──────┬───────┘  └──────┬───────┘  └──────┬───────────┘  │
   │         │                 │                  │              │
   │         ▼                 ▼                  ▼              │
   │  ┌──────────────────────────────────────────────────────┐  │
   │  │           MS SQL Server (GBITR01V)                   │  │
   │  │                                                      │  │
   │  │  ┌────────────────┐  ┌────────────────────────────┐  │  │
   │  │  │ FleetOps_DB    │  │ GBCR_Platform              │  │  │
   │  │  │ (Prisma schema)│  │ (Legacy tables:            │  │  │
   │  │  │ • vehicle      │  │  fc_fleet_listing,         │  │  │
   │  │  │ • job          │  │  fc_customers,             │  │  │
   │  │  │ • breakdownCase│  │  fc_detailing_jobs,        │  │  │
   │  │  │ • workshopJob  │  │  fc_audit_log,             │  │  │
   │  │  │ • inspection   │  │  quotations, incentives)   │  │  │
   │  │  │ • ...40 models │  │                            │  │  │
   │  │  └────────────────┘  └────────────────────────────┘  │  │
   │  └──────────────────────────────────────────────────────┘  │
   │                                                             │
   │  ┌──────────────────────────────────────────────────────┐  │
   │  │         Microsoft Fabric (Azure)                     │  │
   │  │  • Vehicle master (mirrored from Maximo)             │  │
   │  │  • Customer master (mirrored from D365/AX)           │  │
   │  │  • Read-only SQL analytics endpoint                  │  │
   │  └──────────────────────────────────────────────────────┘  │
   └─────────────────────────────────────────────────────────────┘

              External Services
   ┌─────────────────────────────────────────┐
   │  ┌───────────────┐  ┌───────────────┐  │
   │  │ Anthropic API  │  │ OpenAI API    │  │
   │  │ (Claude Haiku) │  │ (GPT-4o-mini) │  │
   │  │ Chat assistant │  │ Fleet analysis│  │
   │  └───────────────┘  └───────────────┘  │
   └─────────────────────────────────────────┘
```

---

## 4. Application Structure

```
src/
├── app/
│   ├── (auth)/                          # Public auth routes
│   │   ├── login/page.tsx               # Login form
│   │   ├── change-password/page.tsx     # Password change (forced on first login)
│   │   └── layout.tsx                   # Auth layout (no sidebar)
│   ├── (dashboard)/                     # Protected dashboard routes
│   │   ├── command-center/page.tsx      # Main wallboard
│   │   ├── fleet/page.tsx               # Fleet listing + CCE tabs
│   │   ├── analytics/page.tsx           # Analytics dashboard
│   │   ├── bookings/page.tsx            # Rental bookings
│   │   ├── replacements/page.tsx        # Replacement vehicle management
│   │   ├── recoveries/page.tsx          # Breakdown recovery tracking
│   │   ├── workshop/page.tsx            # Workshop job queue
│   │   ├── quotations/page.tsx          # Workshop quotations
│   │   ├── inspections/page.tsx         # Inspection list
│   │   ├── inspections/[id]/page.tsx    # Inspection detail editor
│   │   ├── wash-jobs/page.tsx           # Detailing/wash jobs
│   │   ├── customers/page.tsx           # Customer master
│   │   ├── traffic/page.tsx             # Traffic incidents
│   │   ├── incentives/page.tsx          # Driver incentives
│   │   ├── settings/page.tsx            # Admin settings
│   │   ├── ai/page.tsx                  # AI assistant + anomalies + forecasting
│   │   └── layout.tsx                   # Dashboard layout (sidebar, header, socket)
│   ├── api/                             # 70+ REST API endpoints (see Section 7)
│   └── layout.tsx                       # Root layout
├── components/
│   ├── ai/                              # AI chat, anomalies, forecast, maintenance
│   ├── chat/                            # Chat bubble component
│   ├── dispatch/                        # Job modal, slot checker, edit row
│   ├── fleet/                           # Fleet dashboard, tabs, status dropdowns
│   ├── inspection/                      # Mobile form, photos, signature, diagram
│   ├── layout/                          # Header, sidebar, mobile nav
│   ├── providers/                       # React Query provider, Socket listener
│   └── ui/                              # 24+ reusable UI components
├── hooks/
│   ├── useSocketEvents.ts               # Real-time Socket.io + React Query invalidation
│   ├── useCommandCenter.ts              # Command center data query
│   ├── useFleetMutation.ts              # Fleet mutation hooks
│   └── useJobMutation.ts                # Job mutation hooks
├── lib/
│   ├── auth.ts                          # JWT, bcrypt, cookie, rate limiting helpers
│   ├── db.ts                            # MSSQL connection pools (read/write)
│   ├── platformdb.ts                    # Platform DB helper
│   ├── maxdb.ts                         # Maximo DB connector
│   ├── fabric-auth.ts                   # Azure AD auth for Fabric
│   ├── file-storage.ts                  # File system operations
│   ├── rate-limit.ts                    # In-memory rate limiter
│   ├── roles.ts                         # Role definitions & helpers
│   ├── audit.ts                         # Audit logging
│   ├── fleet-filters.ts                 # Fleet filter logic
│   ├── fleet-stats.ts                   # Fleet statistics
│   └── utils.ts                         # Formatting utilities
├── server/
│   ├── db.ts                            # Prisma client singleton
│   ├── socket.ts                        # Socket.io server initialization
│   ├── events.ts                        # Event emitters for real-time
│   ├── audit.ts                         # Audit log persistence
│   ├── fieldPermissions.ts              # Field-level permission cache
│   ├── incentives.ts                    # Incentive calculations
│   ├── excel-reader.ts                  # XLSX parsing
│   ├── status/                          # Vehicle status state machine + tests
│   ├── servicing/                       # Servicing alert engine + tests
│   ├── mutations/                       # Vehicle status change mutations
│   ├── sync/                            # Detailing-to-workshop sync
│   └── fabric/                          # Fabric sync + types
├── types/
│   ├── auth.ts                          # Role, AuthUser, User, SafeUser
│   ├── command-center.ts                # Wallboard data shapes
│   └── inspection.ts                    # Inspection domain types
├── prisma/
│   ├── schema.prisma                    # 40 Prisma models (MSSQL)
│   └── migrations/                      # Database migration history
├── scripts/                             # 11 import/seed scripts
├── tests/e2e/                           # Playwright E2E tests
└── docs/                                # Documentation
```

---

## 5. Database Architecture

### Multi-Database Strategy

FleetOps uses a **3-pool database architecture** to separate concerns:

| Pool | Credentials | Purpose | Access Pattern |
|------|------------|---------|----------------|
| **Prisma ORM** | `DATABASE_URL` | Core FleetOps entities (vehicle, job, breakdown, workshop, inspection) | Read/Write via Prisma Client |
| **Write Pool** | `DB_*` env vars | Auth tables (users), audit logs, field permissions | Read/Write via raw mssql |
| **Read Pool** | `PLATFORM_*` env vars | Fleet listing, customers, detailing, agreements, incentives, quotations | Read-only via raw mssql |
| **Fabric Pool** | Azure AD token | Vehicle master (Maximo mirror), customer master (AX mirror) | Read-only via Azure AD auth |

### Prisma Schema (40 Models)

**Core Entities:**

| Model | Description | Key Fields |
|-------|-------------|------------|
| `Vehicle` | Vehicle master record (CUID) | vehicleNumber, model, vehicleType, vehicleClass, cceOwner |
| `VehicleOverride` | Local overrides to vehicle metadata | location, model, type, workshopPreference |
| `VehicleStatus` | Status history with effective dates | code (BREAKDOWN/REPLACEMENT_OUT/WORKSHOP/AVAILABLE/etc.), dateOut, dateIn |
| `VehicleEvent` | Immutable event log | eventType, summary, metadata (JSON) |
| `VehicleServicing` | Servicing schedules | intervalMonths, intervalKm, lastServiceDate, nextServiceDate |

**Operations:**

| Model | Description | Key Fields |
|-------|-------------|------------|
| `Job` | Dispatch jobs | jobType, status, priority, scheduledStartAt, coordinatorName |
| `BreakdownCase` | Breakdown reports | status, severity, urgency, recoveryStatus, towVendor, recoveryTeam |
| `WorkshopJob` | Workshop job queue | status, repairType, workshopName, quotationAmount, mileageIn/Out |
| `ReplacementAssignment` | Source→replacement pairing | sourceVehicleId, replacementVehicleId, status (PLANNED/ACTIVE/ENDED) |
| `Photo` | Photo uploads | filename, category, vehicleId, breakdownCaseId, workshopJobId |
| `ExceptionItem` | Exception/alert queue | title, description, count |
| `Incentive` | Driver incentive records | userId, amount, status, periodMonth |
| `ImportBatch` / `ImportRow` | Bulk import tracking | source, status, rowCount |

**Fleet Sub-Module Tables** (raw SQL, `fc_` prefix):

| Table | Description |
|-------|-------------|
| `fc_fleet_listing` | Master fleet view (50+ columns per vehicle) |
| `fc_customers` | Customer master data |
| `fc_agreements` | Rental agreements |
| `fc_detailing_jobs` | Detailing/wash job schedule |
| `fc_audit_log` | Change audit trail |
| `fc_field_permissions` | Role-field edit permissions |
| `fc_pickup_runners` | Pickup runner roster |
| `nav_access` | Role-module visibility matrix |
| `users` | User accounts (shared with GBCR Platform) |
| `bookings` | Rental bookings |
| `inspections` | Vehicle inspections |
| `damage_records` | Inspection damage records |
| `inspection_photos` | Inspection photo references |
| `quotations` / `quotation_items` | Workshop quotations |
| `incentives` | Driver incentive records |

### Vehicle Status State Machine

```
                    ┌──────────┐
            ┌──────▶│ AVAILABLE│◀──────────────────────┐
            │       └─────┬────┘                       │
            │             │                            │
            │      ┌──────▼──────┐              ┌──────┴──────┐
            │      │  RESERVED   │              │ PENDING_QC  │
            │      └──────┬──────┘              └──────▲──────┘
            │             │                            │
            │      ┌──────▼──────┐              ┌──────┴──────┐
            │      │ SHORT_TERM  │              │  WORKSHOP   │
            │      └──────┬──────┘              └──────▲──────┘
            │             │                            │
            │      ┌──────▼──────┐                     │
            ├──────│PENDING_CLOSE│                     │
            │      └─────────────┘                     │
            │                                          │
            │      ┌─────────────┐              ┌──────┴──────┐
            └──────│  BREAKDOWN  │──────────────▶  WORKSHOP   │
                   └─────────────┘  (recovery    └─────────────┘
                                     complete)
            ┌─────────────────┐
            │REPLACEMENT_OUT  │  (parallel status for replacement vehicles)
            └─────────────────┘

  Priority: BREAKDOWN > REPLACEMENT_OUT > MANUAL > WORKSHOP > RESERVED > AVAILABLE
```

---

## 6. Authentication & Authorization

### JWT Authentication

| Property | Value |
|----------|-------|
| **Algorithm** | HS256 |
| **Token lifetime** | 8 hours |
| **Storage** | `fleetops_token` HTTP-only, Secure, SameSite=strict cookie |
| **Secret** | `JWT_SECRET` env var (minimum 32 characters) |
| **Payload** | `{ userId, email, role, branchId }` |

### Password Security

- Hashing: bcrypt with 12 salt rounds
- Timing-safe comparison (dummy hash when user not found)
- Forced password change on first login (`must_change_password` flag)

### Rate Limiting

- Login: 5 attempts per 15 minutes (per IP + per email)
- Chat API: Per-user rate limiting
- In-memory store (single process; Redis required for horizontal scaling)

### Role-Based Access Control (RBAC)

**12 Roles:**

| Role | Access Level |
|------|-------------|
| `super_admin` | Full system access, user management, field permissions |
| `branch_manager` | Branch-level access, inspection review, quotation approval |
| `customer_service` | Bookings, customer management, dispatch |
| `rental_officer` | Bookings, inspections, replacements |
| `inspector` | Inspections, photo upload, damage recording |
| `driver` | Limited access (assigned jobs, incentives) |
| `finance` | Quotations, incentives, analytics |
| `recovery_team` | Breakdown recovery workflow |
| `traffic_controller` | Traffic incidents, job dispatch |
| `workshop_staff` | Workshop job queue, quotations |
| `wash_vendor` | Detailing/wash jobs only |
| `cce` | CCE fleet tab, servicing, limited fleet view |

### Field-Level Permissions

Beyond page-level RBAC, FleetOps enforces **field-level edit permissions**:

- Stored in `fc_field_permissions` table (role → module → field → canEdit)
- 60-second in-memory cache to minimize DB hits
- Applied automatically on every PATCH request via `filterEditableFields()`
- `super_admin` bypasses all field restrictions

### Module Visibility

- `nav_access` table controls which sidebar modules each role can see
- Configurable via Settings > Modules UI

---

## 7. API Reference

### Response Format

All API endpoints return a consistent JSON envelope:

```json
// Success
{ "success": true, "data": { ... }, "meta": { "total": 100, "page": 1, "limit": 20, "totalPages": 5 } }

// Error
{ "success": false, "error": "Human-readable error message" }
```

### Status Codes

| Code | Meaning |
|------|---------|
| 200 | Success |
| 201 | Created |
| 400 | Bad request (validation error) |
| 401 | Not authenticated |
| 403 | Forbidden (insufficient permissions) |
| 404 | Not found |
| 409 | Conflict (duplicate, state violation) |
| 429 | Rate limited |
| 500 | Internal server error |

### API Endpoints by Domain

#### Authentication (4 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/auth/login` | Public | Login with email/password; returns JWT cookie |
| GET | `/api/auth/me` | Required | Current user profile |
| POST | `/api/auth/logout` | Required | Clear JWT cookie |
| POST | `/api/auth/change-password` | Required | Change password |

#### Fleet Management (18 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/fleet` | Required | Vehicle listing (paginated, searchable, filterable) |
| PATCH | `/api/fleet` | Required | Update fleet fields (role-filtered) |
| GET | `/api/fleet/[id]` | Required | Vehicle detail with status history |
| PATCH | `/api/fleet/[id]` | Required | Update vehicle metadata |
| POST | `/api/fleet/[id]/override` | Required | Override vehicle location/model/type |
| GET | `/api/fleet/[id]/status` | Required | Vehicle status change history |
| GET | `/api/fleet/dashboard` | Required | Fleet KPI dashboard |
| GET | `/api/fleet/accidents` | Required | Accident case records |
| GET | `/api/fleet/avp` | Required | Anti-Virus Program records |
| GET | `/api/fleet/car-track` | Required | CarTrack telemetry data |
| GET | `/api/fleet/cce-assignment` | Required | CCE owner assignments |
| GET | `/api/fleet/fmp` | Required | Fuel Management Program records |
| GET | `/api/fleet/lta-inspections` | Required | LTA inspection records |
| GET | `/api/fleet/my-vep` | Required | Malaysia VEP records |
| GET | `/api/fleet/obu` | Required | Road pricing OBU records |
| GET | `/api/fleet/recalls` | Required | Recall campaign records |
| GET | `/api/fleet/replacements` | Required | Active replacement assignments |
| GET | `/api/fleet/vehicle-keys` | Required | Vehicle key inventory |

#### Jobs & Dispatch (4 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/jobs` | Required | List jobs (paginated, filterable by date/status) |
| POST | `/api/jobs` | Required | Create dispatch job |
| GET | `/api/jobs/[id]` | Required | Job detail |
| GET | `/api/daily-planner` | Required | Daily planning view (grouped by time slot) |

#### Breakdowns & Recovery (3 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/breakdowns` | Required | List breakdown cases (open/resolved) |
| POST | `/api/breakdowns` | Required | Report new breakdown |
| PATCH | `/api/breakdowns/[id]` | Required | Update breakdown (status, recovery, assign) |

#### Workshop (5 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/workshop` | Required | Workshop job queue (searchable, filterable) |
| POST | `/api/workshop` | Required | Check-in vehicle to workshop |
| PATCH | `/api/workshop` | Required | Update workshop job status |
| POST | `/api/workshop/reset` | Admin | Reset workshop queue |
| POST | `/api/workshop/sync-from-detailing` | Required | Sync detailing jobs to workshop |

#### Inspections (9 endpoints)

| Method | Endpoint | Auth | Roles | Description |
|--------|----------|------|-------|-------------|
| GET | `/api/inspections` | Required | super_admin, branch_manager, rental_officer, inspector | List inspections |
| POST | `/api/inspections` | Required | Same | Create inspection |
| GET | `/api/inspections/[id]` | Required | Same | Inspection detail |
| PUT | `/api/inspections/[id]` | Required | Same | Update inspection |
| GET | `/api/inspections/[id]/damages` | Required | Same | List damages |
| POST | `/api/inspections/[id]/damages` | Required | Same | Add damage record |
| PUT/DELETE | `/api/inspections/[id]/damages/[damageId]` | Required | Same | Update/delete damage |
| POST | `/api/inspections/[id]/photos` | Required | Same | Upload inspection photo |
| POST | `/api/inspections/[id]/signature` | Required | Same | Save digital signature |
| POST | `/api/inspections/[id]/submit` | Required | Same | Submit completed inspection |

#### Bookings (3 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/bookings` | Required | List rental bookings |
| POST | `/api/bookings` | Required | Create booking |
| PATCH | `/api/bookings/[id]` | Required | Update booking status (state machine enforced) |

#### Replacements (3 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/replacements` | Required | List active replacements |
| POST | `/api/replacements` | Required | Create replacement assignment |
| PATCH | `/api/replacements/[id]` | Required | Update replacement status |

#### Quotations (4 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/quotations` | Required | List quotations (paginated) |
| POST | `/api/quotations` | Required | Create quotation with line items |
| GET/PATCH | `/api/quotations/[id]` | Required | Quotation detail / update |
| POST | `/api/quotations/[id]/approve` | Required | Approve quotation |

#### Detailing & Wash (3 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/detailing` | Required | Detailing schedule (slot-based grouping) |
| POST | `/api/detailing` | Required | Create detailing job (auto-waitlist if slot full) |
| PATCH | `/api/detailing` | Required | Update detailing job |
| GET | `/api/wash-jobs` | Required | Wash job list |

#### Customers (2 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/customers` | Required | Customer master (paginated, searchable) |
| GET | `/api/customers/[code]/agreements` | Required | Customer agreements by code |

#### Incentives (3 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/incentives` | Required | List incentives (paginated, filterable) |
| POST | `/api/incentives` | Required | Create incentive record |
| GET/PUT | `/api/incentives/[id]` | Required | Incentive detail / update |

#### Command Center & Analytics (3 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/command-center` | Required | Full wallboard data (metrics, dispatch, breakdowns, exceptions) |
| GET | `/api/analytics` | Required | Analytics KPIs |
| GET | `/api/export/[type]` | Required | Export data (CSV/Excel) |

#### Settings & Admin (8 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET/POST | `/api/settings/users` | super_admin | User management |
| PATCH | `/api/settings/users/[id]` | super_admin | Update user (parameterized SQL) |
| GET/POST | `/api/settings/modules` | super_admin | Module visibility settings |
| GET/POST | `/api/settings/field-permissions` | super_admin | Field-level permissions |
| GET/POST | `/api/settings/pickup-runners` | Required/super_admin | Pickup runner roster |
| DELETE | `/api/settings/pickup-runners/[id]` | super_admin | Remove pickup runner (soft delete) |

#### AI & Chat (5 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/chat` | Required | Claude Haiku assistant (rate limited) |
| POST | `/api/ai/chat` | Public | GPT-4o-mini fleet analysis (streaming SSE) |
| GET | `/api/ai/anomalies` | Required | AI-detected fleet anomalies |
| GET | `/api/ai/forecast` | Required | AI fleet forecasting |
| GET | `/api/ai/maintenance` | Required | AI maintenance predictions |

#### Files & Uploads (3 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/uploads` | Required | Upload file (max 10MB, image types only) |
| GET | `/api/uploads/[id]` | Required | Download file |
| GET | `/api/files/[...path]` | Required | Serve static files |

#### Other (5 endpoints)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| GET | `/api/availability` | Required | Vehicle availability for slot checker |
| GET | `/api/slots` | Required | Available booking slots |
| GET | `/api/audit` | Required | Audit log (paginated, filterable) |
| GET | `/api/me/permissions` | Required | Current user's denied fields by module |
| GET | `/api/servicing` | Required | Servicing schedules with alert levels |
| GET | `/api/traffic` | Required | Traffic incidents |
| POST | `/api/fabric/sync` | Required | Sync vehicles from Microsoft Fabric |
| GET | `/api/vouchers/[id]` | Required | Voucher detail |

---

## 8. Real-Time Communication

### Socket.io Architecture

FleetOps runs Socket.io as a **separate process** on port 3002 (configurable via `SOCKET_PORT`).

**Event Channels:**

| Event | Trigger | Payload | Client Action |
|-------|---------|---------|---------------|
| `breakdown:new` | New breakdown reported | `{ id, vehicleNumber, severity }` | Invalidate breakdown + command center queries |
| `breakdown:updated` | Breakdown status changed | `{ id, status }` | Invalidate breakdown queries |
| `status:changed` | Vehicle status changed | `{ vehicleId, code }` | Invalidate fleet + command center queries |
| `job:created` | New dispatch job | `{ id, jobType }` | Invalidate job + command center queries |
| `job:updated` | Job status changed | `{ id, status }` | Invalidate job queries |
| `workshop:updated` | Workshop job changed | `{ id, status }` | Invalidate workshop queries |
| `fleet:updated` | Vehicle metadata changed | `{ vehicleId }` | Invalidate fleet queries |

**Client Integration:**

React Query caches are automatically invalidated on socket events via `useSocketEvents` hook. This means the UI updates in real-time without polling.

---

## 9. AI & Intelligence Layer

### Claude Haiku Chat (`/api/chat`)
- Model: `claude-haiku-4-5-20251001`
- Purpose: User-facing fleet operations assistant
- Rate limited per user
- System prompt scoped to fleet domain (no PII, no live data execution)

### GPT-4o-mini Fleet Analysis (`/api/ai/chat`)
- Model: `gpt-4o-mini` (streaming via SSE)
- Purpose: Fleet analysis and optimization queries
- Fetches live fleet stats as context before responding

### AI Features
- **Anomaly Detection** (`/api/ai/anomalies`): Identifies unusual patterns in fleet data
- **Forecasting** (`/api/ai/forecast`): Predicts utilization, maintenance needs
- **Maintenance Predictions** (`/api/ai/maintenance`): Proactive maintenance scheduling

---

## 10. Integration Architecture

### Current Integrations

| System | Direction | Method | Data |
|--------|-----------|--------|------|
| **Microsoft Fabric** | Inbound (read) | Azure AD auth + SQL endpoint | Vehicle master, customer master |
| **IBM Maximo** (via Fabric mirror) | Inbound (read) | Fabric SQL endpoint | Work orders, asset data |
| **D365/AX** (via Fabric mirror) | Inbound (read) | Fabric SQL endpoint | Customer agreements, financial data |
| **Anthropic Claude** | Outbound | REST API | AI chat assistant |
| **OpenAI** | Outbound | REST API (streaming) | Fleet analysis |

### Integration Points for External Systems

FleetOps exposes a **REST API** that external systems can integrate with. All endpoints:

- Accept/return JSON
- Use JWT authentication (obtain token via `POST /api/auth/login`)
- Return consistent `{ success, data, error, meta }` envelope
- Support pagination (`page`, `limit` params)
- Are rate-limited

**For system-to-system integration, recommended approach:**

1. Create a service account user with appropriate role
2. Obtain JWT token via login endpoint
3. Call REST endpoints with `Authorization: Bearer <token>` or cookie
4. Subscribe to Socket.io events for real-time updates
5. Use webhook/polling pattern for batch sync

### API Key Authentication (for external consumers)

FleetOps also supports API key authentication via `GBCR_API_KEYS_JSON` for system-to-system calls without user sessions.

---

## 11. Future Integration: IBM Maximo

### Current State

FleetOps currently reads Maximo data **indirectly** via Microsoft Fabric:
- Vehicle master data (asset numbers, models, classes)
- Fabric mirrors Maximo's SQL database
- Read-only via Azure AD authenticated connection (`src/lib/fabric-auth.ts`)
- Existing connector: `src/lib/maxdb.ts`

### Recommended Integration Architecture

```
┌──────────────────┐     ┌──────────────────┐     ┌──────────────────┐
│   FleetOps       │     │  Integration     │     │  IBM Maximo      │
│   Command Center │◀────│  Middleware       │◀────│  (OSLC/REST API) │
│                  │────▶│  (n8n / custom)   │────▶│                  │
└──────────────────┘     └──────────────────┘     └──────────────────┘
```

### Integration Capabilities

#### Read from Maximo (already partially available)

| FleetOps Entity | Maximo Entity | Sync Method |
|----------------|---------------|-------------|
| Vehicle master | MXASSET | Fabric mirror (existing) |
| Work orders | MXWO | New: OSLC REST API or direct SQL |
| Service requests | MXSR | New: OSLC REST API |
| Preventive maintenance | MXPM | New: OSLC REST API |
| Labor records | MXLABOR | New: OSLC REST API |
| Inventory | MXINVENTORY | New: OSLC REST API |

#### Write to Maximo (future)

| FleetOps Action | Maximo Effect | API |
|----------------|---------------|-----|
| Workshop check-in | Create work order | `POST /oslc/os/mxwo` |
| Breakdown report | Create service request | `POST /oslc/os/mxsr` |
| Inspection complete | Update asset condition | `POST /oslc/os/mxasset` |
| Quotation approved | Create PO | `POST /oslc/os/mxpo` |
| Servicing scheduled | Create PM schedule | `POST /oslc/os/mxpm` |

### Implementation Plan for Maximo Write-Back

1. **Create `src/lib/maximo-client.ts`** — OSLC REST client with OAuth2 or API key auth
2. **Add Maximo config env vars** — `MAXIMO_BASE_URL`, `MAXIMO_API_KEY`, `MAXIMO_SITE_ID`
3. **Create sync endpoints** — `POST /api/maximo/sync-workshop`, `POST /api/maximo/sync-breakdown`
4. **Add event-driven sync** — On workshop check-in, auto-create Maximo work order
5. **Bi-directional status sync** — Poll Maximo for WO status changes, update FleetOps

### FleetOps API Endpoints Relevant to Maximo

| Endpoint | Maximo Use Case |
|----------|----------------|
| `GET /api/fleet` | Asset master sync |
| `GET /api/fleet/[id]` | Asset detail lookup |
| `POST /api/workshop` | Triggers WO creation |
| `PATCH /api/workshop` | Triggers WO status update |
| `POST /api/breakdowns` | Triggers SR creation |
| `PATCH /api/breakdowns/[id]` | Triggers SR status update |
| `GET /api/servicing` | PM schedule sync |
| `GET /api/inspections/[id]` | Asset condition update |
| `POST /api/quotations` | Triggers PO creation |

---

## 12. Future Integration: DocuSign

### Use Cases

| Use Case | Trigger | Document Type |
|----------|---------|---------------|
| **Rental Agreement Signing** | Booking confirmed | Rental agreement PDF |
| **Inspection Acknowledgment** | Inspection submitted | Inspection report with damage record |
| **Quotation Approval** | Quotation sent to customer | Workshop quotation PDF |
| **Vehicle Handover** | Replacement issued | Handover form |
| **Accident Report** | Breakdown with claim | Accident report PDF |

### Recommended Integration Architecture

```
┌──────────────────┐     ┌──────────────────┐     ┌──────────────────┐
│   FleetOps       │────▶│  DocuSign eSign  │────▶│  Customer Email  │
│   Command Center │     │  REST API v2.1   │     │                  │
│                  │◀────│                  │◀────│  (Signed doc)    │
└──────────────────┘     └──────────────────┘     └──────────────────┘
        │                        │
        │  Webhook               │  Envelope status
        │◀───────────────────────│
```

### Implementation Plan

1. **Create `src/lib/docusign-client.ts`** — DocuSign eSignature REST API v2.1 client
2. **Add DocuSign env vars:**
   ```
   DOCUSIGN_INTEGRATION_KEY=...
   DOCUSIGN_SECRET_KEY=...
   DOCUSIGN_ACCOUNT_ID=...
   DOCUSIGN_BASE_URL=https://demo.docusign.net/restapi  # or production
   DOCUSIGN_OAUTH_BASE=https://account-d.docusign.com   # or production
   ```
3. **Create API endpoints:**
   - `POST /api/docusign/send-envelope` — Send document for signing
   - `POST /api/docusign/webhook` — Receive envelope status updates
   - `GET /api/docusign/status/[envelopeId]` — Check envelope status
4. **PDF generation** — Use `@react-pdf/renderer` or `puppeteer` to generate documents
5. **Template management** — Store DocuSign template IDs in settings

### FleetOps API Endpoints Relevant to DocuSign

| Endpoint | DocuSign Use Case |
|----------|-------------------|
| `POST /api/bookings` | Trigger rental agreement envelope |
| `PATCH /api/bookings/[id]` (→ CONFIRMED) | Send agreement for signing |
| `POST /api/inspections/[id]/submit` | Send inspection report for acknowledgment |
| `POST /api/quotations/[id]/approve` | Send quotation for customer approval |
| `POST /api/replacements` | Send handover form |
| `POST /api/breakdowns` (with claimType) | Send accident report |

### DocuSign Webhook Events to Handle

| Event | FleetOps Action |
|-------|----------------|
| `envelope-completed` | Update booking/inspection/quotation status to "signed" |
| `envelope-declined` | Flag for follow-up |
| `envelope-voided` | Cancel related FleetOps record |
| `recipient-completed` | Track individual signer progress |

---

## 13. Deployment & Infrastructure

### Current Deployment

| Component | Runs On | Port |
|-----------|---------|------|
| Next.js App | Node.js process | 4010 |
| Socket.io Server | Node.js process | 3002 |
| MS SQL Server | `GBITR01V.goldbell.com.sg` | 1433 |
| Microsoft Fabric | Azure cloud | HTTPS |
| File Storage | Local disk (`./storage`) | — |

### Start Commands

```bash
# Development (both servers)
npm run dev:all

# Or separately
npx next dev -p 4010        # Next.js
npx tsx server.ts            # Socket.io

# Production
npm run build
npm start
```

### Scaling Considerations

| Concern | Current | Production Recommendation |
|---------|---------|--------------------------|
| Rate limiting | In-memory | Redis |
| Session storage | JWT (stateless) | No change needed |
| File storage | Local disk | S3/Azure Blob |
| Socket.io | Single process | Redis adapter for horizontal scaling |
| Database | Single MSSQL | Read replicas for read pool |

---

## 14. Security Architecture

### Authentication Security

- JWT with HS256 (8h expiration, HTTP-only secure cookie)
- bcrypt password hashing (12 rounds)
- Rate limiting on login (5 attempts / 15 min per IP & email)
- Forced password change on first login
- Timing-safe comparison to prevent user enumeration

### API Security

- All inputs validated via Zod schemas
- Parameterized SQL queries (no string interpolation)
- Role-based access control on all endpoints
- Field-level permission enforcement
- CORS configured for known origins
- File uploads restricted to image types, max 10MB
- Path traversal protection on file storage

### Data Security

- Read/write credential separation
- No secrets in source code (env vars only)
- Audit logging on all mutations
- Self-deactivation prevention (admins cannot lock themselves out)
- Generic error messages (no internal details exposed to clients)

---

## 15. Appendix: Environment Variables

```env
# ─── Database (Prisma ORM) ───
DATABASE_URL=sqlserver://user:pass@GBITR01V.goldbell.com.sg:1433;database=FleetOps;encrypt=false;trustServerCertificate=true

# ─── Write Pool (Auth, Users, Mutations) ───
DB_SERVER=GBITR01V.goldbell.com.sg
DB_NAME=GBCR_Platform
DB_USER=WriteUser
DB_PASSWORD=<secret>
DB_PORT=1433

# ─── Read Pool (Fleet, Analytics, Customers) ───
PLATFORM_SERVER=GBITR01V.goldbell.com.sg
PLATFORM_DATABASE=GBCR_Platform
PLATFORM_USER=ReadUser
PLATFORM_PASSWORD=<secret>
PLATFORM_PORT=1433

# ─── Authentication ───
JWT_SECRET=<min-32-char-secret>

# ─── Microsoft Fabric (Azure AD) ───
FABRIC_SQL_ENDPOINT=<fabric-endpoint-url>
FABRIC_MX_DATABASE=GBMXDB01V
FABRIC_AX_DATABASE=<dataverse-db-name>

# ─── AI Services ───
OPENAI_API_KEY=sk-...
ANTHROPIC_API_KEY=<anthropic-key>

# ─── Socket.io ───
SOCKET_PORT=3002
NEXT_PUBLIC_SOCKET_URL=http://localhost:3002

# ─── File Storage ───
FILE_STORAGE_ROOT=./storage

# ─── API Keys (system-to-system) ───
GBCR_API_KEYS_JSON=[{"key":"...","name":"system-name"}]
PUBLIC_API_RATE_LIMIT_PER_MINUTE=60

# ─── Future: Maximo ───
# MAXIMO_BASE_URL=https://maximo.goldbell.com.sg/maximo
# MAXIMO_API_KEY=<api-key>
# MAXIMO_SITE_ID=GBCR

# ─── Future: DocuSign ───
# DOCUSIGN_INTEGRATION_KEY=<integration-key>
# DOCUSIGN_SECRET_KEY=<secret>
# DOCUSIGN_ACCOUNT_ID=<account-id>
# DOCUSIGN_BASE_URL=https://demo.docusign.net/restapi
# DOCUSIGN_OAUTH_BASE=https://account-d.docusign.com
```

---

## Mobile App Integration

FleetOps ships a companion Android app (`mobile/`, package `com.goldbell.fleetops`) that drives the breakdown-activation workflow from the field. It authenticates against a separate `MobileUser` table (isolated from the web `users` table) and exchanges a long-lived JWT with the backend. Push is delivered via Firebase Cloud Messaging from the web breakdown flow to every registered device whose email matches the assignee.

New backend surface (all live under `/api/mobile/*`):

| Endpoint                                             | Purpose                                          |
| ---------------------------------------------------- | ------------------------------------------------ |
| `POST /api/mobile/auth/login`                        | Email/password → 30-day mobile JWT               |
| `POST /api/mobile/devices/register`                  | Upsert FCM token per `(mobileUserId, deviceId)`  |
| `GET /api/mobile/assignments`                        | Open breakdowns for the caller's matching web user |
| `POST /api/mobile/breakdown-reports`                 | 27-field Jotform-derived breakdown report (idempotent via `clientReportId`) |
| `POST /api/mobile/breakdown-reports/{id}/photos`     | Attach a photo (multipart, ≤10 MB)               |

Supporting modules:

- `src/lib/mobile-auth.ts` — mobile-scoped JWT signer/verifier (`MOBILE_JWT_SECRET`, falls back to `JWT_SECRET` in dev; production refuses to start unless the two secrets are set and differ — see `src/instrumentation.ts`).
- `src/server/fcm.ts` — lazy firebase-admin bridge; no-op when creds or package are missing.
- `src/app/api/breakdowns/route.ts` — after a new breakdown is persisted, pushes `breakdown.assigned` to the assignee's devices in a fire-and-forget block.

New Prisma models: `MobileUser`, `MobileDevice`, `BreakdownReport`, `BreakdownReportPhoto` (see `prisma/schema.prisma`).

Detailed references:

- [`docs/MOBILE_APP.md`](./MOBILE_APP.md) — Android app overview, build steps, auth / push / offline flows, the full 27-field Jotform ↔ Android ↔ DB mapping table.
- [`docs/FCM_SETUP.md`](./FCM_SETUP.md) — Firebase project creation, Android registration, service-account provisioning, backend env wiring, verification, and troubleshooting.
- [`docs/MOBILE_API.md`](./MOBILE_API.md) — request/response contract for all five mobile endpoints with examples and error codes.

New environment variables (see [Appendix](#15-appendix-environment-variables)):

```env
MOBILE_JWT_SECRET=
FCM_SERVICE_ACCOUNT_JSON=
FCM_SERVICE_ACCOUNT_PATH=
```

---

## Document History

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-04-18 | FleetOps Engineering | Initial architecture document |
