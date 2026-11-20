# Maximo Work-Order Sync (M1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep one Maximo work order per workshop job in step with that job's finally-approved quotations, proven end to end against a mock Maximo.

**Architecture:** A per-job link table holds a signature of what is approved and of what was last pushed. A one-minute scheduled job marks jobs whose signatures differ and syncs them through a gateway port (mock now, real in M2). Nothing hooks into the approval code; the sync reads committed state.

**Tech Stack:** Next.js 16 App Router, TypeScript, `mssql` (SQL Server 2022, compat 150), node-cron in `server.ts`, Vitest (`vi.hoisted` + `vi.mock`, no real DB), TanStack Query, zod.

**Spec:** `docs/superpowers/specs/2026-11-20-maximo-wo-sync-design.md` — read it first; section numbers below refer to it.

## Global Constraints

- Worktree: `/Users/eliyazar/Documents/MX Project/FleetOps/fleetops-maximo`, branch `feat/maximo-two-way`. Never `git checkout` in the main checkout. Never push. Commit per task with **explicit pathspecs**; never put `-n` anywhere in the same shell call as `git commit` (a repo hook reads it as `--no-verify`).
- **No database connection of any kind** from a worker: no migration, no "syntax check", no probe. Tests mock `@/lib/db`.
- `MAXIMO_SYNC_MODE=off` → no pool call, no write, no email, API 404; each scheduled job returns on its first line (spec §5.1). Tables missing → the same no-op (§5.2). A scheduled job never throws (§5.3).
- Do not edit `src/server/workflow/**`, any quotation approve / reject route, `src/proxy.ts`, `prisma/schema.prisma`, `fc_fleet_listing` / `vehicles` writers, or `fc_vendors` code (§5.4).
- Money is `DECIMAL(12,2)` SGD and crosses TypeScript as decimal text (`"1200.00"`), never a float (§5.5).
- Reads use `getReadPool()`, writes `getPool()`; every SQL value is a bound parameter; identifiers and fragments come from constants only (§5.6).
- DDL is create-only: every statement starts with `IF`, none contains `DROP`, `TRUNCATE`, `DELETE`, `UPDATE` or `ALTER` (§4.2).
- Timestamps are SGT wall time: `GETDATE()` in SQL, never `SYSUTCDATETIME()`.
- Errors are logged with a `[maximo]` prefix; nothing is swallowed silently.
- UI: tokens from `src/app/globals.css` (no hex), `StatusBadge`, `.card`, `.interactive`; follow `DESIGN_SYSTEM.md`. `npx -y react-doctor@latest . --verbose` must stay **100 / 100** — fix findings in code, no suppress comments.
- Before any Next.js API or component work, read the relevant guide under `node_modules/next/dist/docs/` (AGENTS.md).
- Gates per task: `npx tsc --noEmit -p .`, `npx eslint <touched paths>` (0 errors), the task's tests. Gates for the last task: `npm run lint`, `npx tsc --noEmit -p .`, `npx vitest run`, `env -u NODE_ENV NODE_OPTIONS=--max-old-space-size=6144 npm run build`, react-doctor.

## Review Focus

1. **Crash after Maximo created the work order, before FleetOps saved it** → the next attempt must adopt that work order, never create a second (Task 6, test `adopts instead of creating twice`).
2. **A new approval lands while a push is in flight** → the stored signature must be what was pushed, so the next sweep sees the difference and pushes again (Task 5 `markSynced writes desired_sig = pushed sig`; Task 6 `stores the signature it pushed`).
3. **A plate that matches no asset, or two** → held with a plain reason, never a guess; a plate typed with spaces or a hyphen still matches (Task 4).
4. **Switched off, or tables missing, in the middle of a run** → no write, no thrown error, no email (Task 7 and the contract test in Task 11).
5. **Mock numbers in a database later run live** → a `MOCK` link is held in `live` mode, never updated (Task 6, test `live mode holds a mock link`).

## File Structure

```
src/lib/maximo/                 client-safe, pure
  types.ts        statuses, hold codes + plain reasons, shared shapes
  errors.ts       HeldError, TransientError, RejectedError
  backoff.ts      retry schedule
  intent.ts       JobSnapshot + asset → WorkOrderIntent
  flag.ts         NEXT_PUBLIC twin for the Settings nav
src/server/maximo/
  config.ts       env switches (§4.1)
  schema.ts       DDL array, T-SQL printer, schema probe
  signature.ts    the one approved-quotations signature expression
  gateway.ts      ports + factory;  gateway.mock.ts;  gateway.live.ts;  fabric.ts
  store.ts        link-table reads/writes;  jobSnapshot.ts
  syncJob.ts      one job, all branches
  runSync.ts      sweep + drain (scheduled);  statusPoll.ts;  syncState.ts
  alerts.ts       email, never throws;  reconcile.ts
  summary.ts      Settings read model
src/app/api/settings/maximo-sync/route.ts, retry/route.ts
src/app/(dashboard)/settings/_components/maximo-sync/*
scripts/add-maximo-sync.ts, scripts/maximo-asset-probe.ts
docs/ops/maximo-sync-rollout.md
```

---

### Task 1: Switches, shared types, errors, retry schedule

**Files:**
- Create: `src/server/maximo/config.ts`, `src/lib/maximo/types.ts`, `src/lib/maximo/errors.ts`, `src/lib/maximo/backoff.ts`, `src/lib/maximo/flag.ts`
- Test: `src/server/maximo/config.test.ts`, `src/lib/maximo/backoff.test.ts`, `src/lib/maximo/types.test.ts`
- Modify: `.env.example` (append the six variables of spec §4.1 with one comment line each; `MAXIMO_SYNC_MODE=off`)

**Interfaces — Produces:**

