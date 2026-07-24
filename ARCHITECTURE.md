# FleetOps Architecture

Technical reference for how FleetOps is actually built. Maintenance guide, not a design spec.
For the exhaustive module/workflow/integration map see `docs/SYSTEM-OVERVIEW.md`.

_Snapshot: 2026-06-23_

## Runtime Shape

Next.js 16 (App Router, **Webpack**, dev port 4010) + React 19. A separate Socket.IO server
(`server.ts`, `npm run socket`) handles realtime fan-out. Three app surfaces:

| Surface | Path | Audience |
|---------|------|----------|
| Desktop console | `src/app/(dashboard)/*` (27 routes) | office: CCE, traffic, workshop, finance, admin |
| Mobile console | `src/app/m/*` | field staff (drivers, recovery, workshop) |
| Runner link | `src/app/r/[token]` | external runners, no login (token-gated) |
| REST API | `src/app/api/*` (~50 groups) | both consoles + native Android + public API |

Server-only business logic lives in `src/server/*` (never imported by client components):
workflow engine, incentives, claims/charges/bills, status resolver, audit, mailer, FCM, geocode.

## Data Layer

Three sources (see `src/lib/db.ts`, `.env.example`):

- **GBCR_Platform** (MSSQL, `GBITR01V`) — operational DB, accessed three ways:
  - `getPool()` — write pool (`DB_*`, WriteUser): auth + user mutations.
  - `getReadPool()` — read pool (`PLATFORM_*`, ReadUser): operational reads, dashboards.
  - Prisma client (`src/server/db.ts`, `DATABASE_URL`): typed models.
  - Legacy `fc_*` tables use raw `mssql`; newer modelled tables (`Vehicle`, `Job`,
    `WorkshopJob`, `VehicleEvent`) use Prisma. Both coexist by design.
- **Microsoft Fabric** (Azure AD) — read-only Phase 1: Maximo (`FABRIC_MX_DATABASE`) vehicle
  master + customer agreement; AX/Dataverse (`FABRIC_AX_DATABASE`) finance context.
- **Redis** — socket fan-out + rate limits (optional locally).

### Dual vehicle master (load-bearing)

`fc_fleet_listing` (Excel-sourced legacy master, MX-tallied) and `Vehicle` + `vehicle_statuses`
(modelled + canonical status store) both exist. Status changes flow through
`changeVehicleStatus()` → `vehicle_statuses` (`is_current`). Any write touching vehicle state
must keep both consistent. See `docs/fleet-cascade-map.md`.

## Core Patterns

- **Pool discipline** — both `mssql` pools are cached on `globalThis` (max 10, TLS on,
  `trustServerCertificate` for the internal cert). One pool per role; reconnect on `error`.
- **API envelope** — every route returns `{ success, data?, error? }`.
- **Validation** — `zod` at the boundary; all SQL parameterised; identifiers from constants only.
- **Workflow engine** (`src/server/workflow/`) — object-agnostic state machine. Mutates only
  workflow tables; domain-table changes delegated to **projectors** inside the same SQL
  transaction (atomic commit). Approval entities: QUOTATION, DETAILING_REOPEN, CUSTOMER_BILL,
  USER_REGISTRATION (dormant).
- **Vehicle status** — derived by priority in `src/server/status/statusResolver.ts`
  (breakdown > replacement > manual > unknown); transitions validated in `transitions.ts`.
- **Money** — `DECIMAL(12,2)` SGD everywhere. Daily refs (`CLM-`/`CC-`/`CB-`/voucher) minted
  per-day; callers retry on unique-violation.
- **Offline** — IndexedDB FIFO queue (`src/lib/offline/queue.ts`), idempotent replay
  (`clientReportId`), retry rules (drop on 2xx/409, fail after 3×422, keep on 5xx/network).
- **Realtime** — SSE/socket (`src/server/events.ts`) for live Command Center toasts.

## Auth

- Web: JWT (`JWT_SECRET`) via `src/lib/auth.ts`; Azure AD/Entra SSO (`/api/auth/sso`).
- Mobile: separate 30-day JWT (`MOBILE_JWT_SECRET`), minted from web login.
- Public API: hashed keys (`GBCR_API_KEYS_JSON`) mapped to service users, rate-limited.
- RBAC: per-field, deny-by-default (`fc_field_permissions`); `super_admin` bypass.

## Verification Baseline

```bash
npm run lint            # eslint — must be 0 errors
npx tsc --noEmit        # typecheck
npm test                # vitest (run it for the live count - totals drift; don't hardcode here)
npm run build           # production build with placeholder env (CI gate)
```

CI (`.github/workflows/ci.yml`): lint → test → build → container image (GHCR). `npm ci` requires
`package-lock.json` regenerated on **linux** (the CI image) — macOS-generated locks drop
linux-only optional deps and break `npm ci`.
