<!-- GSD:project-start source:PROJECT.md -->
## Project

**FleetOps Workflow Engine Hardening**

Hardening and expansion of FleetOps' Maximo-inspired approval workflow engine (`src/server/workflow/`). Fixes a transactional-integrity bug, adds the missing operational layer (SLA timers, escalation, real-time notifications), and migrates the four remaining bespoke approve/reject flows (incentives, customer claims, breakdowns, runner submissions) onto the engine so every approval in the system shares one audit trail, one permission model, and one inbox.

**Core Value:** Every approval-bearing action in FleetOps flows through one transactional, audited, delegable engine — no bespoke approve/reject routes with hardcoded role arrays.

### Constraints

- **Migrations**: schema changes to raw `fc_*` tables go through idempotent scripts in `scripts/` (`IF NOT EXISTS` guards); never run against live DB without explicit sign-off (AGENTS.md).
- **Money convention**: all amounts `DECIMAL(12,2)` SGD, never cents.
- **Read/write pools**: reads via `getReadPool()`, mutations via `getPool()`; engine transactions use explicit `sql.Transaction` + UPDLOCK.
- **Projector rule**: workflow lifecycle events mutate domain tables only inside projectors bound to the engine transaction.
- **Verification gate**: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build` all green before commit (CI runs all four).
- **Order matters**: N+1 fix (or at least SQL-level filtering) should land before/with the coverage expansion — open-instance volume grows ~10x after migration.
<!-- GSD:project-end -->

<!-- GSD:stack-start source:codebase/STACK.md -->
## Technology Stack

## Languages
- TypeScript (strict mode) — entire `src/` app, server code, and `scripts/`. `tsconfig.json` targets `ES2017`, `strict: true`, path alias `@/*` → `./src/*`.
- SQL (T-SQL / SQL Server dialect) — raw parameterized queries throughout `src/server/**`, `src/lib/db.ts`, and migration scripts in `scripts/*.ts`. No query builder; hand-written `mssql` `.request().input(...).query(...)` calls everywhere, including inside the workflow engine (`src/server/workflow/repository.ts`).
- Shell/Bash — deployment and one-off scripts under `scripts/`, `deploy/`.
## Runtime
- Node.js `>=24.0.0` (enforced via `package.json` `engines`).
- Next.js `16.2.6` App Router, React `19.2.4` / React DOM `19.2.4`.
- AGENTS.md flags this explicitly: "This is NOT the Next.js you know — breaking changes vs. training-data assumptions. Consult `node_modules/next/dist/docs/` before writing route/config code."
- npm (lockfile present: `package-lock.json`).
## Frameworks
- Next.js 16 (App Router, `output: 'standalone'`) — `next.config.ts`. Turbopack enabled for dev (`next dev --turbopack`).
- React 19 — server components + client components under `src/app/(dashboard)`, `src/app/(auth)`, `src/app/m` (mobile), `src/app/q` (quotation portal), `src/app/j`, `src/app/r`.
- Tailwind CSS 4 (`@tailwindcss/postcss`, `tailwindcss` devDependency) — design tokens as CSS variables in `src/app/globals.css` (see `DESIGN_SYSTEM.md`).
- Socket.IO 4.8 — standalone realtime server (`server.ts` + `src/server/socket.ts`) running on `SOCKET_PORT` (default 3002), separate process from the Next.js server, started via `npm run socket` / `npm run dev:all`.
- Prisma 7.7 (`@prisma/client`, `@prisma/adapter-mssql`) — ORM layer over SQL Server (`prisma/schema.prisma`), used for the canonical `Vehicle` / `vehicle_statuses` / `User` / `Job` etc. domain models. Coexists with hand-written `mssql` queries for legacy `fc_*` tables (dual-master pattern, see `docs/fleet-cascade-map.md`).
- node-cron 4.2 — in-process scheduler inside `server.ts` for the daily Fleet Listing / Fabric sync job (`FLEET_LISTING_CRON`, default `0 2 * * *` Asia/Singapore).
- Vitest 4.1 (`vitest.config.ts`) — unit/integration tests, jsdom environment via `@testing-library/react` + `@testing-library/jest-dom`. Run: `npm test` (`vitest run`).
- Playwright 1.59 (`playwright.config.ts`) — E2E tests under `tests/e2e`, `baseURL http://localhost:4010`. Run: `npm run test:e2e`.
- ESLint 9 (flat config, `eslint.config.mjs`, `eslint-config-next`) — `npm run lint`.
- TypeScript 5 compiler in noEmit mode — `npx tsc --noEmit`.
- tsx 4.21 — runs TypeScript scripts directly (`server.ts`, `scripts/*.ts`) without a build step.
- knip (`knip.json`) — unused-code/dependency detection.
- Prisma CLI — `npm run prisma:generate`, `npm run prisma:migrate`.
## Key Dependencies
- `mssql` 12.2 + `@prisma/adapter-mssql` 7.7 — SQL Server driver; nearly all persistence goes through this (both raw `fc_*` tables and Prisma models point at the same SQL Server database).
- `zod` 4.3 — schema validation at every API boundary (per `AGENTS.md` data rules).
- `jose` 6.2 — JWT signing/verification for session cookies (`src/lib/auth.ts`) and mobile auth (`src/lib/mobile-auth.ts`), plus signed SSO `state` tokens.
- `bcryptjs` 3.0 — password hashing (`src/lib/auth.ts`).
- `@azure/identity` 4.6 — Azure AD token credentials (`ClientSecretCredential`, `DefaultAzureCredential`) for Microsoft Fabric SQL analytics endpoint auth (`src/lib/fabric-auth.ts`).
- `ioredis` 5.10 — Redis client for rate limiting (`src/lib/rate-limit.ts`), with an in-memory fallback when Redis is unreachable (fail-closed, not fail-open, by design).
- `@anthropic-ai/sdk` 0.89 and `openai` 6.34 — two separate LLM integrations (see INTEGRATIONS.md).
- `firebase-admin` 13.8 — Firebase Cloud Messaging push notifications to the mobile app (`src/server/fcm.ts`), lazily/dynamically imported so its absence doesn't break the build.
- `nodemailer` 9.0 — outbound SMTP mail (`src/lib/mailer.ts`).
- `xlsx` 0.18 — Excel parsing for CCE Fleet Listing bulk uploads (`src/server/imports/fleetListingImport.ts` and related import routes).
- `leaflet` / `react-leaflet` / `leaflet.heat` — live vehicle map + heatmap (traffic module, LTA DataMall data).
- `@tanstack/react-query` 5.97 — client-side server-state cache for dashboard data fetching.
- `recharts` 3.8 — charting for dashboards/incentives.
- `socket.io-client` 4.8 — browser-side realtime subscription paired with the server.
- `dotenv` 17.4 — loads `.env.local` in standalone scripts (`scripts/*.ts`) that run outside the Next.js runtime (which loads env itself).
- `node-cron` — see above (Fabric/fleet sync scheduling).
## Configuration
- Configured entirely via process env vars, loaded by Next.js automatically (`.env.local`) or via `dotenv.config({ path: '.env.local' })` in standalone `scripts/*.ts`.
- `.env.example` documents the full variable set (file present; contents not reproduced here per policy — see INTEGRATIONS.md for the categorized variable list derived from actual `process.env` usage in source).
- Key configs required: SQL Server write/read pool credentials (`DB_*`), Azure AD app registration (`AZURE_AD_*` / `AZURE_*`), Fabric SQL endpoint (`FABRIC_*`), JWT secrets (`JWT_SECRET`, `MOBILE_JWT_SECRET`), Redis (`REDIS_URL`), SMTP (`SMTP_*`, `MAIL_*`), FCM (`FCM_SERVICE_ACCOUNT_JSON`/`_PATH`), LLM keys (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`), LTA DataMall (`LTA_DATAMALL_KEY`).
- `next.config.ts` — `output: 'standalone'`, `poweredByHeader: false`, `serverExternalPackages: ['mssql']` (keeps `mssql` out of the Turbopack/webpack bundle graph, loaded as a native Node module), `proxyClientMaxBodySize: '25mb'` (raised from Next's 10MB default specifically to support ~13MB CCE fleet-listing Excel uploads), `allowedDevOrigins` allowlist for LAN/Tailscale dev access, and defense-in-depth security headers (`X-Content-Type-Options`, `X-Frame-Options`, CSP `frame-ancestors 'none'`, etc.) scoped to the public workshop quotation portal routes (`/q/:path*`, `/api/quotations/portal/:path*`).
- `tsconfig.json` — strict TS, `moduleResolution: bundler`, Next.js TS plugin.
- `prisma.config.ts` + `prisma/schema.prisma` — SQL Server datasource, generates `@prisma/client`.
- `Dockerfile` + `docker-compose.yml` — containerized deploy running two processes from one image (Next.js standalone server on 4010, Socket.IO on 3002), with a `redis` sidecar service and an `/api/health` healthcheck.
## Platform Requirements
- Node.js 24+, local or LAN-reachable SQL Server, optional local Redis (falls back to in-memory rate limiting without it).
- `npm run dev:all` runs both the Socket.IO/cron process (`tsx server.ts`) and Next.js dev server (port 4010) concurrently.
- Mobile field-capture app development uses Tailscale for LAN access (`allowedDevOrigins` in `next.config.ts` lists Tailscale/LAN IPs).
- Deployed as a standalone Next.js build (`output: 'standalone'`) behind a reverse proxy/DMZ for the public quotation portal (`/q`, `/api/quotations/portal`) — see `PORTAL_DEPLOYMENT.md`.
- Depends on: SQL Server (write + read pools, plus a separate Fabric SQL analytics endpoint for Maximo mirror data), Redis (rate limiting), SMTP relay, optional Firebase project (FCM), optional Anthropic/OpenAI API access, optional LTA DataMall API access.
- `docker-compose.yml` / `Dockerfile` used for containerized deployment with a `redis` sidecar.
<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->
## Conventions

## Naming Patterns
- Route handlers: `src/app/api/**/route.ts` (Next.js App Router convention), colocated `route.test.ts` sibling.
- Server modules: camelCase (`src/server/customerBills.ts`, `src/lib/fieldPermissions.ts`, `src/server/workflow/assignment.ts`).
- React components: PascalCase file + export (`src/components/ui/StatusBadge.tsx`, `src/components/ui/ConfirmDialog.tsx`). A minority of low-level/shadcn-style primitives use lowercase-kebab filenames (`src/components/ui/badge.tsx`, `src/components/ui/card.tsx`, `src/components/ui/data-table.tsx`) — this is a legacy split, not a rule to imitate for new components. New components should use PascalCase filenames matching the exported component name.
- Hooks: `use` prefix, camelCase (`src/hooks/useFreshJobs.ts`, `src/hooks/useJobMutation.ts`, `src/hooks/useSocketEvents.ts`).
- Types-only files: `src/types/*.ts` (e.g. `src/types/auth.ts`).
- camelCase throughout (`getActiveProcessByObject`, `canActOnInstance`, `startInstance`).
- Boolean-returning predicates read as questions/assertions: `canTransition`, `canActOnInstance`, `canEditField`, `isStateGuardError`, `isUniqueViolation`.
- Private/module-local helpers are unexported `function` declarations at file scope (e.g. `stepAssignee`, `firstWorkStep` in `src/server/workflow/engine.ts`); public API is `export async function`/`export function`.
- camelCase for locals and object fields. Domain identifiers that map to DB snake_case columns are always converted to camelCase at the repository boundary (see Module Design below) — snake_case never leaks past a repository file.
- Constants that are fixed sets of allowed values are UPPER_SNAKE_CASE arrays/records at module scope (`BILL_ROLES` in `src/app/api/customer-bills/[id]/route.ts`, `TONE_ALIAS`, `TONE_KEYWORDS`, `LABEL_OVERRIDES` in `src/components/ui/StatusBadge.tsx`).
- PascalCase for `interface` and `type` alias names (`WorkflowInstance`, `WorkflowStep`, `ApiResponse<T>`, `ProjectionContext`).
- String literal unions for closed enums instead of TS `enum` (`WorkflowStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'`, `WorkflowStepType = 'START' | 'APPROVAL' | 'TERMINAL'`) — see `src/server/workflow/types.ts`.
- Generic envelope type `ApiResponse<T>` (`{ success, data?, error? }`) is the standard return shape for service/engine functions (not just HTTP responses) — see `src/server/workflow/types.ts` and its use throughout `src/server/workflow/engine.ts`.
## Code Style
- No `.prettierrc` present; formatting is not enforced by a dedicated formatter config. Consistent 2-space indentation and single quotes are followed by convention across the codebase (observed, not configured).
- `eslint.config.mjs` — flat config, extends `eslint-config-next/core-web-vitals` and `eslint-config-next/typescript`. Ignores `.next/**`, `out/**`, `build/**`, `next-env.d.ts`.
- `npm run lint` runs `eslint` with no extra args (relies on flat-config auto-discovery).
- TypeScript strict mode is on (`tsconfig.json`: `"strict": true`), and `npx tsc --noEmit` is a required CI/local gate per `AGENTS.md`.
- Inline `/* eslint-disable @typescript-eslint/no-explicit-any */ ... /* eslint-enable */` blocks are used narrowly around raw SQL row-mapping helpers where `any` is unavoidable (e.g. `src/server/workflow/repository.ts` lines 25/119, wrapping only the `mapProcess`/`mapStep`/`mapInstance`/etc. functions) — never left un-scoped across a whole file.
## Import Organization
- `@/*` → `./src/*`, configured in both `tsconfig.json` (`compilerOptions.paths`) and `vitest.config.ts` (`resolve.alias`). Always import via `@/...` from outside a module's own folder; use relative imports (`./`, `../`) only for siblings within the same feature folder (e.g. `src/server/workflow/*` importing `./repository`, `./types`, `../types`).
## Error Handling
- **Service/engine layer** (`src/server/workflow/engine.ts`, `src/server/customerBills.ts`, etc.): every exported async function wraps its body in `try { ... } catch (error) { console.error(...); return fail(...) }` and returns the `ApiResponse<T>` envelope (`{ success: false, error: string }`) rather than throwing to the caller. Errors are never swallowed silently — always at least `console.error`'d with a context-prefixed message (e.g. `'startInstance failed:'`, `` `${decision.toLowerCase()} failed:` ``).
- **Nested transaction try/catch:** functions that open a `sql.Transaction` use a nested `try { ...; await tx.commit(); } catch (error) { await tx.rollback().catch(() => {}); throw error; }` inside the outer try/catch — the inner catch always rethrows after rollback so the outer catch can log + convert to the failure envelope. Rollback itself is defensively `.catch(() => {})`'d so a rollback failure never masks the original error. See every mutating function in `src/server/workflow/engine.ts` (`startInstance`, `decide`, `cancel`, `reassign`).
- **API route layer** (`src/app/api/**/route.ts`): every handler wraps in `try { ... } catch (error) { if (error instanceof AuthError) return 401/403 with error.status; console.error('[route-tag]', error); return NextResponse.json({ success:false, error:'...' }, { status:500 }); }`. Domain "state guard" errors (e.g. wrong lifecycle status) are distinguished from generic errors via message-sniffing helper predicates like `isStateGuardError` (`src/app/api/customer-bills/[id]/route.ts`) and mapped to `409 Conflict`; everything else falls through to `500`.
- **Validation errors:** `zod` `safeParse` results are checked explicitly (`if (!parsed.success)`) and the first issue's message is surfaced as the `400` error string (`parsed.error.issues[0].message`) — never a raw zod error object returned to the client.
- **Known/expected races:** distinguished from generic failures by predicate, not by catching a specific error class — e.g. `isUniqueViolation()` in `src/server/workflow/engine.ts` inspects SQL Server error `number` (2601/2627) or message text to detect a concurrent-insert race and recover idempotently instead of failing.
- **Fire-and-forget side effects:** per `AGENTS.md`, must still `console.error` on failure — never a bare `.catch(() => {})` with no logging (the one exception is `tx.rollback().catch(() => {})`, which is intentional because the original error is about to be logged/rethrown by the surrounding catch anyway).
## Logging
- `console.error` is the standard for caught errors, always prefixed with a bracketed or colon-suffixed context tag identifying the function/route (`'[customer-bills/:id PATCH]'`, `'startInstance failed:'`, `'CUSTOMER_BILL projector onApprove failed'`).
- `console.log` is reserved for lifecycle/diagnostic notices, not errors — used sparingly (8 call sites in `src/server/` and `src/app/api/` outside tests as of this analysis): socket connect/disconnect (`src/server/socket.ts`), long-running sync/import progress (`src/server/fabric/sync.ts`, `src/server/imports/fleetListingImport.ts`), and "expected no-op" notices (`src/app/api/vehicle-availability/assign-replacement/route.ts`, `src/app/api/fleet/replacements/route.ts`). Do not add `console.log` for new error paths — use `console.error`.
## Comments
- Module-level doc comments (`/** ... */` block at the top of the file) are used pervasively on non-trivial server modules to explain *why*, not *what* — e.g. `src/server/workflow/engine.ts` opens with a paragraph on the projector pattern and transaction locking; `src/server/workflow/repository.ts` explains the UPDLOCK/request-passing convention; `src/server/workflow/projections/customerBill.ts` explains why this projector runs on `onApprove`/`onReject` rather than `onComplete` (its domain helper owns its own connection, unlike the quotation projector).
- Inline comments call out non-obvious invariants and regression-guards, e.g. `// Regression: the broken count query hardcoded 'u1' here...` in `src/app/api/audit/buildWhere.test.ts`, and `// Concurrent start: a parallel call won the race...` in `engine.ts`.
- Every exported function in `src/server/workflow/*` and most `src/server/*` service modules has a one-to-three-line `/** ... */` doc comment describing purpose, side effects, and transaction/locking behavior — not parameter-by-parameter `@param` tags. Follow this style (prose summary, not verbose JSDoc tags) for new exported functions in server/service code.
## Function Design
## Module Design
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->
## Architecture