```ts
// config.ts (server only; reads process.env on every call)
export type MaximoSyncMode = 'off' | 'mock' | 'live';
export function maximoSyncMode(): MaximoSyncMode;             // anything but mock|live → 'off'
export function maximoSyncStartAt(): string | null;           // /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/ else null
export function maximoSiteIds(): readonly string[];           // CSV, each /^[A-Z0-9_-]{1,12}$/ (upper-cased); none valid → [TENANT.code]
export function maximoPilotVendorIds(): readonly string[];    // CSV, trimmed, max 100 chars each; [] = all jobs
export function maximoAlertEmails(): readonly string[];       // CSV, each must contain one '@'
export const BACKFILL_QUOTATION_WO_NUM: boolean;              // true — owner approved the blank-only backfill 2026-11-20 (spec §8.1)

// types.ts
export const SYNC_STATUSES = ['PENDING', 'SYNCED', 'HELD', 'FAILED'] as const;
export const LINK_ORIGINS = ['CREATED', 'ADOPTED', 'MOCK'] as const;
export const HOLD_CODES = ['PLATE_MISSING', 'ASSET_NOT_FOUND', 'ASSET_AMBIGUOUS', 'EXISTING_WO_NUMBER',
  'NO_APPROVED_QUOTATION', 'JOB_MISSING', 'GATEWAY_NOT_CONFIGURED', 'MOCK_LINK'] as const;
export const LOG_ACTIONS = ['CREATE', 'ADOPT', 'UPDATE', 'HOLD', 'RETRY', 'FAIL', 'REQUEUE'] as const;
export const TERMINAL_WO_STATUSES = ['CLOSE', 'CAN'] as const;
export type SyncStatus / LinkOrigin / HoldCode / LogAction            // from the arrays above
export const HOLD_REASON: Record<HoldCode, string>;                   // one plain sentence each, no codes in the text
export interface WorkOrderRef { wonum: string; siteid: string }
export interface WorkOrderStatus extends WorkOrderRef { status: string; statusAt: Date | null }
export interface MaximoAsset { assetnum: string; siteid: string; agreement: string | null; customer: string | null }
export interface ApprovedQuotation { id: number; ref: string; kind: 'ORIGINAL' | 'SUPPLEMENTARY';
  subtotal: string; tax: string; total: string; approvedAt: Date | null }
export interface JobSnapshot { workshopJobId: string; plate: string | null; workshopName: string; vendorName: string | null;
  repairType: string; jobStatus: string; mileageIn: number | null; existingWoNumber: string | null;
  approved: ApprovedQuotation[]; sig: string | null; subtotal: string | null; total: string | null }
export interface WorkOrderIntent { externalRefId: string; siteid: string; assetnum: string; plate: string;
  description: string; longDescription: string; worktype: 'PM' | 'CM'; vendorCost: string; total: string;
  agreement: string | null; customer: string | null; mileageIn: number | null; vendorName: string }

// errors.ts
export class HeldError extends Error { readonly code: HoldCode; constructor(code: HoldCode, message?: string) } // message defaults to HOLD_REASON[code]
export class TransientError extends Error {}
export class RejectedError extends Error {}

// backoff.ts
export const RETRY_DELAYS_MIN = [1, 2, 5, 15, 30, 60] as const;
export const MAX_ATTEMPTS = 12;
export const HELD_RECHECK_MIN = 30;
export function retryDelayMinutes(attempts: number): number;  // attempts 1 → 1 … 6 and above → 60; below 1 → 1
export function isExhausted(attempts: number): boolean;       // attempts >= MAX_ATTEMPTS

// flag.ts
export function maximoSyncUiEnabledInBrowserBundle(): boolean; // NEXT_PUBLIC_MAXIMO_SYNC_ENABLED, same `truthy` rule as src/lib/preopen/flag.ts
```

- [ ] **Step 1: Write the failing tests** (`vi.stubEnv`, `afterEach(vi.unstubAllEnvs)`):
  - config: mode `''`, `'ON'`, `'Live '` → `'off'`, `'off'`, `'live'` (trimmed, case-insensitive); start `'2027-01-04'` and `'2027-01-04T08:30'` kept, `'04/01/2027'` and `'2027-1-4'` → null; sites `'gbe, GBCR'` → `['GBE','GBCR']`, `"GBE'; DROP"` → `[TENANT.code]`; pilot `' vnd_a ,, vnd_b '` → `['vnd_a','vnd_b']`; emails `'a@x.sg, nope'` → `['a@x.sg']`.
  - backoff: `[1,2,3,4,5,6,7,40].map(retryDelayMinutes)` → `[1,2,5,15,30,60,60,60]`; `isExhausted(11)` false, `isExhausted(12)` true.
  - types: every `HOLD_CODES` entry has a non-empty `HOLD_REASON` that contains none of the code strings; `new HeldError('ASSET_NOT_FOUND').message === HOLD_REASON.ASSET_NOT_FOUND`.
- [ ] **Step 2:** `npx vitest run src/server/maximo/config.test.ts src/lib/maximo` → FAIL (modules missing).
- [ ] **Step 3:** Implement the five modules to the signatures above.
- [ ] **Step 4:** Re-run → PASS. `npx tsc --noEmit -p .` clean.
- [ ] **Step 5: Commit** `feat(maximo): switches, shared types and retry schedule` (the eight files + `.env.example`).

---

### Task 2: Work-order description (intent)

**Files:** Create `src/lib/maximo/intent.ts`; Test `src/lib/maximo/intent.test.ts`.

**Interfaces — Consumes:** Task 1 types. **Produces:**

```ts
export const DESCRIPTION_MAX = 100;
export function buildIntent(job: JobSnapshot, asset: MaximoAsset): WorkOrderIntent;
```

Rules the tests pin: `description` = `FleetOps <repairType with _ → space> · <plate> · <vendorName ?? workshopName>`, cut to 100 characters with a trailing `…` when longer; `worktype` = `'PM'` only for `repairType === 'SERVICING'`; `vendorCost` / `total` = `job.subtotal` / `job.total` unchanged (text); `vendorName` = `job.vendorName ?? job.workshopName`; `longDescription` =

```
FleetOps workshop job <workshopJobId>
<ref> · Original · vendor cost $1,200.00 + GST $108.00 = $1,308.00 · approved 20 Nov 2026
<ref> · Supplementary · vendor cost $300.00 + GST $27.00 = $327.00 · approved 24 Nov 2026
Approved total: vendor cost $1,500.00 · with GST $1,635.00
```

(one line per `job.approved` in order; `approved —` when `approvedAt` is null). Money is formatted from the decimal text without going through a float (split on `.`, group the integer part by thousands).

