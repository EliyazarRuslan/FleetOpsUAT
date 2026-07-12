# External Integrations

**Analysis Date:** 2026-07-12

## APIs & External Services

**AI / LLM (two independent providers, two separate chat surfaces):**
- Anthropic Claude — `src/app/api/chat/route.ts`. SDK: `@anthropic-ai/sdk` 0.89. Model: `claude-haiku-4-5-20251001`. Auth: `ANTHROPIC_API_KEY`.
- OpenAI — `src/app/api/ai/chat/route.ts`. SDK: `openai` 6.34 (streaming via `chat.completions.create`). Model: `gpt-4o-mini`. Auth: `OPENAI_API_KEY`. Client is lazily instantiated and cached (`getOpenAI()`).

**Government / traffic data:**
- LTA DataMall (Singapore Land Transport Authority) — `src/app/api/traffic/live-map/route.ts`. REST fetch against LTA's public API. Auth: `LTA_DATAMALL_KEY` (throws if unset). Feeds the Leaflet live vehicle map / traffic heatmap.

**Microsoft Fabric (Maximo mirror — vehicle master authority):**
- `src/server/fabric/sync.ts` + `src/lib/fabric-auth.ts`. Connects to a Fabric Lakehouse SQL analytics endpoint (`FABRIC_SQL_ENDPOINT`) mirroring Maximo's `GBMXDB01V` database (`FABRIC_MX_DATABASE`), reading `dbo.ASSET` filtered to `SITEID='GBCR'` and active/operating statuses.
  - Auth is Azure AD (Entra) token-based via `@azure/identity` (`ClientSecretCredential` when `AZURE_AD_CLIENT_ID/SECRET/TENANT_ID` are set, else `DefaultAzureCredential`), OR Azure AD password auth when `FABRIC_USERNAME`/`FABRIC_PASSWORD` (+ tenant/client id) are set — see `buildFabricSqlConfig()` in `src/lib/fabric-auth.ts`.
  - Fabric is described in-code as "the AUTHORITY source — when synced, it overrides Excel imports."
  - Sync is upserted into the local write pool (`DB_SERVER`/`DB_NAME`/`DB_USER`/`DB_PASSWORD`) inside a transaction (`upsertVehicles`).
  - Scheduled daily via `node-cron` in `server.ts` (`FLEET_LISTING_CRON`, default `0 2 * * *` Asia/Singapore; `FLEET_LISTING_CRON=off` disables it). The cron job calls `runFleetListingImport()` (`src/server/imports/fleetListingImport.ts`), which is skip-if-unchanged (compares Maximo row count + `MAX(statusdate)` against the last successful sync).

**CRM (Freshsales-backed, `CRMAPP01V_DEV`) — designed, not yet implemented:**
- `CRM_INTEGRATION.md` documents a proposed integration: FleetOps as a read-only consumer of CRM customer/contract data via (a) shared StagingDB pipelines (`MX-CRM`/`AX-CRM` via SSIS) reusing `getReadPool()`, and (b) later a thin REST lookup client under `src/server/crm/*` (not yet present in the tree). No live code exists for this yet — it is a draft design (`Status: proposal`, dated 2026-06-23).

## Data Storage

**Databases:**
- Microsoft SQL Server — the single database, accessed through **two separate connection pools** with distinct credentials (`src/lib/db.ts`):
  - `getPool()` — write pool, `DB_SERVER`/`DB_NAME` (or `DB_DATABASE`)/`DB_USER`/`DB_PASSWORD`/`DB_PORT` — "WriteUser" — used for auth routes, user mutations, and all workflow-engine writes.
  - `getReadPool()` — read pool, `PLATFORM_SERVER`/`PLATFORM_DATABASE`/`PLATFORM_USER`/`PLATFORM_PASSWORD`/`PLATFORM_PORT` — "ReadUser" — used for operational read queries/dashboards.
  - Both pools use `mssql` with TLS encryption by default (`encrypt` toggleable per-prefix via `${PREFIX}_ENCRYPT`) and `trustServerCertificate: true` for self-signed internal certs.
  - AGENTS.md calls this split out as a **protected convention**: "reads via `getReadPool()` (ReadUser), mutations via `getPool()` (WriteUser). Auth/user writes only on the write pool."
