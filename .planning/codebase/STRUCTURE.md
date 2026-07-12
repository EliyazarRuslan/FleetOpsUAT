# Codebase Structure

**Analysis Date:** 2026-07-12

## Directory Layout

```
fleetops-command-center/
├── src/
│   ├── app/                        # Next.js App Router — pages, layouts, API routes
│   │   ├── (auth)/                 # Login route group (no shared chrome)
│   │   ├── (dashboard)/            # Desktop console — 27 feature routes, shared layout
│   │   ├── m/                      # Mobile web console (field staff)
│   │   │   └── (app)/              # Authenticated mobile route group
│   │   ├── r/[token]/              # Public runner link (no login, token-gated)
│   │   ├── j/, q/                  # Short-link redirect routes
│   │   ├── design-preview/         # Component/style sandbox page
│   │   ├── api/                    # REST API — ~50 route groups
│   │   ├── layout.tsx, page.tsx    # Root layout + landing page
│   │   ├── globals.css             # Design-system CSS variables (tokens)
│   │   └── error.tsx, not-found.tsx
│   ├── components/                 # Shared React components, organized by domain
│   │   ├── ui/                     # Design-system primitives (Button, Card, StatusBadge…)
│   │   ├── layout/                 # App shell (nav, sidebar, header)
│   │   ├── providers/              # Context providers (auth, query client, etc.)
│   │   ├── command-center/         # Command Center / detailing board components
│   │   ├── dashboard/, charts/     # Dashboard widgets, chart wrappers
│   │   ├── fleet/, traffic/        # Domain-specific composite components
│   │   ├── replacements/, recoveries/, jobs/, incentives/, inspection/
│   │   ├── vehicle-availability/, data-load/, settings/, runner/
│   │   ├── mobile/                 # Mobile-console-only components
│   │   ├── ai/, chat/              # AI assistant UI
│   │   └── ChunkErrorRecovery.tsx  # Top-level error boundary helper
│   ├── server/                     # Server-only business logic (never client-imported)
│   │   ├── workflow/                # Object-agnostic approval engine + projections/
│   │   ├── status/                  # Vehicle status resolver + transition rules
│   │   ├── mutations/               # Cross-table cascade writes (vehicleStatusChange)
│   │   ├── replacements/            # Replacement-chain logic
│   │   ├── dashboards/              # Dashboard query modules
│   │   ├── imports/                 # Bulk data import (fleet listing, roster, etc.)
│   │   ├── servicing/               # Servicing/workshop domain helpers
│   │   ├── sync/                    # Cross-table sync jobs
│   │   ├── fabric/                  # Microsoft Fabric (Maximo/AX) read client
│   │   ├── db.ts                    # Prisma client singleton
│   │   ├── customerClaims.ts, customerCharges.ts, customerBills.ts
│   │   ├── incentives.ts, rentalEvents.ts, voucherIssue.ts
│   │   ├── audit.ts, events.ts, fcm.ts, geocode.ts, money.ts
│   │   └── fieldPermissions.ts      # RBAC deny-by-default resolver
│   ├── lib/                         # Shared utilities usable client- or server-side
│   │   ├── db.ts                    # Cached mssql pool factories (read/write)
│   │   ├── auth.ts                  # JWT issuance/verification (web)
│   │   ├── mobile-auth.ts           # Mobile JWT handling
│   │   ├── offline/                 # IndexedDB offline queue + React hook
│   │   ├── mobile/                  # Mobile-specific client helpers
│   │   ├── __tests__/               # Vitest unit tests for lib utilities
│   │   ├── mailer.ts, rate-limit.ts, file-storage.ts, photoStore.ts
│   │   └── fleet-filters.ts, fleet-stats.ts, salesperson.ts, dateField.ts
│   ├── hooks/                       # Shared React hooks (useFreshJobs, useSocketEvents…)
│   └── types/                       # Shared TS types (auth.ts, command-center.ts)
├── prisma/
│   ├── schema.prisma                # Prisma models (modelled tables only, not fc_*)
│   └── migrations/                  # Prisma-managed migrations
├── scripts/                         # One-off / idempotent DDL + seed scripts (npx tsx)
│   └── import/                      # Data-import CLI helpers
├── mobile/                          # Native Android app (Kotlin/Compose), separate build
├── docs/                            # System docs (SYSTEM-OVERVIEW.md, runbooks, specs)
├── tests/e2e/                       # Playwright E2E specs
├── public/uploads/                  # Served upload artifacts
├── storage/                         # On-disk file storage root (photos, runner uploads)
├── server.ts                        # Socket.IO realtime server entry point
├── AGENTS.md / CLAUDE.md             # Agent standing orders (read first)
├── ARCHITECTURE.md                   # Human-maintained architecture reference
└── DESIGN_SYSTEM.md                  # Design tokens + component usage rules
```

