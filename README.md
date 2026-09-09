# FleetOps Command Center

Goldbell's internal operations cockpit for fleet detailing, replacement vehicles, breakdown recovery, and the runner / workshop network that keeps customers moving. A Next.js 16 web app paired with an Android runner companion app and a real-time socket transport.

## Stack

- **Web:** Next.js 16 (App Router, Webpack), React 19, TanStack Query, Tailwind v4
- **Database:** Microsoft SQL Server (`GBCR_Platform`) accessed via Prisma 7 + `mssql`
- **Realtime:** Socket.IO server (`server.ts`) on a separate port
- **Cache / pub-sub:** Redis (used for socket fan-out and rate limits)
- **Auth:** JWT cookies + Azure AD / Entra SSO
- **Mobile:** Android (Kotlin) runner app under `mobile/`
- **External data:** Microsoft Fabric (Maximo + AX), OpenAI / Anthropic, Firebase Cloud Messaging

## Prerequisites

- Node.js **>= 24** (see `engines.node` in `package.json`)
- Docker + Docker Compose (for Redis; the app container is optional)
- Network reachability to the GBCR MSSQL host (`GBITR01V`) — you cannot run integration paths without it
- Android Studio (Flamingo+) only if you also need to build the runner app
- Java 17 + Gradle if you build mobile from the CLI

## Quick Start

```bash
# 1. Configure environment
cp .env.example .env.local
# Then fill in at least the required values listed below.

# 2. Bring up Redis (and optionally the app container)
docker-compose up -d redis

# 3. Install dependencies
npm install

# 4. Generate the Prisma client
npm run prisma:generate

# 5. Run web + socket server together
npm run dev:all
# Or run the Next dev server only:
#   npm run dev
# And the socket server in a second terminal:
#   npm run socket
```

Web app: http://localhost:4010 — Socket: ws://localhost:3002

## Required environment variables

The full list lives in `.env.example`. The minimum to bring the app up against a real database:

- `PUBLIC_APP_URL` — e.g. `http://localhost:4010`. Drives the SSO `redirect_uri`.
- `DATABASE_URL` — Prisma connection string for `GBCR_Platform`.
- `PLATFORM_SERVER`, `PLATFORM_DATABASE`, `PLATFORM_USER`, `PLATFORM_PASSWORD` — read pool.
- `DB_SERVER`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` — write pool (auth, users, mutations).
- `JWT_SECRET` — required to sign session cookies.
- `AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET`, `AZURE_AD_REDIRECT_URI` — SSO.
- `REDIS_URL` — defaults to `redis://localhost:6379` for local dev.
- `SOCKET_PORT` (default `3002`), `NEXT_PUBLIC_SOCKET_PORT` to match.
- `MOBILE_JWT_SECRET` — required for any production start (≥ 32 chars, must differ from `JWT_SECRET`; the server refuses to boot otherwise — see `src/instrumentation.ts`). Dev may leave it blank to fall back to `JWT_SECRET`.

Optional but commonly needed: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `FCM_SERVICE_ACCOUNT_JSON`, `FABRIC_SQL_ENDPOINT`.

SharePoint-primary uploads (off by default): set `SHAREPOINT_ENABLED=true` after Entra `Sites.Selected` grant on PowerAppForm — see [docs/SHAREPOINT_ATTACHMENTS.md](docs/SHAREPOINT_ATTACHMENTS.md).

## Ports

| Port | Service                        |
|------|--------------------------------|
| 4010 | Next.js web app                |
| 3002 | Socket.IO realtime server      |
| 5432 | (reserved for future Postgres) |
| 6379 | Redis                          |

## Database migrations

Schema is managed with Prisma against the live MSSQL instance. The shipping baseline is the SQL in `prisma/migrations/`.

```bash
# Apply pending migrations against DATABASE_URL
npm run prisma:migrate

# Regenerate the typed client after editing schema.prisma
npm run prisma:generate
```

Bulk import scripts live under `scripts/import/` and `scripts/import-fleet-domains.ts`. They expect the same env vars as the app and are safe to re-run.

SharePoint mapping table (idempotent): `npx tsx scripts/add-sharepoint-files-table.ts` — see [docs/SHAREPOINT_ATTACHMENTS.md](docs/SHAREPOINT_ATTACHMENTS.md).

## Running the mobile app

The runner / inspection companion app lives in `mobile/`. See `mobile/README.md` for full details.

```bash
cd mobile
./gradlew assembleDebug    # builds APK
# or open the project in Android Studio and run on an emulator/device.
```

The mobile app talks to the same backend over HTTPS + sockets. Use `MOBILE_JWT_SECRET` to mint short-lived runner tokens.

## Tests

- Unit / integration: `npm test` (Vitest)
- E2E: `npm run test:e2e` (Playwright). Browsers must be installed once via `npx playwright install`.
- Load-test snippets live under `tests/load/` (k6).

## Lint, typecheck, build

```bash
npm run lint       # ESLint, must report 0 errors
npx tsc --noEmit   # TypeScript typecheck
npm run build      # production build
npm start          # serve the production build on 4010
```

## Project structure

- `src/app/` — Next.js App Router routes, including the dashboard surfaces
- `src/components/` — shared UI primitives and feature modules
- `src/server/` — server-only helpers (audit, sync, events, permissions)
- `src/lib/` — DB pools, auth, Redis, shared utilities
- `prisma/` — schema, migrations, generated client
- `mobile/` — Android Kotlin app
- `scripts/` — one-off imports, generators, ad-hoc tooling
- `docs/` — architecture notes, workflow diagrams

## Notes

This codebase ships with `AGENTS.md` for AI-assisted development. Read it first if you are using Claude Code, Cursor, or similar tooling — Next.js 16 has breaking changes that earlier model snapshots will get wrong.