- Prisma (`prisma/schema.prisma`, provider `sqlserver`) targets the same SQL Server instance as a second access path for canonical domain models (`User`, `Vehicle`, `Job`, `WorkshopJob`, etc.), coexisting with raw `mssql` queries against legacy `fc_*` tables — the "dual vehicle master" pattern documented in `docs/fleet-cascade-map.md` and called out in `AGENTS.md` as protected: writes that change a vehicle's status must cascade to both `fc_fleet_listing` (legacy) and `Vehicle` + `vehicle_statuses` (Prisma) via `changeVehicleStatus()`.
- A separate Fabric SQL analytics endpoint (read-only, Maximo mirror) is a third SQL Server-compatible connection target, used only by the Fabric sync job — see above.

**File Storage:**
- Local filesystem only — `src/lib/file-storage.ts`. Root directory configurable via `FILE_STORAGE_ROOT` (defaults to `storage/` under `process.cwd()`). Path traversal is guarded (`resolvePath()` rejects anything outside the resolved storage root). Stored file URLs must match `^/uploads/` per `AGENTS.md` (XSS guard).
- `src/lib/photoStore.ts` (`PHOTO_STORE` env var) provides a similar photo-specific storage abstraction, likely with the same local-filesystem backing (mobile field-capture photos).

**Caching:**
- Redis (`ioredis`, `REDIS_URL`, default `redis://localhost:6379`) — used exclusively for rate limiting (`src/lib/rate-limit.ts`), not general-purpose caching. Implements atomic `INCR`/`PEXPIRE NX`/`PTTL` pipelines for a sliding-window-ish limiter (15 min window, 5 max attempts). Falls back to an in-memory limiter (fail-closed, not fail-open) when Redis is unreachable, and gives up retrying after `MAX_REDIS_CONNECT_RETRIES` (5) to avoid blocking the event loop via a flooded stdout pipe.
- `docker-compose.yml` runs a `redis:7-alpine` sidecar for containerized deployments.

## Authentication & Identity

**Primary web auth — Azure AD (Entra) SSO + JWT session cookie:**
- `src/app/api/auth/sso/route.ts` initiates an OAuth2/OIDC-style flow against Azure AD (`AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID`, optional static `AZURE_AD_REDIRECT_URI`), with a signed `state` JWT (10-min expiry, `JWT_SECRET`) carrying the post-login redirect target (open-redirect guarded via `sanitizeRedirect()` — only same-origin relative paths allowed).
- `src/app/api/auth/sso/callback/route.ts` completes the flow.
- On success, `src/lib/auth.ts` issues an app-level session: HS256 JWT (`JWT_SECRET`, min 32 chars, 8-hour expiry — intentionally shorter than "GBCR's 24h") signed with `jose`, stored in an `httpOnly`, `sameSite=lax` cookie (`fleetops_token`). `Secure` flag follows the actual request protocol (via `x-forwarded-proto`) to avoid breaking LAN/Tailscale HTTP testing, overridable with `COOKIE_SECURE`.
- Passwords (non-SSO fallback path) hashed with `bcryptjs` (cost 12).

**Mobile auth:**
- Parallel SSO flow under `src/app/api/mobile/auth/sso/{start,callback}/route.ts` and `src/app/api/mobile/auth/from-web/route.ts`, using `AZURE_AD_MOBILE_REDIRECT_URI` and a separate `MOBILE_JWT_SECRET` (`src/lib/mobile-auth.ts`) — a distinct signing secret from the web session token.