- [ ] **Step 1: Failing tests:** the four-line example above from a two-quotation snapshot, compared with `toBe`; a 140-character vendor name → `description.length === 100` and ends `…`; `SERVICING` → `PM`, `BODY_WORK` → `CM`; `"1234567.5"` formats as `$1,234,567.50`; `buildIntent` throws `HeldError('PLATE_MISSING')` when `job.plate` is null or blank and `HeldError('NO_APPROVED_QUOTATION')` when `job.approved` is empty or `job.subtotal` / `job.total` is null.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat(maximo): build the work-order description from approved quotations`.

---

### Task 3: Tables, probe, migration script

**Files:** Create `src/server/maximo/schema.ts`, `src/server/maximo/schema.test.ts`, `scripts/add-maximo-sync.ts`. Pattern to copy exactly: `src/server/preopen/schema.ts`, `src/server/preopen/schema.test.ts`, `scripts/add-preopen-qc.ts`.

**Interfaces — Produces:**

```ts
export const MAXIMO_SYNC_DDL: readonly string[];
export function maximoSyncTsql(): string;                                   // ':on error exit' + one GO per statement
export function hasMaximoSyncSchema(executor: { request: () => sql.Request }): Promise<boolean>; // cached once true, logs once when missing
export function resetMaximoSyncSchemaCache(): void;
```

DDL, in order (all guarded):

1. `IF COL_LENGTH('quotations', 'revision') IS NULL OR COL_LENGTH('workshop_jobs', 'vendor_id') IS NULL THROW 50000, 'vendor portal schema missing - run scripts/add-vendor-portal.ts first', 1;`
2. `fc_maximo_work_orders`: `workshop_job_id NVARCHAR(100) NOT NULL` primary key; `sync_status VARCHAR(12) NOT NULL DEFAULT 'PENDING'` with CHECK over `SYNC_STATUSES`; `hold_code VARCHAR(40) NULL`; `last_error NVARCHAR(1000) NULL`; `attempts INT NOT NULL DEFAULT 0`; `next_attempt_at DATETIME2 NOT NULL DEFAULT GETDATE()`; `locked_until DATETIME2 NULL`; `desired_sig VARCHAR(120) NULL`; `pushed_sig VARCHAR(120) NULL`; `pushed_subtotal DECIMAL(12,2) NULL`; `pushed_total DECIMAL(12,2) NULL`; `pushed_at DATETIME2 NULL`; `wonum NVARCHAR(30) NULL`; `siteid NVARCHAR(20) NULL`; `assetnum NVARCHAR(50) NULL`; `origin VARCHAR(10) NULL` with CHECK (`NULL` or `LINK_ORIGINS`); `mx_status NVARCHAR(20) NULL`; `mx_status_at DATETIME2 NULL`; `mx_seen_at DATETIME2 NULL`; `alerted_at DATETIME2 NULL`; `created_at`, `updated_at DATETIME2 NOT NULL DEFAULT GETDATE()`. Named constraints (`PK_`, `DF_`, `CK_fc_maximo_work_orders_*`). No foreign key (the job table is Prisma-owned and wiped by test tooling).
3. `IX_fc_maximo_work_orders_due (sync_status, next_attempt_at)`.
4. `UX_fc_maximo_work_orders_wo` unique on `(siteid, wonum) WHERE wonum IS NOT NULL`.
5. `fc_maximo_sync_log`: `id BIGINT IDENTITY` primary key; `workshop_job_id NVARCHAR(100) NOT NULL`; `action VARCHAR(12) NOT NULL` with CHECK over `LOG_ACTIONS`; `detail NVARCHAR(1000) NULL`; `wonum NVARCHAR(30) NULL`; `sig VARCHAR(120) NULL`; `actor_user_id INT NULL`; `at DATETIME2 NOT NULL DEFAULT GETDATE()`.
6. `IX_fc_maximo_sync_log_job (workshop_job_id, at DESC)`; 7. `IX_fc_maximo_sync_log_at (at DESC)`.

Probe: both tables and `UX_fc_maximo_work_orders_wo` exist **and** `COL_LENGTH('quotations','revision') IS NOT NULL`.

- [ ] **Step 1: Failing tests** (mirror `preopen/schema.test.ts`): every statement matches `/^\s*IF /`; none matches `/\bDROP\b|\bTRUNCATE\b|\bDELETE\b|\bUPDATE\b|\bALTER\b/i`; the status CHECK lists exactly `SYNC_STATUSES`, the action CHECK exactly `LOG_ACTIONS`; no statement contains `SYSUTCDATETIME`; T-SQL starts with `:on error exit` and has `MAXIMO_SYNC_DDL.length` `GO` lines; probe true is cached (second call makes no query), probe false is not cached and logs once.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement module + script (dry run default using the read pool and the probe; `--apply`; `--print-tsql` with no connection; header comment "Needs explicit sign-off per environment"). **Do not run the script.**
- [ ] **Step 4:** `npx vitest run src/server/maximo/schema.test.ts` → PASS; `npx tsx scripts/add-maximo-sync.ts --print-tsql` prints T-SQL and opens no connection.
- [ ] **Step 5: Commit** `feat(maximo): link and log tables, schema probe and migration script`.

---

### Task 4: Gateway ports, mock, Fabric readers

**Files:** Create `src/server/maximo/gateway.ts`, `gateway.mock.ts`, `gateway.live.ts`, `fabric.ts`, `scripts/maximo-asset-probe.ts`; Tests `gateway.mock.test.ts`, `gateway.live.test.ts`, `fabric.test.ts`.

**Interfaces — Consumes:** Task 1. **Produces:**

```ts
// gateway.ts
export interface MaximoGateway {
  readonly mode: 'mock' | 'live';
  findWorkOrder(externalRefId: string, siteIds: readonly string[]): Promise<WorkOrderRef | null>;
  createWorkOrder(intent: WorkOrderIntent): Promise<WorkOrderRef>;
  updateWorkOrder(ref: WorkOrderRef, intent: WorkOrderIntent): Promise<void>;
  readStatuses(refs: readonly WorkOrderRef[]): Promise<WorkOrderStatus[]>;
}
export type AssetResolver = (plate: string) => Promise<MaximoAsset>;
export interface MaximoPorts { gateway: MaximoGateway; resolveAsset: AssetResolver }
export function maximoPorts(mode: 'mock' | 'live'): MaximoPorts;   // mock → process-wide mock + mock resolver; live → liveGateway + resolveFabricAsset

// gateway.mock.ts
export interface MockGateway extends MaximoGateway {
  failNext(op: 'find' | 'create' | 'update' | 'read', error: Error): void;  // test hook: the next call of that op rejects once
  workOrders(): ReadonlyMap<string, { ref: WorkOrderRef; intent: WorkOrderIntent; status: string }>; // keyed by externalRefId
}
export function createMockGateway(): MockGateway;
export function mockResolveAsset(siteIds: readonly string[]): AssetResolver; // { assetnum: `MOCK-ASSET-${plate}`, siteid: siteIds[0], agreement: null, customer: null }

// gateway.live.ts
export function liveGateway(): MaximoGateway;   // find / create / update throw HeldError('GATEWAY_NOT_CONFIGURED'); readStatuses → readFabricStatuses

// fabric.ts
export function resolveFabricAsset(plate: string, siteIds?: readonly string[]): Promise<MaximoAsset>;
export function readFabricStatuses(refs: readonly WorkOrderRef[]): Promise<WorkOrderStatus[]>;
```

Mock behaviour: `createWorkOrder` returns `wonum = 'MOCK-' + 8 upper-case hex` (random), status `WAPPR`; `findWorkOrder` returns the stored ref for that `externalRefId` or null; `updateWorkOrder` on an unknown ref stores it (the process may have restarted); `readStatuses` returns the stored status, or `WAPPR` for an unknown ref, `statusAt = null`.

Fabric SQL (pool from `getMaxPool()` in `src/lib/maxdb.ts`; sites and work-order numbers bound as `@s0…`, `@w0…`, never interpolated):

```sql
SELECT TOP (3) a.assetnum, a.siteid, a.gb_customeragreement AS agreement, a.pluspcustomer AS customer
FROM asset a
WHERE a.siteid IN (@s0 /* … */)
  AND UPPER(REPLACE(REPLACE(a.gb_assetregistrationno, ' ', ''), '-', '')) = @plate
  AND UPPER(a.status) NOT IN ('SOLD', 'DECOMMISSIONED')