## Directory Purposes

**`src/app/(dashboard)/*`:**
- Purpose: desktop office console — one directory per feature/module
- Contains: `page.tsx` (route), `loading.tsx` (route-level skeleton), `_components/`
  (page-local components not shared elsewhere), `_lib/query-keys.ts` (TanStack Query
  key factories, page-scoped)
- Key files: e.g. `src/app/(dashboard)/my-approvals/page.tsx` +
  `_components/{ApprovalQueueCard,ApprovalHistory}.tsx`

**`src/app/api/*`:**
- Purpose: REST boundary; one directory per resource/module, nested dynamic segments
  for sub-resources
- Contains: `route.ts` per HTTP method set; `[id]/route.ts` for item-level operations;
  further nesting for sub-actions, e.g.
  `src/app/api/workshop/[id]/quotations/route.ts` (create),
  `src/app/api/workshop/quotations/[qid]/{approve,reject}/route.ts` (legacy-shaped
  action routes now delegating to the workflow engine)
- Key files: `src/app/api/workflow/**` (engine surface), `src/app/api/export/[type]/
  route.ts` (Excel export, 26+ types)

**`src/server/workflow/`:**
- Purpose: the object-agnostic approval engine — see ARCHITECTURE.md for full detail
- Contains: `engine.ts` (public operations), `repository.ts` (raw SQL data access),
  `assignment.ts` (permission resolution), `types.ts` (shared types),
  `projections/*.ts` (per-object-type domain bridges), `index.ts` (the only import
  surface other modules should use)

**`src/server/status/`:**
- Purpose: vehicle status derivation and transition validation
- Contains: `statusResolver.ts` (+ `.test.ts`), `transitions.ts` (+ `.test.ts`)

**`src/lib/offline/`:**
- Purpose: mobile offline-first request queueing
- Contains: `queue.ts` (IndexedDB FIFO), `useOfflineQueue.ts` (polling/flush hook)

**`scripts/`:**
- Purpose: manual, idempotent database migrations (`migrate-*.ts`) and data seeds
  (`seed-*.ts`), run explicitly via `npx tsx scripts/<name>.ts`
- Contains: workflow engine migration/seeds, fleet/vehicle data migrations, one-off
  backfills; every script guards its DDL/DML with existence checks so re-running is safe
- Never run automatically against the live DB without explicit sign-off (`AGENTS.md`)

**`mobile/`:**
- Purpose: native Android app (`com.goldbell.fleetops`) — separate Gradle/Kotlin build,
  not part of the Next.js build
- Contains: Compose UI, Retrofit client to `/api/mobile/*`, Room offline queue, FCM

**`docs/`:**
- Purpose: authoritative system documentation beyond code comments
- Key files: `docs/SYSTEM-OVERVIEW.md` (full module/workflow/integration map),
  `docs/fleet-cascade-map.md` (dual vehicle master), `docs/MOBILE_API.md`,
  `docs/openapi.yaml`

## Key File Locations

**Entry Points:**
- `src/app/layout.tsx`: root layout for all web surfaces
- `server.ts`: Socket.IO realtime server (`npm run socket`)
- `next.config.ts`: Next.js build/runtime config

**Configuration:**
- `src/app/globals.css`: design-token CSS variables (see `DESIGN_SYSTEM.md`)
- `prisma/schema.prisma`: Prisma models for modelled tables
- `.env.example`: documents required env vars (never read `.env*` contents directly)
- `vitest.config.ts`, `playwright.config.ts`, `eslint.config.mjs`, `tsconfig.json`

**Core Logic:**
- `src/server/workflow/engine.ts`: workflow engine core
- `src/server/mutations/vehicleStatusChange.ts`: dual-master cascade
- `src/server/status/statusResolver.ts`: derived vehicle status
- `src/lib/db.ts`: MSSQL pool factories (`getPool()`, `getReadPool()`)