**Fabric/Azure service auth (machine-to-machine, not user-facing):**
- `src/lib/fabric-auth.ts` — `@azure/identity` `ClientSecretCredential` (app registration: `AZURE_AD_CLIENT_ID`/`AZURE_CLIENT_ID` + `AZURE_AD_CLIENT_SECRET`/`AZURE_CLIENT_SECRET` + tenant) or `DefaultAzureCredential`, OR Azure AD Password auth (`FABRIC_USERNAME`/`FABRIC_PASSWORD`, resolvable also from `AZURE_AD_USERNAME`/`AZURE_AD_PASSWORD`) for the Fabric SQL analytics endpoint scope `https://database.windows.net/.default`.

**Authorization:**
- RBAC, deny-by-default, via `fc_field_permissions` (`role::module::field` grants); `super_admin` bypasses all checks (per `AGENTS.md`). The workflow engine's `canActOnInstance()` (`src/server/workflow/assignment.ts`) independently grants `super_admin` unconditional action rights on any pending approval.

## Monitoring & Observability

**Error Tracking:**
- None detected — no Sentry/Datadog/etc. SDK in `package.json`. Errors are handled with `console.error` (per `AGENTS.md`: "fire-and-forget side effects must still `console.error`").

**Logs:**
- `console.log` / `console.error` / `console.warn` throughout server code (rate limiter, workflow engine, Fabric sync, cron job) — no structured logging library.

## CI/CD & Deployment

**Hosting:**
- Standalone Next.js build (`output: 'standalone'`), containerized via `Dockerfile` + `docker-compose.yml` (app container exposes 4010 for HTTP and 3002 for Socket.IO; healthcheck hits `/api/health`).
- Public workshop quotation portal (`/q`, `/api/quotations/portal`) is exposed via a DMZ reverse proxy; hardened response headers are applied at the Next.js layer as defense-in-depth (`PORTAL_DEPLOYMENT.md`).

**CI Pipeline:**
- GitHub Actions (`.github/` directory present). Per `AGENTS.md`, CI runs `lint`, `tsc --noEmit`, `test` (vitest), and `build` — matching the local verification steps developers must run first.

## Environment Configuration

**Required env vars (grouped by concern, derived from `process.env.*` usage in source — not from reading `.env` file contents):**

- **Local SQL Server (write pool / WriteUser):** `DB_SERVER`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_PORT`.
- **Local SQL Server (read pool / ReadUser):** `PLATFORM_*` equivalents (server/database/user/password/port — see `src/lib/db.ts`; not separately captured by the grep above because they're referenced via bracket-notation template, e.g. `process.env['PLATFORM_SERVER']`).
- **Microsoft Fabric (Maximo mirror):** `FABRIC_SQL_ENDPOINT`, `FABRIC_MX_DATABASE` (default `GBMXDB01V`), `FABRIC_USERNAME`, `FABRIC_PASSWORD`.
- **Azure AD / Entra (shared by SSO + Fabric auth):** `AZURE_AD_TENANT_ID` / `AZURE_TENANT_ID`, `AZURE_AD_CLIENT_ID` / `AZURE_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET` / `AZURE_CLIENT_SECRET`, `AZURE_AD_REDIRECT_URI`, `AZURE_AD_MOBILE_REDIRECT_URI`, `AZURE_AD_USERNAME`, `AZURE_AD_PASSWORD`.
- **Sessions:** `JWT_SECRET` (≥32 chars, web session + SSO state), `MOBILE_JWT_SECRET` (mobile session), `COOKIE_SECURE` (override).
- **Redis:** `REDIS_URL`.
- **Mail:** `MAIL_TRANSPORT`, `MAIL_FROM`, `MAIL_REPLY_TO`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`.
- **Push notifications:** `FCM_SERVICE_ACCOUNT_JSON` (inline JSON) or `FCM_SERVICE_ACCOUNT_PATH` (file path) — either optional, functions no-op if absent.
- **AI:** `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`.
- **Traffic:** `LTA_DATAMALL_KEY`.
- **URLs/ports:** `PUBLIC_APP_URL`, `NEXT_PUBLIC_APP_URL`, `PORTAL_PUBLIC_URL`, `NEXT_PUBLIC_SOCKET_URL`, `NEXT_PUBLIC_SOCKET_PORT`, `SOCKET_PORT`, `PORT`, `INTERNAL_PORT`.
- **File storage:** `FILE_STORAGE_ROOT`, `PHOTO_STORE`.
- **Fleet sync cron:** `FLEET_LISTING_CRON`, `FLEET_LISTING_CRON_TZ`, `FLEET_LISTING_DELETE_STALE`.
- **TLS (bare-metal deploy):** `TLS_CERT_PATH`, `TLS_KEY_PATH`, `NODE_TLS_REJECT_UNAUTHORIZED`.
- **Misc:** `NODE_ENV`, `RUNNER_ALLOW_DESKTOP`, `DATABASE_URL` (Prisma).