```

`@plate` = `normalizeVehiclePlate(plate)` (`src/lib/vehiclePlate.ts`). Zero rows → `HeldError('ASSET_NOT_FOUND')`; two or more → `HeldError('ASSET_AMBIGUOUS', …)` naming the asset numbers; blank plate → `HeldError('PLATE_MISSING')` before any pool call; any thrown pool / query error → `TransientError` (original logged with `[maximo]`).

```sql
SELECT w.wonum, w.siteid, w.status, w.statusdate FROM workorder w WHERE w.siteid = @site AND w.wonum IN (@w0 /* … */)
```

one query per site, at most 200 numbers per query.

`scripts/maximo-asset-probe.ts` (read-only): `--plate SXX1234A` prints the resolution or the hold reason; `--summary` reads distinct `vehicle_no` from `fc_fleet_listing` (read pool) and prints counts of one / none / several matches plus the first 20 plates of the last two groups. No writes; header says so.

- [ ] **Step 1: Failing tests:**
  - mock: create then find returns the same ref and `wonum` matches `/^MOCK-[0-9A-F]{8}$/`; two creates give different numbers; `failNext('create', e)` rejects once then works; update of an unknown ref then `readStatuses` returns `WAPPR`.
  - live: find / create / update each reject with `HeldError` code `GATEWAY_NOT_CONFIGURED`; `readStatuses` delegates to `readFabricStatuses` (mock `./fabric`).
  - fabric (mock `@/lib/maxdb` with a recording pool): plate `'sba 1234-a'` binds `@plate = 'SBA1234A'` and one `@s…` per site, SQL contains no site literal; 0 rows → `ASSET_NOT_FOUND`; 2 rows → `ASSET_AMBIGUOUS` whose message contains both asset numbers; pool rejects → `TransientError`; blank plate → `PLATE_MISSING` with zero pool calls; 450 refs over two sites (250 + 200) → three queries, none with more than 200 `@w` parameters.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS; `npx tsc --noEmit -p .`.
- [ ] **Step 5: Commit** `feat(maximo): gateway port with mock, Fabric asset and status readers`.

---

### Task 5: Link-table store, signature, job snapshot

**Files:** Create `src/server/maximo/signature.ts`, `store.ts`, `jobSnapshot.ts`; Tests `signature.test.ts`, `store.test.ts`, `jobSnapshot.test.ts`. Transaction helper to reuse: `inWriteTransaction` in `src/server/vendorPortal/txn.ts`.

**Interfaces — Produces:**

```ts
// signature.ts — the ONLY place the signature is formatted; TypeScript never builds it
export function approvedSignatureSql(form: 'group' | 'window'): string;  // alias q = quotations

// store.ts
export interface LinkRow { workshopJobId: string; syncStatus: SyncStatus; holdCode: HoldCode | null; lastError: string | null;
  attempts: number; desiredSig: string | null; pushedSig: string | null; wonum: string | null; siteid: string | null;
  assetnum: string | null; origin: LinkOrigin | null; mxStatus: string | null; alertedAt: Date | null }
export function findStaleJobs(opts: { startAt: string | null; pilotVendorIds: readonly string[]; limit: number }): Promise<{ workshopJobId: string; sig: string | null }[]>;
export function markDesired(workshopJobId: string, sig: string | null): Promise<void>;
export function claimNext(leaseSeconds: number): Promise<LinkRow | null>;
export function saveLink(workshopJobId: string, link: { wonum: string; siteid: string; assetnum: string; origin: LinkOrigin; backfillQuotations: boolean }): Promise<void>;
export function markSynced(workshopJobId: string, pushed: { sig: string; subtotal: string; total: string; action: 'CREATE' | 'ADOPT' | 'UPDATE'; wonum: string }): Promise<void>;
export function markHeld(workshopJobId: string, code: HoldCode, message: string): Promise<{ firstAlert: boolean }>;
export function markRetry(workshopJobId: string, attempts: number, message: string): Promise<void>;
export function markFailed(workshopJobId: string, message: string): Promise<{ firstAlert: boolean }>;
export function requestRetry(workshopJobId: string, actorUserId: number): Promise<boolean>;   // false when no such row
export function listOpenWorkOrders(limit: number): Promise<WorkOrderRef[]>;                    // wonum set and mx_status NULL or not in TERMINAL_WO_STATUSES
export function saveStatuses(statuses: readonly WorkOrderStatus[]): Promise<number>;           // sets mx_status, mx_status_at, mx_seen_at = GETDATE() by (siteid, wonum); returns rows whose status changed

// jobSnapshot.ts
export function loadJobSnapshot(workshopJobId: string): Promise<JobSnapshot | null>;
```

Signature expression (`group` form; the `window` form puts `OVER ()` after each aggregate — build both from one template):

```sql
CONCAT(COUNT(*), '|', CONVERT(VARCHAR(24), CAST(SUM(q.subtotal) AS DECIMAL(14,2))), '|',
       CONVERT(VARCHAR(24), CAST(SUM(q.total_amount) AS DECIMAL(14,2))), '|', MAX(q.id), '|', SUM(q.revision))
```

`findStaleJobs` (read pool):

```sql
SELECT TOP (@limit) j.workshop_job_id, j.sig
FROM (
  SELECT COALESCE(a.workshop_job_id, mw.workshop_job_id) AS workshop_job_id, a.sig, a.last_approved, mw.desired_sig,
         CASE WHEN mw.workshop_job_id IS NULL THEN 0 ELSE 1 END AS tracked
  FROM (SELECT q.workshop_job_id, <signature:group> AS sig, MAX(q.approved_at) AS last_approved
        FROM quotations q WHERE q.status = 'APPROVED' AND q.workshop_job_id IS NOT NULL GROUP BY q.workshop_job_id) a
  FULL OUTER JOIN fc_maximo_work_orders mw ON mw.workshop_job_id = a.workshop_job_id
) j
LEFT JOIN workshop_jobs wj ON wj.id = j.workshop_job_id
WHERE ISNULL(j.desired_sig, '') <> ISNULL(j.sig, '')
  AND (j.tracked = 1
       OR (@startAt IS NOT NULL AND j.last_approved >= CAST(@startAt AS DATETIME2)
           AND (@pilotAll = 1 OR wj.vendor_id IN (SELECT value FROM OPENJSON(@pilotIds)))))