## System Overview
```text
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
- Dual data-access style: legacy `fc_*` tables via raw parameterised `mssql`, newer
- Read/write pool separation is enforced at the DB-access layer, not just by convention:
- Approval-bearing entities are modeled through one shared, object-agnostic workflow
- Vehicle status is *derived*, not stored as free-form state — a single resolver
- Every mutating API route returns the same envelope shape; every domain money value
- Offline-first mobile flows assume network is unreliable by design (IndexedDB queue +
## Layers
- Purpose: render UI, own client-side state (TanStack Query for server state)
- Location: `src/app/(dashboard)/*`, `src/app/m/*`, `src/app/r/[token]`
- Contains: Server/Client Components, page-local `_components/`, `_lib/query-keys.ts`
- Depends on: REST API (`fetch`/TanStack Query), never on `src/server/*` directly
- Used by: browser (desktop/mobile web), native Android app calls the API layer directly
- Purpose: HTTP boundary — auth, zod validation, envelope shaping, thin orchestration
- Location: `src/app/api/*/route.ts`
- Contains: `GET`/`POST`/`PATCH` handlers, no business logic beyond wiring
- Depends on: `src/server/*`, `src/lib/*` (auth, db)
- Used by: all client surfaces + native Android + public API consumers
- Purpose: business rules, transactions, cross-table consistency (e.g. dual vehicle
- Location: `src/server/*`
- Contains: pure logic + DB-calling modules, no HTTP concerns
- Depends on: `src/lib/db.ts` (mssql pools), `src/server/db.ts` (Prisma), Fabric client
- Used by: API route handlers only (never imported client-side)
- Purpose: connection pooling, parameterised SQL, ORM models
- Location: `src/lib/db.ts` (raw mssql pools), `src/server/db.ts` (Prisma)
- Contains: pool caching on `globalThis`, `sql` re-export for typed parameters
- Depends on: MSSQL driver, Prisma client
- Used by: `src/server/*` modules and a handful of `src/lib/*` helpers
## Data Flow
### Primary Request Path (mutating action)
### Workflow / Approval Flow
### Vehicle Status Cascade (dual master)
- Server state: TanStack Query on the client, source of truth always the DB (no
- Workflow state: `fc_workflow_instances.status` (`pending → approved | rejected |
- Offline mobile state: IndexedDB FIFO queue (`src/lib/offline/queue.ts`) is
## Key Abstractions
- Purpose: single reusable approval/rejection state machine for any domain entity that
- Examples: `src/server/workflow/engine.ts`, `types.ts`, `repository.ts`, `assignment.ts`
- Pattern: process/step graph (`WorkflowProcess` → `WorkflowStep[]`) walked by
- Purpose: the *only* place workflow lifecycle events are allowed to mutate a real
- Examples: `src/server/workflow/projections/{quotation,detailingReopen,
- Pattern: implements a subset of `onStart`/`onApprove`/`onReject`/`onComplete`; runs
- Purpose: compute a vehicle's single source-of-truth status from multiple underlying
- Examples: `src/server/status/statusResolver.ts`
- Pattern: pure function, priority-ordered `if` chain, returns `{code, vehicleId,
- Purpose: rental movements recorded as an append-only log rather than mutable rows
- Examples: `src/server/rentalEvents.ts`, `rental_events` table
- Pattern: `CHECK_OUT`/`CHECK_IN`/`PICKUP`/`EXCHANGE_IN`/`EXCHANGE_OUT` events, each
- Purpose: uniform contract for every REST endpoint
- Examples: every `src/app/api/**/route.ts`
- Pattern: `{ success: boolean, data?: T, error?: string }`
## Entry Points
- Location: `next.config.ts`, App Router root `src/app/`
- Triggers: `npm run dev` (port 4010, Turbopack) / `npm run build` + `npm start`
- Responsibilities: serves all three web surfaces + REST API
- Location: `server.ts` (`npm run socket`, port `SOCKET_PORT=3002`)
- Triggers: started alongside Next via `npm run dev:all`
- Responsibilities: Socket.IO/SSE fan-out for realtime Command Center toasts
- Location: `src/app/api/**/route.ts` (~50 groups)
- Triggers: HTTP requests from any client surface, native Android, or public API keys
- Responsibilities: auth, validation, delegate to `src/server/*`
- Location: `scripts/*.ts` (run via `npx tsx scripts/<name>.ts`)
- Triggers: manual, explicit sign-off only (per `AGENTS.md`)
- Responsibilities: idempotent DDL (`migrate-*.ts`) and idempotent data seeding
## Architectural Constraints
- **Threading:** Node.js single event loop per process; two Node processes run
- **Global state:** MSSQL connection pools are cached on `globalThis` in `src/lib/db.ts`
- **Transaction scope:** the workflow engine's transactional guarantee only covers code
- **Dual vehicle master:** any write that changes vehicle state must cascade to both
- **No FK on group membership:** `fc_workflow_group_members.user_id` references
## Anti-Patterns
### Bespoke per-feature approval status columns
### Mutating a domain table outside a projector during a workflow transition
### Updating only one vehicle master on a status-affecting write
## Error Handling
- Route handlers wrap logic in `try { ... } catch (error) { console.error(...);
- Workflow engine functions (`engine.ts`) return `ApiResponse<T>` (`{success,data?,
- SQL unique-violations are detected (`isUniqueViolation()`) and treated as idempotent
## Cross-Cutting Concerns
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
- Concurrent `startInstance` races are resolved via a filtered unique index
### Permission resolution (`src/server/workflow/assignment.ts`)
### Seeded Workflow Processes
#### GB_QUOTA — QUOTATION
- **Seed:** `scripts/seed-workflow-processes.ts`
- **Domain table:** `quotations` (+ syncs parent `workshop_jobs`)
- **Steps:** `START` (seq 10, no assignee) → `APPROVAL` (seq 20, `assigneeType=GROUP`,
- **Approver pool:** group `QUOTATION_APPROVERS`, backfilled from legacy
- **Projector:** `src/server/workflow/projections/quotation.ts` — `onComplete` only:
- **Backfill:** existing `quotations` rows with `status='PENDING'` are backfilled into
- **Origin:** lifts side effects out of the legacy
#### GB_REOPEN — DETAILING_REOPEN
- **Seed:** `scripts/seed-workflow-processes.ts`
- **Domain table:** `fc_detailing_jobs` (reopen-request columns from
- **Steps:** identical START/APPROVAL/APPROVED/REJECTED shape;
- **Projector:** `src/server/workflow/projections/detailingReopen.ts` — uses
- **Backfill:** `fc_detailing_jobs` rows with `reopen_status='PENDING'` are backfilled;
#### GB_BILL — CUSTOMER_BILL
- **Seed:** `scripts/seed-customer-bill-workflow.ts` (separate script, run after
- **Domain table:** `fc_customer_bills`
- **Steps:** identical START/APPROVAL/APPROVED/REJECTED shape;
- **Projector:** `src/server/workflow/projections/customerBill.ts` — uses
- **No backfill script** — bills created after this seed enter the workflow going
#### GB_SELFREG — USER_REGISTRATION (dormant)
- **Seed:** `scripts/seed-workflow-processes.ts`
- **Domain table:** `users`
- **Status:** seeded with `enabled=0, active=1` — dormant. Today's SSO login path
- **Steps:** identical shape; `assigneeType=ROLE`, `assigneeRef='super_admin'`
- **Projector:** `src/server/workflow/projections/userRegistration.ts` —
- **No backfill** — dormant process, nothing to backfill
### Operations exposed (`src/server/workflow/index.ts` — the only import surface other
### API surface
- `instances/route.ts` — list/create
- `instances/[id]/{approve,reject,cancel,reassign,history}/route.ts` — per-instance actions
- `my-approvals/route.ts` — polled by the **My Approvals** UI every 30s
- `delegates/route.ts` — set/clear out-of-office delegation
- `admin/{processes,groups}/**` — CRUD for process/step/group definitions (admin only)
### UI
<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->
## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->
## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->



<!-- GSD:profile-start -->
## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