**Secrets location:**
- `.env.local` (git-ignored, present locally) for real values; `.env.example` documents the shape (existence noted only — not read for this report per security policy). Docker deployment injects `.env.local` via `env_file:` in `docker-compose.yml`.

## Webhooks & Callbacks

**Incoming:**
- Azure AD OAuth callback: `src/app/api/auth/sso/callback/route.ts` (web), `src/app/api/mobile/auth/sso/callback/route.ts` (mobile).
- No third-party product webhooks (Stripe-style) detected.

**Outgoing:**
- None detected as outbound webhooks. Realtime "push" to connected clients is via Socket.IO (`src/server/socket.ts`), not HTTP webhooks — event channels: `breakdown:new`, `breakdown:updated`, `status:changed`, `job:created`, `job:updated`, `workshop:updated`, `fleet:updated`.
- FCM push notifications (`src/server/fcm.ts`) are the outbound channel to the mobile app for job/status changes, distinct from the Socket.IO channel used by the web app.

---

## Deep Dive: FleetOps Workflow Engine (`src/server/workflow/`)

A generic, **object-agnostic** approval/workflow engine — not tied to any single domain concept (quotations, reopen requests, etc.). It is explicitly modeled after Maximo's workflow concept (per project memory: "Maximo-inspired approval engine"). AGENTS.md marks it **protected**: "don't mutate domain tables outside a projector for approval-bearing entities."

### File map