ORDER BY j.workshop_job_id
```

Other rules:
- Every comparison between `fc_maximo_work_orders.workshop_job_id` and `quotations.workshop_job_id` / `workshop_jobs.id` carries `COLLATE DATABASE_DEFAULT` on the new table's side (older tables in this database do not all share one collation). The `findStaleJobs` sample above leaves it out for readability — add it on `mw.workshop_job_id` in the join and inside the `COALESCE`.
- `markDesired`: insert `PENDING` with `desired_sig`; when the row exists and `ISNULL(desired_sig,'') <> ISNULL(@sig,'')` set `desired_sig`, `sync_status='PENDING'`, `attempts=0`, `next_attempt_at=GETDATE()`, `hold_code=NULL`, `last_error=NULL`, `alerted_at=NULL`. One statement (`MERGE … WITH (HOLDLOCK)`), write pool.
- `claimNext`: one statement — CTE `SELECT TOP (1) … WITH (UPDLOCK, READPAST, ROWLOCK) WHERE sync_status IN ('PENDING','HELD') AND next_attempt_at <= GETDATE() AND (locked_until IS NULL OR locked_until < GETDATE()) ORDER BY next_attempt_at, workshop_job_id`, then `UPDATE … SET locked_until = DATEADD(SECOND, @lease, GETDATE()), attempts = attempts + 1 OUTPUT INSERTED.*`.
- `saveLink`: one transaction — link row (`wonum`, `siteid`, `assetnum`, `origin`); `UPDATE workshop_jobs SET work_order_number = @wonum WHERE id = @id AND (work_order_number IS NULL OR LTRIM(RTRIM(work_order_number)) = '')`; only when `backfillQuotations` **and** `wonum.length <= 30`: `UPDATE quotations SET wo_num = @wonum WHERE workshop_job_id = @id AND (wo_num IS NULL OR LTRIM(RTRIM(wo_num)) = '')`.
- `markSynced`: `sync_status='SYNCED'`, **`desired_sig = pushed_sig = @sig`**, `pushed_subtotal`, `pushed_total` (bound as text, `CAST(@x AS DECIMAL(12,2))`), `pushed_at=GETDATE()`, `attempts=0`, hold / error / lock / `alerted_at` cleared; plus a log row with the action. Same transaction.
- `markHeld`: `HELD`, code, message (cut to 1000), `attempts=0`, `next_attempt_at = DATEADD(MINUTE, 30, GETDATE())`, lock cleared, `alerted_at = COALESCE(alerted_at, GETDATE())`; `firstAlert` = the row's previous `alerted_at` was null (`OUTPUT DELETED.alerted_at`); log `HOLD` only when the code or message changed.
- `markRetry`: `sync_status = 'PENDING'` (a held row that hits a temporary failure goes back to pending; `alerted_at` is kept), `next_attempt_at = DATEADD(MINUTE, @delay, GETDATE())` with `@delay = retryDelayMinutes(attempts)`, lock cleared, log `RETRY`.
- `markFailed`: `FAILED`, lock cleared, `alerted_at` / `firstAlert` as in `markHeld`, log `FAIL`.
- `requestRetry`: `PENDING`, `attempts=0`, `next_attempt_at=GETDATE()`, hold / error / lock / `alerted_at` cleared, log `REQUEUE` with `actor_user_id`.
- Stored names (verified in the codebase): approved quotations are `quotations.status = 'APPROVED'` (upper case — what the workflow projector and the approve route write; the same literal every other module compares against); the quotation reference is `quotations.quotation_ref`, GST is `quotations.tax_amount`, kind is `quotations.kind` (`ORIGINAL` / `SUPPLEMENTARY`); the plate is `vehicles.vehicle_number`; the vendor name is `fc_vendors.name`; job columns are `workshop_name`, `repair_type`, `status`, `mileage_in`, `work_order_number`, `vendor_id`, `vehicle_id`.
- `loadJobSnapshot`: one statement for the job (`workshop_jobs` ⟕ `vehicles` on `vehicle_id` ⟕ `fc_vendors` on `vendor_id`) and **one** statement for the approved quotations that returns each row plus `<signature:window> AS sig`, `CONVERT(VARCHAR(24), CAST(SUM(q.subtotal) OVER () AS DECIMAL(14,2))) AS sum_subtotal`, likewise `sum_total`; money columns of each row read as `CONVERT(VARCHAR(24), …)`. `kind` other than `SUPPLEMENTARY` maps to `ORIGINAL`. No rows → `approved: []`, `sig: null`.

- [ ] **Step 1: Failing tests** (recording fake pool / transaction, as in `src/server/preopen/baseline.test.ts`):
  - signature: the `window` form equals the `group` form with ` OVER ()` inserted after each of the five aggregates (assert by stripping ` OVER ()`), and both contain `DECIMAL(14,2)` twice.
  - `findStaleJobs`: binds `@startAt` null when given null, `@pilotAll = 1` and `@pilotIds = '[]'` for an empty list, `@pilotAll = 0` and a JSON array otherwise; SQL contains the `group` signature text verbatim and `ISNULL(j.desired_sig, '') <> ISNULL(j.sig, '')`; runs on the read pool only.
  - `markSynced writes desired_sig = pushed sig`: the UPDATE text sets both from the same parameter, and the log insert is on the same transaction.
  - `markHeld`: `attempts = 0` and `DATEADD(MINUTE, 30` in the SQL; `firstAlert` true when the fake returns `alerted_at: null`, false otherwise.
  - `markRetry(…, 4, …)` binds delay `15`.
  - `saveLink`: with `backfillQuotations: false` no statement mentions `quotations`; with `true` and a 31-character number none does either; with `true` and `'12345'` exactly one does and it contains `wo_num IS NULL OR`; the `workshop_jobs` update contains `work_order_number IS NULL OR`; a rejected statement rolls the transaction back.
  - `claimNext`: SQL contains `READPAST`, `UPDLOCK`, `ORDER BY next_attempt_at`, and `attempts = attempts + 1`; empty recordset → null.
  - `loadJobSnapshot`: unknown job → null; rows map `kind: 'supplementary'` → `'SUPPLEMENTARY'`, anything else → `'ORIGINAL'`; `sig`, `subtotal`, `total` come from the first row's aggregate columns unchanged.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS; `npx tsc --noEmit -p .`.
- [ ] **Step 5: Commit** `feat(maximo): link-table store, approved-quotation signature and job snapshot`.

---

### Task 6: Sync one job

**Files:** Create `src/server/maximo/syncJob.ts`; Test `src/server/maximo/syncJob.test.ts`.

**Interfaces — Consumes:** Tasks 1, 2, 4, 5. **Produces:**

```ts
export type SyncOutcome =
  | { kind: 'SYNCED'; action: 'CREATE' | 'ADOPT' | 'UPDATE'; wonum: string }
  | { kind: 'HELD'; code: HoldCode; message: string; firstAlert: boolean }
  | { kind: 'RETRY'; message: string }
  | { kind: 'FAILED'; message: string; firstAlert: boolean };
export interface SyncStore { saveLink: typeof saveLink; markSynced: typeof markSynced; markHeld: typeof markHeld;
  markRetry: typeof markRetry; markFailed: typeof markFailed }
export interface SyncDeps { ports: MaximoPorts; siteIds: readonly string[]; backfillQuotations: boolean;
  loadJob: (workshopJobId: string) => Promise<JobSnapshot | null>; store: SyncStore }
export function syncJob(row: LinkRow, deps: SyncDeps): Promise<SyncOutcome>;   // never throws
```

Order of decisions (spec §4.3):

1. `loadJob` null → held `JOB_MISSING`. `job.approved` empty → held `NO_APPROVED_QUOTATION`.
2. (`row.origin === 'MOCK'` or `row.wonum` starts with `MOCK-`) and `ports.gateway.mode === 'live'` → held `MOCK_LINK`.
3. `row.wonum` null:
   - `job.existingWoNumber` not blank → held `EXISTING_WO_NUMBER`;
   - `asset = await ports.resolveAsset(job.plate)` (null plate → held `PLATE_MISSING`);
   - `intent = buildIntent(job, asset)`;
   - `found = await gateway.findWorkOrder(job.workshopJobId, siteIds)`; found → `saveLink(origin: mode === 'mock' ? 'MOCK' : 'ADOPTED')` then `updateWorkOrder(found, intent)` → action `ADOPT` (a link made in mock mode is always marked `MOCK`, spec §5.7); not found → `createWorkOrder(intent)` then `saveLink(origin: mode === 'mock' ? 'MOCK' : 'CREATED')` → action `CREATE`.
4. `row.wonum` set: `intent = buildIntent(job, { assetnum: row.assetnum, siteid: row.siteid, agreement: null, customer: null })`, `updateWorkOrder` → action `UPDATE`. A row with `wonum` but no `assetnum` or `siteid` (cannot happen through `saveLink`) → `markFailed('Link is incomplete: work order number without site or asset')`, no gateway call.
5. `markSynced({ sig: job.sig, subtotal: job.subtotal, total: job.total, action, wonum })`. `job.sig` null while `job.approved` has rows cannot happen; treat it as held `NO_APPROVED_QUOTATION`.

Error mapping, around the whole body: `HeldError` → `markHeld(code, message)`; `RejectedError` → `markFailed`; anything else (including `TransientError`) → `isExhausted(row.attempts)` ? `markFailed('Gave up after 12 tries: ' + message)` : `markRetry(row.attempts, message)`. A failure inside a `mark*` call is logged with `[maximo]` and returned as `{ kind: 'RETRY', … }` — the lease expires and the job is claimed again.

- [ ] **Step 1: Failing tests** (real `createMockGateway()`, `vi.fn()` store, a `job()` fixture):
  - `creates the work order, saves the link, stores the signature it pushed`: outcome `SYNCED / CREATE`; `saveLink` called with `origin: 'MOCK'`; `markSynced` called with the fixture's `sig`, `subtotal`, `total`; call order `createWorkOrder` → `saveLink` → `markSynced`.
  - `adopts instead of creating twice`: first run with `saveLink` rejecting once (crash after create) → outcome `RETRY`; second run with the same row (`wonum` still null) → `SYNCED / ADOPT`, the mock holds **one** work order, and the second `saveLink` call has `origin: 'MOCK'`.
  - `updates the same work order when the signature changed`: row with `wonum`, `assetnum`, `siteid` → `updateWorkOrder` called with that ref, `resolveAsset` and `findWorkOrder` not called.
  - holds: missing job; no approved quotation; `existingWoNumber: 'WO-123'` (no gateway call at all); resolver throwing `ASSET_AMBIGUOUS`; null plate.
  - `live mode holds a mock link`: gateway `{ mode: 'live', … }`, row `origin: 'MOCK'` → held `MOCK_LINK`, no gateway method called; the same for a row with `origin: 'ADOPTED'` and `wonum: 'MOCK-1A2B3C4D'`.
  - `a temporary failure retries with the attempt count`: `failNext('create', new TransientError('timeout'))`, `row.attempts = 4` → `markRetry` called with `4`.
  - `gives up after 12 tries`: `row.attempts = 12` + transient → `markFailed`, message starts `Gave up after 12 tries`.
  - `a rejection fails at once`: `RejectedError` with `row.attempts = 1` → `markFailed`.
  - `never throws`: `markRetry` itself rejecting → resolves to `{ kind: 'RETRY' }` and `console.error` was called with a `[maximo]` message.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement (keep the function under 50 lines by splitting `createOrAdopt` and `mapError`). **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat(maximo): sync one workshop job — create, adopt, update, hold, retry`.

---

### Task 7: Scheduled jobs — sync and status reader

**Files:** Create `src/server/maximo/runSync.ts`, `statusPoll.ts`, `syncState.ts`; Tests `runSync.test.ts`, `statusPoll.test.ts`. Modify `src/server/cron/registry.ts`, `server.ts`, `src/app/(dashboard)/settings/_lib/syncFreshness.ts`.

**Interfaces — Produces:**

```ts
// syncState.ts
export const SYNC_SOURCE = { sync: 'maximo-wo-sync', status: 'maximo-wo-status', reconcile: 'maximo-reconcile' } as const;
export function writeMaximoSyncState(source: string, state: { status: 'OK' | 'ERROR'; count: number; marker?: string | null; message?: string | null }): Promise<void>; // MERGE into fc_sync_state as fleetListingImport.writeState does; never throws
export function readMaximoSyncState(source: string): Promise<{ lastStatus: string | null; lastSyncedAt: Date | null; lastMarker: string | null } | null>;

// runSync.ts
export const SWEEP_LIMIT = 200; export const MAX_JOBS_PER_TICK = 20; export const TICK_BUDGET_MS = 45_000; export const LEASE_SECONDS = 120;
export interface SyncRunResult { skipped: 'off' | 'no-schema' | null; marked: number; synced: number; held: number; retried: number; failed: number }
export type AlertFn = (row: LinkRow, outcome: SyncOutcome) => Promise<void>;
export function runMaximoSync(deps?: { alert?: AlertFn }): Promise<SyncRunResult>;   // never throws; alert defaults to a no-op until Task 8

// statusPoll.ts
export interface StatusPollResult { skipped: 'off' | 'no-schema' | null; read: number; changed: number }
export function runMaximoStatusPoll(): Promise<StatusPollResult>; // never throws
```

`runMaximoSync`: `maximoSyncMode() === 'off'` → return before any import-time or pool work; probe false → `no-schema`; `findStaleJobs` → `markDesired` each; then `claimNext` / `syncJob` until null, 20 jobs, or 45 s — `syncJob` gets `{ ports: maximoPorts(mode), siteIds: maximoSiteIds(), backfillQuotations: BACKFILL_QUOTATION_WO_NUM, loadJob: loadJobSnapshot, store }`; for a `HELD` or `FAILED` outcome with `firstAlert` call `deps.alert(row, outcome)` (a rejecting alert is logged, never rethrown); finish with `writeMaximoSyncState(SYNC_SOURCE.sync, …)`. Any thrown error → logged, `ERROR` state written, zeros returned.

`runMaximoStatusPoll`: same two gates; `listOpenWorkOrders(1000)` → `ports.gateway.readStatuses` → `saveStatuses`; state row `maximo-wo-status`.

Registry entries (append to `CRON_JOBS`): `maximo_wo_sync` / `MAXIMO_WO_SYNC_CRON` / `* * * * *`; `maximo_wo_status` / `MAXIMO_WO_STATUS_CRON` / `*/5 * * * *`; `maximo_reconcile` / `MAXIMO_RECONCILE_CRON` / `0 8-18 * * 1-6` (runner bound in Task 8). Each `tzEnvVar` = envVar + `_TZ`; each description ends "Runs only while Maximo sync is switched on." `server.ts`: bind the two runners, logging one line only when something happened (pattern: `vendor_approval_reconcile`). `syncFreshness.ts`: add `'maximo-wo-sync': 'maximo_wo_sync'` and `'maximo-wo-status': 'maximo_wo_status'`.

- [ ] **Step 1: Failing tests** (mock `./store`, `./syncJob`, `./schema`, `./config`, `@/lib/db`):
  - `off: returns before any pool or store call` — `getPool` / `getReadPool` / every store mock not called, result `skipped: 'off'`.
  - `tables missing: no sweep, no claim` — `skipped: 'no-schema'`.
  - `marks stale jobs then drains` — two stale jobs → `markDesired` twice; `claimNext` returning three rows then null → `syncJob` three times; counts by outcome kind.
  - `stops at 20 jobs` — `claimNext` always returning a row → `syncJob` called exactly 20 times.
  - `never throws` — `findStaleJobs` rejecting → resolves, `console.error` with `[maximo]`, state written with `ERROR`.
  - `alerts only on a first alert` — outcomes `HELD firstAlert:true`, `HELD firstAlert:false` → alert called once.
  - status poll: off / no-schema gates as above; refs → `readStatuses` → `saveStatuses` with the returned list; reader rejecting → resolves, `ERROR` state.
  - registry: `CRON_JOBS` contains the three keys with the schedules above (add to or create `src/server/cron/registry.test.ts`).
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS; `npx tsc --noEmit -p .` (covers `server.ts`).
- [ ] **Step 5: Commit** `feat(maximo): scheduled sync and status reader`.

---

### Task 8: Alerts and the hourly check

**Files:** Create `src/server/maximo/alerts.ts`, `reconcile.ts`; Tests `alerts.test.ts`, `reconcile.test.ts`. Modify `src/server/maximo/runSync.ts` (default `alert`), `server.ts` (bind `maximo_reconcile`).

**Interfaces — Produces:**

```ts
// alerts.ts
export function sendMaximoAlert(subject: string, lines: readonly string[]): Promise<boolean>;  // false when no recipients or the mailer is not ready; never throws
export function alertForOutcome(row: LinkRow, outcome: SyncOutcome): { subject: string; lines: string[] } | null;

// reconcile.ts
export const PENDING_TRIES = 5; export const SYNC_STALE_MIN = 15; export const NOT_IN_MAXIMO_HOURS = 24; export const READER_STALE_HOURS = 2; export const THRASH_PER_DAY = 5;
export type FindingCode = 'HELD' | 'FAILED' | 'PENDING_TOO_LONG' | 'NOT_IN_MAXIMO' | 'CANCELLED_IN_MAXIMO' | 'SYNC_STALE' | 'READER_STALE' | 'THRASHING';
export interface Finding { code: FindingCode; workshopJobId: string | null; plate: string | null; detail: string }
export function collectFindings(): Promise<Finding[]>;          // read pool only
export function findingsDigest(findings: readonly Finding[]): string;  // sha256 hex, first 32 chars, of code|job sorted; '' for none
export function runMaximoReconcile(): Promise<{ skipped: 'off' | 'no-schema' | null; findings: number; emailed: boolean }>; // never throws
```

Findings: `HELD` / `FAILED` = rows in that state; `PENDING_TOO_LONG` = `PENDING` with `attempts >= 5`; `NOT_IN_MAXIMO` = `wonum` set, `origin <> 'MOCK'`, `mx_seen_at IS NULL`, `pushed_at` older than 24 hours; `CANCELLED_IN_MAXIMO` = `mx_status = 'CAN'` while `workshop_jobs.status NOT IN ('COMPLETED','CANCELLED')`; `SYNC_STALE` = the `maximo-wo-sync` state row is missing, not `OK`, or older than 15 minutes; `READER_STALE` = the same for `maximo-wo-status` at 2 hours; `THRASHING` = more than 5 `UPDATE` log rows for one job in the last 24 hours. Each job finding carries the plate (`vehicles.vehicle_number` through the job).

Rules: `runMaximoSync`'s default `alert` becomes `(row, outcome) => { const a = alertForOutcome(row, outcome); return a ? sendMaximoAlert(a.subject, a.lines).then(() => undefined) : Promise.resolve(); }`. Mailer readiness via `getMailerStatus().enabled` (`src/lib/mailer.ts`), pattern `mailerReady()` in `src/server/vendorPortal/notify.ts`. Subjects start `[FleetOps] Maximo sync:`. Email text is plain sentences — plate, workshop, the `HOLD_REASON` sentence or the error, and "Settings → Maximo Sync → Retry". No vendor cost or customer names in alert emails. `runMaximoReconcile` emails when the digest differs from `fc_sync_state.last_marker` of `maximo-reconcile`: a list when there are findings, a one-line "all clear" when the list became empty; then stores the new digest. `READER_STALE` is skipped in `mock` mode.

- [ ] **Step 1: Failing tests:** no recipients → false and `sendMail` not called; mailer not ready → false, one `console.error`; `sendMail` rejecting → false, logged, no throw; digest is order-independent and `''` for none; same digest as stored → `emailed: false`, `sendMail` not called; changed digest → one email whose body lists each finding once; findings → none sends "all clear" once; off / no-schema gates make no pool call; `collectFindings` SQL for `NOT_IN_MAXIMO` contains `origin <> 'MOCK'` and binds `24`.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement; wire `sendMaximoAlert` as `runMaximoSync`'s default. **Step 4:** run Task 7 + 8 tests → PASS.
- [ ] **Step 5: Commit** `feat(maximo): alerts and the hourly check`.

---

### Task 9: Settings API

**Files:** Create `src/server/maximo/summary.ts`, `src/app/api/settings/maximo-sync/route.ts`, `src/app/api/settings/maximo-sync/retry/route.ts`; Tests beside each. Pattern: `src/app/api/settings/preopen-qc/route.ts` (auth, `vendorJson`, `assertSameOrigin`, `logActionAudit`, error mapping).

**Interfaces — Produces:**

```ts
// summary.ts
export interface MaximoSyncSummary {
  mode: 'mock' | 'live'; startAt: string | null; siteIds: string[]; pilotVendorCount: number;
  counts: Record<SyncStatus, number>;
  lastStatusRead: { at: string | null; status: string | null };
  problems: { workshopJobId: string; plate: string | null; workshopName: string | null; syncStatus: SyncStatus;
    reason: string; attempts: number; since: string; wonum: string | null }[];   // HELD, FAILED, and PENDING with attempts >= 1; newest first; max 100
  recent: { at: string; workshopJobId: string; action: LogAction; detail: string | null; wonum: string | null }[]; // max 50
}
export function loadMaximoSyncSummary(): Promise<MaximoSyncSummary>;   // read pool only
```

`reason` = `HOLD_REASON[holdCode]` when held, else `lastError`, else `'Waiting to be sent'`. `since` = the row's `updated_at`. `lastStatusRead` = `readMaximoSyncState(SYNC_SOURCE.status)`.

- `GET /api/settings/maximo-sync`: `requireRole(request, ['super_admin'])`; mode `off` → 404 `Not found` before auth and before any pool call (as the pattern route does); after auth, probe false → 404; 200 `{ success: true, data }`, `cache-control: no-store`.
- `POST /api/settings/maximo-sync/retry`: same role; `assertSameOrigin`; body `z.strictObject({ workshopJobId: z.string().trim().min(1).max(100) })`; `requestRetry` false → 404; true → `logActionAudit`, 200 `{ success: true }`.

- [ ] **Step 1: Failing tests:** 401 without a session; 403 for `cce`; 404 when off with `getReadPool` not called; 404 when the probe is false; 200 shape and `no-store`; retry — 400 for a blank or 101-character id, cross-origin refused, 404 unknown job, 200 calls `requestRetry(id, user.userId)` and audits; a thrown store error → 503 without the error text.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5: Commit** `feat(maximo): settings API — summary and manual retry`.

---

### Task 10: Settings → Maximo Sync

**Files:** Create under `src/app/(dashboard)/settings/_components/maximo-sync/`: `MaximoSyncSection.tsx`, `ProblemTable.tsx`, `RecentActivity.tsx`, `useMaximoSync.ts`, `MaximoSyncSection.test.tsx`. Modify `settingsNav.ts` (item `maximo-sync`, label `Maximo Sync`, group `system`, role `super_admin`, keywords `['maximo','work order','wo','sync','integration','retry']`, listed only when `maximoSyncUiEnabledInBrowserBundle()`), `SettingsSectionPane.tsx` (registry), `settingsNav.test.ts`. Patterns: `PreopenQcSection.tsx`, `SyncStatusSection.tsx`, `SettingsSection`.

Screen, top to bottom:
- Mode line: `Live` or `Mock`; in mock a full-width notice "Mock mode — nothing is sent to Maximo. Work-order numbers starting MOCK- are not real." Start date; "All workshops" or "Pilot: N workshops"; site(s).
- Four counts (In step / Waiting / Held / Failed) as `StatusBadge` tones success / neutral / warning / danger.
- "Status last read from Maximo: <relative time>" (warning tone when older than 2 hours or never).
- Problems table: Vehicle, Workshop, State, Reason, Tries, Since, **Retry** (disabled while its request runs; success toast "Queued again"; error toast with the server's words). Empty: "Nothing needs attention."
- Recent activity: time, vehicle / job, what happened (plain words per `LogAction`), work-order number.
- Loading skeleton, error state with **Try again**, 404 → "Maximo sync is switched off on this server."
- Works at 320 px (table scrolls inside its card; no page overflow), keyboard reachable, both themes through tokens.

- [ ] **Step 1: Failing tests** (Testing Library, mocked `fetch`): mock mode shows the notice, live does not; counts render; a held row shows its plain reason and no hold code; Retry posts `{ workshopJobId }` to `/api/settings/maximo-sync/retry` then refetches; Retry is disabled while pending; 404 shows the switched-off sentence; fetch failure shows **Try again**; nav lists `maximo-sync` only with the public flag on.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS; `npx tsc --noEmit -p .`; `npx -y react-doctor@latest . --verbose` → 100.
- [ ] **Step 5: Commit** `feat(maximo): Settings → Maximo Sync`.

---

### Task 11: Off-switch contract, runbook, full gates

**Files:** Create `src/app/api/__contract__/maximo.off.contract.test.ts`, `docs/ops/maximo-sync-rollout.md`. Modify `docs/MAXIMO_INTEGRATION_PHASE2.md` (top note: the work-order sync is specified in the 2026-11-20 design; the inbound stubs and `queueOutbound` described below are not used by it).

- [ ] **Step 1: Contract test** (pattern: `src/app/api/__contract__/preopen.off.contract.test.ts`): with `MAXIMO_SYNC_MODE` unset — `runMaximoSync`, `runMaximoStatusPoll`, `runMaximoReconcile` resolve with `skipped: 'off'` and `getPool` / `getReadPool` / `getMaxPool` / `sendMail` are never called; `GET /api/settings/maximo-sync` → 404; `POST …/retry` → 404; with the mode `mock` and the probe false — all three runners `skipped: 'no-schema'`, both routes 404, no write-pool call.
- [ ] **Step 2:** run → PASS (fix the code, not the test, if it fails).
- [ ] **Step 3: Runbook** — what ships; prerequisites (vendor-portal schema); environments table (migration, env, rebuild, pilot) all `pending`; migration commands (dry run, `--apply`, `--print-tsql` for PROD via SSMS); the six variables; mock rehearsal on UAT step by step (set mode `mock` + start date, restart socket and web, approve a quotation, watch Settings → Maximo Sync, expect a `MOCK-` number on the job within a minute); **how to remove mock links before going live** (the exact `UPDATE` / `DELETE` statements for UAT, with the warning that they are for a database that only ever ran in mock mode); hold reasons and what to do for each; alert meanings; what M2 changes; how to switch off.
- [ ] **Step 4: Full gates** — `npm run lint` (0 errors), `npx tsc --noEmit -p .`, `npx vitest run` (all pass), `env -u NODE_ENV NODE_OPTIONS=--max-old-space-size=6144 npm run build`, `npx -y react-doctor@latest . --verbose` (100 / 100). Record the numbers in the commit body.
- [ ] **Step 5: Commit** `test(maximo): off-switch contract; docs: rollout runbook`.

---

## After the last task

One fresh review of the whole branch on the most capable model, aimed at the five Review Focus lines plus SQL parameter binding and the "never throws" rule; fix CRITICAL and HIGH findings in their own commits. Then stop: no migration, no push, until the owner says so.