**Testing:**
- `src/lib/__tests__/`: Vitest unit tests for `src/lib` utilities
- `src/server/**/*.test.ts`: co-located Vitest unit tests (e.g.
  `src/server/status/statusResolver.test.ts`, `src/server/fieldPermissions.test.ts`)
- `tests/e2e/*.spec.ts`: Playwright E2E specs

## Naming Conventions

**Files:**
- API route handlers: always `route.ts` inside a folder named for the resource/action
  (`src/app/api/workshop/[id]/quotations/route.ts`)
- Page files: always `page.tsx`; route-level loading state: `loading.tsx`
- Page-local, non-shared components: `_components/PascalCase.tsx` inside the route folder
- Page-local query key factories: `_lib/query-keys.ts`
- Shared UI primitives: mixed case observed — some `PascalCase.tsx` (`Button.tsx`,
  `StatusBadge.tsx`), some `lowercase.tsx` (`badge.tsx`, `card.tsx`, `modal.tsx`); when
  adding a new primitive, match the existing sibling files in `src/components/ui/`
  rather than introducing a third convention
- Server domain modules: `camelCase.ts` named after the domain noun
  (`customerBills.ts`, `rentalEvents.ts`, `voucherIssue.ts`)
- Unit tests: co-located `*.test.ts` next to the module under test (not a separate
  `__tests__/` tree, except `src/lib/__tests__/`)
- Migration/seed scripts: `migrate-<subject>.ts` / `seed-<subject>.ts` in `scripts/`

**Directories:**
- App Router route groups use parentheses to opt out of URL segments:
  `(dashboard)`, `(auth)`, `m/(app)`
- Dynamic route segments use brackets: `[id]`, `[token]`, `[qid]`, `[type]`
- Domain feature directories under `src/components/` are named after the business
  module they support (`replacements/`, `recoveries/`, `incentives/`), not by
  component type

## Where to Add New Code

**New desktop feature/module:**
- Page: `src/app/(dashboard)/<feature>/page.tsx` (+ `loading.tsx`, `_components/`,
  `_lib/query-keys.ts` as needed)
- API: `src/app/api/<feature>/route.ts` (+ `[id]/route.ts` for item ops)
- Domain logic: `src/server/<feature>.ts` or `src/server/<feature>/` if it grows beyond
  one file
- Shared components (if reused across pages): `src/components/<feature>/`

**New approval-bearing entity (workflow engine):**
1. Add the object type to `WorkflowObjectType` in `src/server/workflow/types.ts`
2. Write a projector in `src/server/workflow/projections/<object>.ts` implementing the
   relevant `onStart`/`onApprove`/`onReject`/`onComplete` hooks
3. Register it in `PROJECTORS` in `src/server/workflow/projections/index.ts`
4. Add a seed script `scripts/seed-<object>-workflow.ts` mirroring
   `scripts/seed-customer-bill-workflow.ts` (process + START/APPROVAL/APPROVED/REJECTED
   steps)
5. Call `startInstance({objectType, objectId, initiatedBy})` from the domain action that
   creates the pending record

**Mobile feature:**
- Page: `src/app/m/(app)/<feature>/page.tsx`
- Offline-aware writes: queue via `src/lib/offline/queue.ts`, dedupe server-side on
  `clientReportId`

**Utilities:**
- Client-or-server-safe helpers: `src/lib/`
- Server-only helpers with DB access: `src/server/`
- Shared React hooks: `src/hooks/`
- Shared TS types: `src/types/`

## Special Directories

**`src/app/(dashboard)`, `src/app/m`, `src/app/r`:**
- Purpose: route groups partitioning the three logged-in/logged-out web surfaces
- Generated: No
- Committed: Yes

**`prisma/migrations/`:**
- Purpose: Prisma-managed schema history for modelled tables
- Generated: Yes (via `prisma migrate dev`)
- Committed: Yes

**`public/uploads/`, `storage/`:**
- Purpose: on-disk file storage for photos/documents; URLs must match `^/uploads/`
  (XSS guard, per `AGENTS.md`)
- Generated: Yes (runtime uploads)
- Committed: No (runtime data)

**`mobile/build/`, `mobile/.gradle/`, `mobile/.kotlin/`:**
- Purpose: native Android build artifacts
- Generated: Yes
- Committed: No

**`tmp-audit-screens/`, `test-results/`:**
- Purpose: ephemeral output from audit tooling and Playwright runs
- Generated: Yes
- Committed: No

---

*Structure analysis: 2026-07-12*