| File | Responsibility |
|------|-----------------|
| `src/server/workflow/types.ts` | Shared TS types (camelCase) mapped 1:1 to snake_case DB columns. |
| `src/server/workflow/repository.ts` | All raw parameterized SQL against the `fc_workflow_*` tables — the only file that touches workflow-engine tables directly. |
| `src/server/workflow/engine.ts` | Public API: `startInstance`, `approve`, `reject`, `cancel`, `reassign`, `setDelegate`/`clearDelegate`, `listPendingForUser`. Owns transaction boundaries and orchestrates repository + projector calls atomically. |
| `src/server/workflow/assignment.ts` | Actor resolution: who may act on a step (PERSON / ROLE / GROUP / pinned assignee / delegate / `super_admin`). |
| `src/server/workflow/projections/index.ts` | `Projector` interface (`onStart`/`onApprove`/`onReject`/`onComplete`) + registry mapping each `WorkflowObjectType` to its projector. |
| `src/server/workflow/projections/quotation.ts` | `QUOTATION` projector — flips `quotations.status` and syncs `workshop_jobs.quotation_status`/`quotation_amount` `onComplete`. |
| `src/server/workflow/projections/detailingReopen.ts` | `DETAILING_REOPEN` projector. |
| `src/server/workflow/projections/userRegistration.ts` | `USER_REGISTRATION` projector (currently dormant process — see seeding below). |
| `src/server/workflow/projections/customerBill.ts` | `CUSTOMER_BILL` projector — delegates to `onBillApproved`/`onBillRejected` in `src/server/customerBills.ts` (its own pooled connection, not the engine's transaction — see note below). |
| `src/server/workflow/index.ts` | Barrel export. |

### Database schema (SQL Server, created by `scripts/migrate-workflow-engine.ts`)

Six tables, all idempotently created (guarded by `INFORMATION_SCHEMA`/`sys.indexes` existence checks, safe to re-run):

- **`fc_workflow_processes`** — one row per process definition/revision. Unique `(process_key, revision)`. A **filtered unique index** `UX_wf_proc_active` enforces exactly one `active=1 AND enabled=1` row per `object_type` — this is how "one active process per object type" is guaranteed at the DB level, not just in application code.
- **`fc_workflow_steps`** — ordered steps per process (`sequence`), forming a graph via `on_approve_step_key` / `on_reject_step_key` string references (not FKs) to other steps' `step_key`. `step_type` is `START | APPROVAL | TERMINAL`. `assignee_type` is `PERSON | ROLE | GROUP`; `assignee_ref` holds the concrete reference (user id string, role name, or group key). FK cascade-deletes with its parent process.
- **`fc_workflow_groups`** / **`fc_workflow_group_members`** — named approver pools (e.g. `QUOTATION_APPROVERS`). `group_members.user_id` intentionally has **no FK** to `users` (cross-domain reference kept loose).
- **`fc_workflow_instances`** — one row per live run of a process against one object (`object_type` + `object_id`, both loosely typed strings — no FK to the domain table). A **filtered unique index** `UX_wf_inst_open` enforces at most one `status='pending'` instance per `(object_type, object_id)` pair — the mechanism `startInstance()` relies on for idempotent concurrent starts (see below).
- **`fc_workflow_actions`** — full audit log of every transition (`START`/`APPROVE`/`REJECT`/`REASSIGN`/`DELEGATE`/`CANCEL`), FK cascade-deleted with its instance.
- **`fc_workflow_delegates`** — out-of-office delegation (`user_id` → `delegate_user_id`, optional date range). Filtered unique index `UX_wf_delegate_active` allows only one active delegate per user.

### Concurrency & transaction model

- Every state-changing engine call (`startInstance`, `decide` [shared approve/reject], `cancel`, `reassign`) opens an explicit `sql.Transaction` on the **write pool** (`getPool()`), and every SQL statement inside that call shares one `sql.Request` bound to the transaction.
- `approve`/`reject` (via the internal `decide()` function) take an `UPDLOCK, ROWLOCK` hint when reading the instance row (`repo.getInstanceById(id, request, true)`), serializing concurrent approve/reject attempts on the same instance.
- `startInstance()` is idempotent by relying on the DB-level filtered unique index rather than an app-level check-then-insert lock: if two concurrent calls both pass the initial "does an open instance exist?" check, the loser's `INSERT` hits `UX_wf_inst_open` and throws a unique-violation (SQL Server error 2601/2627), which `isUniqueViolation()` detects; the engine then re-reads and returns the winner's instance instead of failing.
- The projector call for the relevant lifecycle hook (`onStart`/`onApprove`/`onReject`/`onComplete`) runs **inside the same transaction**, using a fresh `sql.Request(tx)` — so the domain-table mutation and the workflow-state transition commit or roll back together atomically. This is the core architectural guarantee: "any change to a real domain table is delegated to a projector... which runs inside the same transaction as the workflow state change" (`engine.ts` module doc).
- Exception to the shared-transaction rule: the `CUSTOMER_BILL` projector (`projections/customerBill.ts`) deliberately does **not** use `ctx.request` — its `onBillApproved`/`onBillRejected` helpers (`src/server/customerBills.ts`) own their own pooled connection and are wired on `onApprove`/`onReject` rather than `onComplete`. They are documented as "intentionally idempotent + status-guarded so a re-run is a no-op," and a thrown error there still propagates up to roll back the engine's own transaction (partial-atomicity workaround, not full two-phase commit).

### Actor resolution & authorization (`assignment.ts`)

Priority order for "can `userId` (with `roles`) act on this pending instance":
1. `super_admin` role → always allowed.
2. If the instance has a pinned `assignedUserId` (set at start, or via `reassign()`) → only that user or their active delegate.
3. `PERSON` step → the referenced user id, or their active delegate.
4. `ROLE` step → `roles` includes the step's `assigneeRef`.
5. `GROUP` step → membership in `fc_workflow_group_members` for that group, or delegate-of-a-member.

Delegation (`fc_workflow_delegates`) is resolved transitively in both directions: `getActiveDelegateUserId(principalId)` (who covers for X) and `getPrincipalsForDelegate(delegateUserId)` (who has delegated to me), both date-range-bounded (`from_date`/`to_date` against `CAST(SYSDATETIME() AS DATE)`).

### Seeded processes (`scripts/seed-workflow-processes.ts`, run once, idempotent)

All processes reuse a shared 4-step `APPROVAL_FLOW(assigneeType, assigneeRef)` template: `START → APPROVAL → {APPROVED | REJECTED}` (both terminal).

| Process key | Object type | State | Assignee | Notes |
|---|---|---|---|---|
| `GB_QUOTA` | `QUOTATION` | enabled + active | `GROUP:QUOTATION_APPROVERS` | Migrates legacy `fc_quotation_approvers` rows into the new group; backfills existing `PENDING` quotations as open instances. |
| `GB_REOPEN` | `DETAILING_REOPEN` | enabled + active | `GROUP:REOPEN_APPROVERS` | Backfills `fc_detailing_jobs` rows with `reopen_status='PENDING'`; resolves the free-text `reopen_requested_by` string against `users.full_name`/`email` (skips unresolvable rows rather than fabricating an initiator, since `initiated_by` is `NOT NULL`). |
| `GB_SELFREG` | `USER_REGISTRATION` | **dormant** (`enabled=0`, `active=1`) | `ROLE:super_admin` | Staged for a future manual-approval registration flow; the current auto-active SSO path is unchanged. No backfill. |

`FUTURE` object types deliberately not seeded (per script comment): `ACCIDENT_CLAIM`, `WORK_ORDER`, `VEHICLE_STATUS` — their modules aren't ready yet.

A fourth object type, `CUSTOMER_BILL`, has its own seed script: `scripts/seed-customer-bill-workflow.ts` (not detailed above — same pattern).

### API surface consuming the engine

Web (staff-facing):
- `src/app/api/workflow/instances/route.ts`, `.../[id]/approve|reject|cancel|reassign|history/route.ts`, `.../my-approvals/route.ts` — the generic instance-lifecycle API.
- `src/app/api/workflow/admin/{processes,steps,groups,groups/[id]/members}/route.ts` — process/step/group administration.
- `src/app/api/workflow/delegates/route.ts` — delegation management.
- `src/app/api/workshop/quotations/[qid]/{approve,reject}/route.ts` and `src/app/api/workshop/[id]/quotations/route.ts` — legacy quotation routes now backed by the engine + `quotationProjector`.
- `src/app/api/detailing/completed/[id]/approve-reopen/route.ts` — reopen approval.
- `src/app/api/quotations/portal/[token]/submit/route.ts` — public quotation portal submission, which starts a `QUOTATION` workflow instance.

Mobile:
- `src/app/api/mobile/workflow/instances/[id]/{approve,reject}/route.ts`, `.../my-approvals/route.ts`.
- `src/app/api/mobile/assignments/[id]/reopen/route.ts`.

### Integration with the rest of the system

- **Auth/roles:** `Role` type comes from `@/types/auth`; the engine's role-based `ROLE` assignee type and `super_admin` bypass reuse the same RBAC role vocabulary as the rest of FleetOps (`fc_field_permissions`), giving one consistent permission model across ordinary CRUD and workflow approvals.
- **Realtime:** the engine itself does not emit Socket.IO events directly (no `socket` import in `engine.ts`/`repository.ts`); realtime notification of workflow changes, if any, is the responsibility of the calling API route, not the engine layer.
- **Domain coupling is one-directional and injectable:** the engine imports nothing from domain modules except through the `getProjection()` registry lookup — new object types are added by writing a new projector file and registering it in `projections/index.ts`, without touching `engine.ts` or `repository.ts`.

---

*Integration audit: 2026-07-12*
