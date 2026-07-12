# Technology Stack

**Analysis Date:** 2026-07-12

## Languages

**Primary:**
- TypeScript (strict mode) — entire `src/` app, server code, and `scripts/`. `tsconfig.json` targets `ES2017`, `strict: true`, path alias `@/*` → `./src/*`.

**Secondary:**
- SQL (T-SQL / SQL Server dialect) — raw parameterized queries throughout `src/server/**`, `src/lib/db.ts`, and migration scripts in `scripts/*.ts`. No query builder; hand-written `mssql` `.request().input(...).query(...)` calls everywhere, including inside the workflow engine (`src/server/workflow/repository.ts`).
- Shell/Bash — deployment and one-off scripts under `scripts/`, `deploy/`.

## Runtime

**Environment:**
- Node.js `>=24.0.0` (enforced via `package.json` `engines`).
- Next.js `16.2.6` App Router, React `19.2.4` / React DOM `19.2.4`.
- AGENTS.md flags this explicitly: "This is NOT the Next.js you know — breaking changes vs. training-data assumptions. Consult `node_modules/next/dist/docs/` before writing route/config code."

**Package Manager:**
- npm (lockfile present: `package-lock.json`).

## Frameworks

**Core:**
- Next.js 16 (App Router, `output: 'standalone'`) — `next.config.ts`. Turbopack enabled for dev (`next dev --turbopack`).
- React 19 — server components + client components under `src/app/(dashboard)`, `src/app/(auth)`, `src/app/m` (mobile), `src/app/q` (quotation portal), `src/app/j`, `src/app/r`.
- Tailwind CSS 4 (`@tailwindcss/postcss`, `tailwindcss` devDependency) — design tokens as CSS variables in `src/app/globals.css` (see `DESIGN_SYSTEM.md`).
- Socket.IO 4.8 — standalone realtime server (`server.ts` + `src/server/socket.ts`) running on `SOCKET_PORT` (default 3002), separate process from the Next.js server, started via `npm run socket` / `npm run dev:all`.
- Prisma 7.7 (`@prisma/client`, `@prisma/adapter-mssql`) — ORM layer over SQL Server (`prisma/schema.prisma`), used for the canonical `Vehicle` / `vehicle_statuses` / `User` / `Job` etc. domain models. Coexists with hand-written `mssql` queries for legacy `fc_*` tables (dual-master pattern, see `docs/fleet-cascade-map.md`).
- node-cron 4.2 — in-process scheduler inside `server.ts` for the daily Fleet Listing / Fabric sync job (`FLEET_LISTING_CRON`, default `0 2 * * *` Asia/Singapore).

**Testing:**
- Vitest 4.1 (`vitest.config.ts`) — unit/integration tests, jsdom environment via `@testing-library/react` + `@testing-library/jest-dom`. Run: `npm test` (`vitest run`).
- Playwright 1.59 (`playwright.config.ts`) — E2E tests under `tests/e2e`, `baseURL http://localhost:4010`. Run: `npm run test:e2e`.

**Build/Dev:**
- ESLint 9 (flat config, `eslint.config.mjs`, `eslint-config-next`) — `npm run lint`.
- TypeScript 5 compiler in noEmit mode — `npx tsc --noEmit`.
- tsx 4.21 — runs TypeScript scripts directly (`server.ts`, `scripts/*.ts`) without a build step.
- knip (`knip.json`) — unused-code/dependency detection.
- Prisma CLI — `npm run prisma:generate`, `npm run prisma:migrate`.

## Key Dependencies

**Critical:**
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

**Infrastructure:**
- `dotenv` 17.4 — loads `.env.local` in standalone scripts (`scripts/*.ts`) that run outside the Next.js runtime (which loads env itself).
- `node-cron` — see above (Fabric/fleet sync scheduling).

## Configuration

**Environment:**
- Configured entirely via process env vars, loaded by Next.js automatically (`.env.local`) or via `dotenv.config({ path: '.env.local' })` in standalone `scripts/*.ts`.
- `.env.example` documents the full variable set (file present; contents not reproduced here per policy — see INTEGRATIONS.md for the categorized variable list derived from actual `process.env` usage in source).
- Key configs required: SQL Server write/read pool credentials (`DB_*`), Azure AD app registration (`AZURE_AD_*` / `AZURE_*`), Fabric SQL endpoint (`FABRIC_*`), JWT secrets (`JWT_SECRET`, `MOBILE_JWT_SECRET`), Redis (`REDIS_URL`), SMTP (`SMTP_*`, `MAIL_*`), FCM (`FCM_SERVICE_ACCOUNT_JSON`/`_PATH`), LLM keys (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`), LTA DataMall (`LTA_DATAMALL_KEY`).

**Build:**
- `next.config.ts` — `output: 'standalone'`, `poweredByHeader: false`, `serverExternalPackages: ['mssql']` (keeps `mssql` out of the Turbopack/webpack bundle graph, loaded as a native Node module), `proxyClientMaxBodySize: '25mb'` (raised from Next's 10MB default specifically to support ~13MB CCE fleet-listing Excel uploads), `allowedDevOrigins` allowlist for LAN/Tailscale dev access, and defense-in-depth security headers (`X-Content-Type-Options`, `X-Frame-Options`, CSP `frame-ancestors 'none'`, etc.) scoped to the public workshop quotation portal routes (`/q/:path*`, `/api/quotations/portal/:path*`).
- `tsconfig.json` — strict TS, `moduleResolution: bundler`, Next.js TS plugin.
- `prisma.config.ts` + `prisma/schema.prisma` — SQL Server datasource, generates `@prisma/client`.
- `Dockerfile` + `docker-compose.yml` — containerized deploy running two processes from one image (Next.js standalone server on 4010, Socket.IO on 3002), with a `redis` sidecar service and an `/api/health` healthcheck.

## Platform Requirements

**Development:**
- Node.js 24+, local or LAN-reachable SQL Server, optional local Redis (falls back to in-memory rate limiting without it).
- `npm run dev:all` runs both the Socket.IO/cron process (`tsx server.ts`) and Next.js dev server (port 4010) concurrently.
- Mobile field-capture app development uses Tailscale for LAN access (`allowedDevOrigins` in `next.config.ts` lists Tailscale/LAN IPs).

**Production:**
- Deployed as a standalone Next.js build (`output: 'standalone'`) behind a reverse proxy/DMZ for the public quotation portal (`/q`, `/api/quotations/portal`) — see `PORTAL_DEPLOYMENT.md`.
- Depends on: SQL Server (write + read pools, plus a separate Fabric SQL analytics endpoint for Maximo mirror data), Redis (rate limiting), SMTP relay, optional Firebase project (FCM), optional Anthropic/OpenAI API access, optional LTA DataMall API access.
- `docker-compose.yml` / `Dockerfile` used for containerized deployment with a `redis` sidecar.

---

*Stack analysis: 2026-07-12*
