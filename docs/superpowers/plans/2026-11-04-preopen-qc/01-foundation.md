# M1 — Foundation: flag, vocabulary, schema, role, permissions, settings, template, rules

Read first:
- the spec, §2–§4 and §9–§10
- `00-index.md` (HARD RULES)
- the schema pattern: `src/server/damageBilling/schema.ts` and `src/server/damageBilling/schema.test.ts`
- `src/server/accidents/schema.ts` (events table)
- `scripts/add-damage-billing.ts`
- `src/lib/damageBilling/flag.ts`
- `src/server/appSettings.ts`
- `src/lib/damageBilling/permissions.ts`
- `scripts/seed-damage-billing-permissions.ts`
- `src/lib/vehicleVouchers/registry.ts`

Nothing in M1 changes behaviour while the flag is off. M1 adds no hooks into live flows.

---

### Task 1.1: Feature flag

**Files:**
- Create: `src/lib/preopen/flag.ts`
- Modify: `.env.example` (append next to the `ACCIDENT_SAS_ENABLED` block)
- Test: `src/lib/preopen/flag.test.ts`

- [ ] **Step 1: Write the failing test.** Copy `src/lib/damageBilling/flag.test.ts` and rename the subjects:
  - Off by default.
  - On for `'1'`, `'true'`, `'TRUE'`, `' yes '`, `'on'`.
  - Off for `'0'`, `'false'`, `'off'`, `'enabled'`.
  - `preopenQcEnabledInBrowserBundle()` reads only `NEXT_PUBLIC_PREOPEN_QC_ENABLED`; the server flag alone leaves it off.
  - Use `vi.stubEnv`, and `vi.unstubAllEnvs()` in `afterEach`.
- [ ] **Step 2: Run** `npx vitest run src/lib/preopen/flag.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement**

```ts
// Pre-open QC (spec 2026-11-02). Off = no change anywhere. Server enforcement of
// permissions is not behind this flag; the flag only makes the surface 404.
const truthy = (v: string | undefined): boolean => /^(1|true|yes|on)$/i.test((v ?? '').trim());

export function preopenQcEnabled(): boolean {
  if (typeof window === 'undefined') return truthy(process.env.PREOPEN_QC_ENABLED);
  return truthy(process.env.NEXT_PUBLIC_PREOPEN_QC_ENABLED);
}

/** Client components: the inlined public flag only (no window branch → SSR and hydration agree). */
export function preopenQcEnabledInBrowserBundle(): boolean {
  return truthy(process.env.NEXT_PUBLIC_PREOPEN_QC_ENABLED);
}
```
Add to `.env.example`:
```
# Pre-open QC (Phase 2E). NEXT_PUBLIC_* needs a rebuild, not a restart.
PREOPEN_QC_ENABLED=false
NEXT_PUBLIC_PREOPEN_QC_ENABLED=false
```
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/preopen/flag.ts src/lib/preopen/flag.test.ts .env.example
git commit -m "feat(preopen): feature flag"
```

---

### Task 1.2: Vocabulary and ref format (pure)

**Files:**
- Create: `src/lib/preopen/types.ts`
- Create: `src/lib/preopen/refNo.ts`
- Test: `src/lib/preopen/refNo.test.ts`
- Test: `src/lib/preopen/types.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - `formatPreopenRef(2026, 7)` returns `'POC-2026-00007'`.
  - It throws `RangeError` for 0, for 100000 and for year 999.
  - `parsePreopenRef('POC-2026-00007')` returns `{ year: 2026, seq: 7 }`, and returns null for `'DMG-2026-00007'` and `'POC-26-7'`.
  - `types.test.ts` asserts every vocabulary array is unique, and every value fits its DB column width: statuses ≤ 16, kinds ≤ 20, categories ≤ 16.
- [ ] **Step 2: Run** `npx vitest run src/lib/preopen`. Expected: FAIL.
- [ ] **Step 3: Implement.**

`types.ts`. CHECK lists are built from these arrays and are frozen at create time; adding a value later needs a drop/re-add migration, so say so in the header comment.

```ts
export const PREOPEN_VOUCHER_TYPE = 'pre-open-check' as const;
export const PREOPEN_BODYWORK_SECTION = 'bodywork';
export const CHECK_STATUSES = ['SUBMITTED', 'IN_PREP', 'READY_FOR_QC', 'QC_PASSED', 'QC_FAILED', 'LAPSED', 'CONSUMED'] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];
export const ACTION_SOURCES = ['DERIVED', 'MANUAL', 'QC'] as const;
export const ACTION_CATEGORIES = ['BODYWORK', 'INTERIOR', 'TYRES', 'KIT', 'ELECTRICAL', 'OBSERVATION', 'OTHER'] as const;
export const ACTION_STATUSES = ['OPEN', 'IN_PROGRESS', 'DONE', 'WAIVED'] as const;
export const CONSUMED_KINDS = ['RENTAL_CHECK_OUT', 'EXCHANGE', 'DELIVERED', 'OVERRIDE'] as const;
export const PREOPEN_EVENT_KINDS = [
  'CREATED', 'ACTION_ADDED', 'ACTION_STATUS', 'ACTION_VERIFIED', 'ACTION_REOPENED', 'STATUS', 'WORKSHOP',
  'VEHICLE_STATUS', 'QC_PASS', 'QC_FAIL', 'WARN', 'OVERRIDE', 'CONSUMED', 'CONSUME_FAILED', 'LAPSED',
] as const;
export const ENFORCEMENT_MODES = ['warn', 'block'] as const;
export type EnforcementMode = (typeof ENFORCEMENT_MODES)[number];
export const PREOPEN_REQUIRED_CODE = 'PREOPEN_REQUIRED';
export const PREOPEN_OVERRIDE_MIN = 10;
export const PREOPEN_OVERRIDE_MAX = 500;
export const LABEL_MAX = 300;
export const NOTE_MAX = 1000;
export const FIELD_REF_MAX = 120;
export const LEGAL_TREAD_MM = 1.6;                 // fixed by law, not a setting
export const DEFAULT_TYRE_MAX_AGE_YEARS = 5;
export const DEFAULT_TREAD_REPLACE_MM = 3.0;
export const PREOPEN_MODULE = 'pre-open';
export const preopenCheckHref = (checkId: string): string => `/pre-open?check=${encodeURIComponent(checkId)}`;
```

`refNo.ts`: copy `src/lib/accidents/incidentNo.ts` (`formatIncidentNo` / `parseIncidentNo`, seq max 99_999), using the prefix `POC` and the pattern `/^POC-(\d{4})-(\d{5})$/`.
- [ ] **Step 4: Run** the tests again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/preopen/types.ts src/lib/preopen/types.test.ts src/lib/preopen/refNo.ts src/lib/preopen/refNo.test.ts
git commit -m "feat(preopen): vocabulary and POC ref format"
```

---

### Task 1.3: Schema DDL and readiness probe

**Files:**
- Create: `src/server/preopen/schema.ts`
- Test: `src/server/preopen/schema.test.ts`

- [ ] **Step 1: Write the failing test.** Copy `src/server/damageBilling/schema.test.ts`, with `vi.mock('@/lib/db', () => ({ sql: {} }))`. Assert:
  - Every statement matches `/^\s*IF /`.
  - Statements 0–2 are prerequisite THROWs for `fc_vehicle_voucher_forms`, `fc_vehicle_conditions` and `fc_app_settings`.
  - No `DROP|TRUNCATE|DELETE|UPDATE|ALTER` appears anywhere (purely additive).
  - `CK_fc_preopen_checks_status` lists every `CHECK_STATUSES` value. Do the same for the action source, category and status CHECKs, the consumed-kind CHECK and the event kind CHECK (reuse the `checkOf(name)` helper idea).
  - `UX_fc_preopen_checks_voucher UNIQUE (voucher_id)` and `UX_fc_preopen_checks_ref UNIQUE (ref)` exist, plus the filtered unique index `UX_fc_preopen_actions_field_ref ... WHERE field_ref IS NOT NULL`.
  - `row_version ROWVERSION` is on `fc_preopen_checks`.
  - `qc_pdf_url` CHECK `LIKE '/uploads/preopen-qc/%'`.
  - `mark_ids` has `ISJSON` and default `N'[]'`.
  - The counter CHECK is `last_no BETWEEN 0 AND 99999`.
  - `fc_preopen_events.check_id` is NULL-able (an override with no check still records).
  - `hasPreopenQcSchema`:
    - returns false and warns once;
    - false is not cached; true is cached;
    - it probes all four tables and the last index, `IX_fc_preopen_events_plate`.
- [ ] **Step 2: Run** `npx vitest run src/server/preopen/schema.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Follow the `src/server/damageBilling/schema.ts` shape (`inList`, `indexGuard`, an `Executor` type, cached true-only).

```ts
import type { sql } from '@/lib/db';
import { ACTION_CATEGORIES, ACTION_SOURCES, ACTION_STATUSES, CHECK_STATUSES, CONSUMED_KINDS, PREOPEN_EVENT_KINDS } from '@/lib/preopen/types';

type Executor = { request: () => sql.Request };
const inList = (values: readonly string[]): string => values.map((v) => `'${v}'`).join(',');
const indexGuard = (name: string) => `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = '${name}')`;
const need = (table: string, script: string) =>
  `IF OBJECT_ID('${table}') IS NULL THROW 50000, '${table} missing - run ${script} first', 1;`;

export const PREOPEN_QC_DDL: readonly string[] = [
  need('fc_vehicle_voucher_forms', 'scripts/add-vehicle-voucher-forms-table.ts'),
  need('fc_vehicle_conditions', 'scripts/add-vehicle-condition.ts'),
  need('fc_app_settings', 'scripts/add-vendor-portal.ts'),
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_preopen_check_counters')
   CREATE TABLE fc_preopen_check_counters (
     yr SMALLINT NOT NULL PRIMARY KEY,
     last_no INT NOT NULL,
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_counters_updated DEFAULT GETDATE(),
     CONSTRAINT CK_fc_preopen_counters_no CHECK (last_no BETWEEN 0 AND 99999)
   )`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_preopen_checks')
   CREATE TABLE fc_preopen_checks (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     ref NVARCHAR(20) NOT NULL,
     voucher_id INT NOT NULL,
     condition_id NVARCHAR(100) NULL,
     vehicle_number NVARCHAR(50) NOT NULL,
     status VARCHAR(16) NOT NULL CONSTRAINT DF_fc_preopen_checks_status DEFAULT 'SUBMITTED',
     submitted_by NVARCHAR(100) NULL,
     submitted_by_name NVARCHAR(200) NULL,
     submitted_at DATETIME2 NOT NULL,
     qc_signed_by_user_id INT NULL, qc_signed_at DATETIME2 NULL,
     qc_note NVARCHAR(1000) NULL, qc_pdf_url NVARCHAR(500) NULL,
     suggested_status NVARCHAR(40) NULL, confirmed_status NVARCHAR(40) NULL,
     consumed_by_kind VARCHAR(20) NULL, consumed_ref NVARCHAR(100) NULL, consumed_at DATETIME2 NULL,
     lapsed_at DATETIME2 NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_checks_created DEFAULT GETDATE(),
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_checks_updated DEFAULT GETDATE(),
     row_version ROWVERSION NOT NULL,
     CONSTRAINT UX_fc_preopen_checks_voucher UNIQUE (voucher_id),
     CONSTRAINT UX_fc_preopen_checks_ref UNIQUE (ref),
     CONSTRAINT CK_fc_preopen_checks_status CHECK (status IN (${inList(CHECK_STATUSES)})),
     CONSTRAINT CK_fc_preopen_checks_consumed CHECK (consumed_by_kind IS NULL OR consumed_by_kind IN (${inList(CONSUMED_KINDS)})),
     CONSTRAINT CK_fc_preopen_checks_pdf CHECK (qc_pdf_url IS NULL OR qc_pdf_url LIKE '/uploads/preopen-qc/%'),
     CONSTRAINT FK_fc_preopen_checks_voucher FOREIGN KEY (voucher_id) REFERENCES fc_vehicle_voucher_forms(id),
     CONSTRAINT FK_fc_preopen_checks_condition FOREIGN KEY (condition_id) REFERENCES fc_vehicle_conditions(id)
   )`,
  `${indexGuard('IX_fc_preopen_checks_plate')}
   CREATE INDEX IX_fc_preopen_checks_plate ON fc_preopen_checks (vehicle_number, submitted_at DESC) INCLUDE (status, qc_signed_at, consumed_at)`,
  `${indexGuard('IX_fc_preopen_checks_status')}
   CREATE INDEX IX_fc_preopen_checks_status ON fc_preopen_checks (status, updated_at DESC)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_preopen_actions')
   CREATE TABLE fc_preopen_actions (
     id NVARCHAR(100) NOT NULL PRIMARY KEY,
     check_id NVARCHAR(100) NOT NULL,
     source VARCHAR(10) NOT NULL,
     category VARCHAR(16) NOT NULL,
     label NVARCHAR(300) NOT NULL,
     field_ref NVARCHAR(120) NULL,
     mark_ids NVARCHAR(MAX) NOT NULL CONSTRAINT DF_fc_preopen_actions_marks DEFAULT N'[]',
     status VARCHAR(12) NOT NULL CONSTRAINT DF_fc_preopen_actions_status DEFAULT 'OPEN',
     assignee_note NVARCHAR(500) NULL, done_note NVARCHAR(1000) NULL, waive_reason NVARCHAR(500) NULL,
     done_by_user_id INT NULL, done_at DATETIME2 NULL,
     verified_by_user_id INT NULL, verified_at DATETIME2 NULL,
     workshop_job_id NVARCHAR(100) NULL,
     sort INT NOT NULL CONSTRAINT DF_fc_preopen_actions_sort DEFAULT 0,
     created_by_user_id INT NULL,
     created_at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_actions_created DEFAULT GETDATE(),
     updated_at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_actions_updated DEFAULT GETDATE(),
     CONSTRAINT CK_fc_preopen_actions_source CHECK (source IN (${inList(ACTION_SOURCES)})),
     CONSTRAINT CK_fc_preopen_actions_category CHECK (category IN (${inList(ACTION_CATEGORIES)})),
     CONSTRAINT CK_fc_preopen_actions_status CHECK (status IN (${inList(ACTION_STATUSES)})),
     CONSTRAINT CK_fc_preopen_actions_marks CHECK (ISJSON(mark_ids) = 1),
     CONSTRAINT FK_fc_preopen_actions_check FOREIGN KEY (check_id) REFERENCES fc_preopen_checks(id)
   )`,
  `${indexGuard('IX_fc_preopen_actions_check')}
   CREATE INDEX IX_fc_preopen_actions_check ON fc_preopen_actions (check_id, sort)`,
  `${indexGuard('UX_fc_preopen_actions_field_ref')}
   CREATE UNIQUE INDEX UX_fc_preopen_actions_field_ref ON fc_preopen_actions (check_id, field_ref) WHERE field_ref IS NOT NULL`,
  `IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_preopen_events')
   CREATE TABLE fc_preopen_events (
     id BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
     check_id NVARCHAR(100) NULL,
     vehicle_number NVARCHAR(50) NOT NULL,
     kind VARCHAR(20) NOT NULL,
     from_value NVARCHAR(200) NULL, to_value NVARCHAR(200) NULL, note NVARCHAR(1000) NULL,
     actor_user_id INT NULL, actor_mobile_user_id NVARCHAR(100) NULL,
     at DATETIME2 NOT NULL CONSTRAINT DF_fc_preopen_events_at DEFAULT GETDATE(),
     CONSTRAINT CK_fc_preopen_events_kind CHECK (kind IN (${inList(PREOPEN_EVENT_KINDS)})),
     CONSTRAINT FK_fc_preopen_events_check FOREIGN KEY (check_id) REFERENCES fc_preopen_checks(id)
   )`,
  `${indexGuard('IX_fc_preopen_events_check')}
   CREATE INDEX IX_fc_preopen_events_check ON fc_preopen_events (check_id, at)`,
  `${indexGuard('IX_fc_preopen_events_plate')}
   CREATE INDEX IX_fc_preopen_events_plate ON fc_preopen_events (vehicle_number, at DESC)`,
];
```
Copy `resetPreopenQcSchemaCache()` and `hasPreopenQcSchema(executor)` from `hasDamageBillingSchema`:
- probe `OBJECT_ID` for the four tables plus `sys.indexes` for `IX_fc_preopen_events_plate`;
- the warn text is `'[preopen] schema missing — run npx tsx scripts/add-preopen-qc.ts --apply'`.

Header comment: "The app never runs this DDL. The user runs scripts/add-preopen-qc.ts per environment with sign-off."
- [ ] **Step 4: Run** the test again. Expected: PASS. **Do not execute any statement against any database.**
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/schema.ts src/server/preopen/schema.test.ts
git commit -m "feat(preopen): idempotent DDL and readiness probe"
```

---

### Task 1.4: Migration script (written, never run by implementers)

**Files:**
- Create: `scripts/add-preopen-qc.ts`

- [ ] **Step 1: Implement.** Copy `scripts/add-damage-billing.ts` without the rate seed. The script supports three modes:
  - **Default (dry run):** lists the statements, then probes `hasPreopenQcSchema` on the **read** pool.
  - **`--apply`:** runs every statement in order on the write pool, one `request().query` per statement, logging `✓ <label>`.
  - **`--print-tsql`:** prints `statement\nGO` for SSMS and **must not import `@/lib/db`**. Keep the `await import('../src/lib/db')` inside `dryRun`/`apply` only.

  The header says: "Needs explicit sign-off per environment (AGENTS.md → Migrations). PROD: --print-tsql → SSMS."
- [ ] **Step 2: Verify (the only permitted invocation).** Run `npx tsx scripts/add-preopen-qc.ts --print-tsql | head -40`. Expected: the T-SQL with `GO` separators and no connection attempt. Do **not** run the dry run or `--apply`.
- [ ] **Step 3: Commit**
```bash
git add scripts/add-preopen-qc.ts
git commit -m "feat(preopen): migration script (dry-run default, --apply, --print-tsql)"
```

---

### Task 1.5: Built-in role `qc_lead`

**Files:**
- Modify: `src/types/auth.ts` (the `Role` union: add `| 'qc_lead'`)
- Modify: `src/server/customRoles.ts` (append `'qc_lead'` to `BUILT_IN_ROLES`)
- Modify: `src/app/(dashboard)/settings/_lib/types.ts`:
  - append `'qc_lead'` to `ROLES`;
  - add `qc_lead: 'success'` to `ROLE_TONE`;
  - add `qc_lead: 'QC Lead'` to `ROLE_LABEL_OVERRIDES`.
- Test: `src/server/customRoles.test.ts` (create)
- Test: `src/app/(dashboard)/settings/_lib/roleLabels.test.ts` (create)

- [ ] **Step 1: Write the failing tests.**
  - `isBuiltInRole('qc_lead')` is true. Mock `@/lib/db` with `{ getReadPool: vi.fn(), getPool: vi.fn() }`.
  - `humanizeRole('qc_lead') === 'QC Lead'`.
  - `roleTone('qc_lead') === 'success'`.
  - `ROLES` includes `'qc_lead'`.
- [ ] **Step 2: Run** `npx vitest run src/server/customRoles.test.ts "src/app/(dashboard)/settings/_lib/roleLabels.test.ts"`. Expected: FAIL.
- [ ] **Step 3: Implement** the four edits. Do not touch:
  - `scripts/seed-access-control-v2.ts`
  - `scripts/migrate-add-roles-v7.ts`
  - `src/proxy.ts`
  - `LEGACY_ROLE_PATHS`

  `users.role` has no DB CHECK, so no migration is needed. The users zod `^[a-z][a-z0-9_]{1,29}$` already accepts `qc_lead`.
- [ ] **Step 4: Run** the tests again, plus `npx tsc --noEmit`. Expected: PASS, no type errors (there are no exhaustive `Record<Role, …>` maps).
- [ ] **Step 5: Commit**
```bash
git add src/types/auth.ts src/server/customRoles.ts "src/app/(dashboard)/settings/_lib/types.ts" src/server/customRoles.test.ts "src/app/(dashboard)/settings/_lib/roleLabels.test.ts"
git commit -m "feat(preopen): built-in role qc_lead"
```

---

### Task 1.6: Access catalog module and grants

**Files:**
- Modify: `src/lib/accessCatalog/core.ts` (add a `pre-open` entry after `vehicle-checks`)
- Create: `src/lib/preopen/permissions.ts`
- Test: `src/lib/preopen/permissions.test.ts`

- [ ] **Step 1: Write the failing test.** Mirror `src/lib/damageBilling/permissions.test.ts`:
  - Every `PREOPEN_ACTIONS` key is in `getAccessModule('pre-open').actions`.
  - `isSensitiveAction('pre-open', 'preopen:qc-sign')` and `isSensitiveAction('pre-open', 'preopen:override')` are true; the other three actions are false.
  - The grants are exactly:
    - manage-actions → `['cce','admin_team']`
    - waive-action → `['cce','manager']`
    - workshop → `['cce','admin_team']`
    - qc-sign → `['qc_lead']`
    - override → `['manager']`
  - `PREOPEN_VIEW_ROLES` is `['cce','admin_team','traffic_controller','manager','qc_lead']`.
  - No grant names `super_admin`.
  - `getAccessModule('pre-open').navHref === '/pre-open'`.
- [ ] **Step 2: Run** `npx vitest run src/lib/preopen/permissions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The catalog entry:
```ts
{ module: 'pre-open', label: 'Pre-Open QC', group: 'core', navHref: '/pre-open', fields: [], actions: [
  { key: 'preopen:manage-actions', label: 'Manage prep actions' },
  { key: 'preopen:waive-action', label: 'Waive a prep action' },
  { key: 'preopen:workshop', label: 'Send prep actions to workshop' },
  { key: 'preopen:qc-sign', label: 'QC sign-off (Ready for Delivery)', sensitive: true },
  { key: 'preopen:override', label: 'Override a missing pre-open at delivery', sensitive: true },
]},
```
  `permissions.ts` copies the shape of `src/lib/damageBilling/permissions.ts`:
  - `PREOPEN_ACTIONS`, `PreopenAction`, `GRANTS_BY_ACTION`, `PREOPEN_GRANTS`
  - `PREOPEN_VIEW_ROLES: readonly Role[]`
  - `legacyRolesFor(action)`, which returns `['super_admin', ...grants]`. Put it here rather than in the http module, so the guard (M4) and the routes (M3) share it.

  Note: `navHref` adds `/pre-open` to `ALL_NAV_HREFS` and so to the AccessGuard set (`GUARDED_HREFS` in `src/components/layout/access-rules.ts`). That is harmless while no nav item points there. The module also appears in Settings → Access control with the flag off (open question 15). If any existing test snapshots the catalog's module list or count, update that expectation in this commit and say so in the message.
- [ ] **Step 4: Run** the test again, plus `npx vitest run src/lib/accessCatalog src/components/layout`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/accessCatalog/core.ts src/lib/preopen/permissions.ts src/lib/preopen/permissions.test.ts
git commit -m "feat(preopen): access catalog module and grants"
```

---

### Task 1.7: Permission seed script (written, never run by implementers)

**Files:**
- Create: `scripts/seed-preopen-qc-permissions.ts`

- [ ] **Step 1: Implement.** Combine two existing scripts:
  - the GRANTS list shape of `scripts/seed-breakdown-roster-permissions.ts`, i.e. `Array<[field, roles[]]>`;
  - the dry-run / `--apply` / `--no-flip` machinery of `scripts/seed-damage-billing-permissions.ts`: `currentRow`, the `upsert` MERGE (with `WHEN MATCHED THEN UPDATE SET can_edit = 1` omitted under `--no-flip`), and output lines like `[dry-run] role::module::field: missing → would grant`.

  Build the grants from `PREOPEN_VIEW_ROLES` (field `MODULE_READ_FIELD`) and from `PREOPEN_GRANTS` (field `actionFieldName(action)`). The spec says to seed with `--no-flip`. Print that in the usage text, and close with "Permission cache refreshes within 60s; restart not required." Do **not** add `pre-open` to `scripts/seed-access-control-v2.ts`.
- [ ] **Step 2: Verify** with `npx tsc --noEmit` only. **Do not run the script** (even the dry run connects).
- [ ] **Step 3: Commit**
```bash
git add scripts/seed-preopen-qc-permissions.ts
git commit -m "feat(preopen): permission seed (view + actions, --no-flip)"
```

---

### Task 1.8: App settings (enum registry, number setter, pre-open keys)

**Files:**
- Modify: `src/server/appSettings.ts`
- Test: `src/server/appSettings.test.ts` (extend)

- [ ] **Step 1: Write the failing tests** (reuse the existing mocked pools that capture `inputs`):
  - `getEnumSetting('preopen.enforcement')`:
    - returns `'warn'` when the row or table is missing;
    - returns `'block'` when the stored value is `'block'`;
    - returns `'warn'` for an unknown stored value such as `'strict'`.
  - `setEnumSetting('preopen.enforcement', 'block', 7)` writes `'block'` with `updated_by` 7. It throws `AppSettingsUnavailable` when `ok=0`, and refuses an unlisted value with a `RangeError` and no write.
  - `getNumberSetting('preopen.tyre_max_age_years')` defaults to 5; the read pool is used.
  - `setNumberSetting('preopen.tread_replace_mm', 1.5, 7)` throws `RangeError` (below the 1.6 minimum) with no write; `2.5` writes `'2.5'`.
- [ ] **Step 2: Run** `npx vitest run src/server/appSettings.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Add to `NUMBER_SETTINGS`:
    - `'preopen.tyre_max_age_years': { default: DEFAULT_TYRE_MAX_AGE_YEARS, min: 1, max: 20 }`
    - `'preopen.tread_replace_mm': { default: DEFAULT_TREAD_REPLACE_MM, min: 1.6, max: 10 }`

    Import the defaults from `@/lib/preopen/types`.
  - Add `ENUM_SETTINGS = { 'preopen.enforcement': { default: 'warn', values: ENFORCEMENT_MODES } } as const`, the `EnumSettingKey` type, and `getEnumSetting` / `setEnumSetting`.
  - Add `setNumberSetting(key, value, userId)`, mirroring `setBooleanSetting`. Validate `Number.isFinite` and `[min, max]` before any pool call, and store `String(value)`.
  - Reuse `READ_SQL` / `WRITE_SQL`.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/appSettings.ts src/server/appSettings.test.ts
git commit -m "feat(preopen): enum settings, number setter and pre-open keys"
```

---

### Task 1.9: Settings API

**Files:**
- Create: `src/app/api/settings/preopen-qc/route.ts`
- Test: `src/app/api/settings/preopen-qc/route.test.ts`

- [ ] **Step 1: Write the failing test.** Copy the structure of the tests next to `src/app/api/settings/quotation-links/route.ts`.
  - **Flag off:** GET and PATCH return 404 with no settings read.
  - **GET:** non-super_admin gets 403. super_admin gets `{ enforcement, tyreMaxAgeYears, treadReplaceMm, legalTreadMm: 1.6 }`.
  - **PATCH:**
    - checks `assertSameOrigin`;
    - the body is `z.strictObject({ enforcement?, tyreMaxAgeYears?, treadReplaceMm? })` and needs at least one key;
    - an unknown key gives 400;
    - out-of-range values give 400;
    - each changed key calls `logActionAudit` with `module: 'settings'`, `recordTable: 'fc_app_settings'` and `recordId: <key>`, carrying the old and new values;
    - `AppSettingsUnavailable` maps to 503.
- [ ] **Step 2: Run** `npx vitest run src/app/api/settings/preopen-qc/route.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Copy `src/app/api/settings/quotation-links/route.ts`: `requireRole(request, ['super_admin'])`, `vendorJson` for responses, fire-and-forget audit with `.catch(console.error)` and a tag. The flag check comes first; `preopenQcEnabled()` false returns 404 `Not found`.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/app/api/settings/preopen-qc/route.ts src/app/api/settings/preopen-qc/route.test.ts
git commit -m "feat(preopen): settings API (enforcement, tyre thresholds)"
```

---

### Task 1.10: Settings pane

**Files:**
- Create: `src/app/(dashboard)/settings/_components/PreopenQcSection.tsx`
- Modify: `src/app/(dashboard)/settings/_components/settingsNav.ts` (flag-gated spread, copying `damage-rates`)
- Modify: `src/app/(dashboard)/settings/_components/SettingsSectionPane.tsx` (`'preopen-qc': PreopenQcSection`)
- Test: `src/app/(dashboard)/settings/_components/settingsNav.test.ts` (extend)
- Test: `src/app/(dashboard)/settings/_components/PreopenQcSection.test.tsx` (create)

- [ ] **Step 1: Write the failing tests.**
  - **settingsNav:** with `vi.resetModules()` and `vi.stubEnv('NEXT_PUBLIC_PREOPEN_QC_ENABLED', …)`, the `preopen-qc` entry is present only when the flag is on. It has `role: 'super_admin'`, `group: 'operations'` and at least 3 keywords (`['pre-open','qc','tyre','enforcement']`).
  - **Section (jsdom):**
    - renders nothing when the flag is off;
    - shows the enforcement select with Warn / Block and an explanation: "Warn lets deliveries go ahead and logs them. Block stops a delivery without a QC-passed pre-open; a manager can override.";
    - shows the two number inputs, and shows legal minimum 1.6 mm as read-only text;
    - Save calls PATCH with only the changed keys;
    - a 503 shows `ErrorInlineAlert`.
- [ ] **Step 2: Run** `npx vitest run "src/app/(dashboard)/settings/_components"`. Expected: FAIL.
- [ ] **Step 3: Implement.** Pattern sources:
  - `DamageRatesSection.tsx`: `if (!preopenQcEnabledInBrowserBundle()) return null`, `useQuery` / `useMutation`, `SettingsSection`, `toast`.
  - `LegacyQuotationLinkSetting.tsx`: inline errors.

  Use the shared `Select` and `Input` components, dark-mode tokens only, and `.interactive` + `type="button"`. On mutation success, call `invalidateQueries`.
- [ ] **Step 4: Run** the tests again, plus `npx vitest run tests/design/dark-mode-guards.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/(dashboard)/settings/_components/PreopenQcSection.tsx" "src/app/(dashboard)/settings/_components/PreopenQcSection.test.tsx" "src/app/(dashboard)/settings/_components/settingsNav.ts" "src/app/(dashboard)/settings/_components/settingsNav.test.ts" "src/app/(dashboard)/settings/_components/SettingsSectionPane.tsx"
git commit -m "feat(preopen): settings pane"
```

---

### Task 1.11: `pre-open-check` template (kept out of `VOUCHER_TEMPLATES`)

**Files:**
- Create: `src/lib/vehicleVouchers/fieldBuilders.ts`. Move the private builders (`text`, `textarea`, `dateField`, `timeField`, `num`, `sel`, `selD`, `fuelField`, `evField`, `qtyField`, `checkbox`) here verbatim and export them.
- Modify: `src/lib/vehicleVouchers/registry.ts` (import the builders; no behaviour change)
- Modify: `src/lib/vehicleVouchers/types.ts`: add `| 'pre-open-check'` to `VoucherTypeId`, but **not** to `VOUCHER_TYPE_IDS`.
- Modify: `src/lib/vehicleCondition/types.ts`: add `walkaround?: 'REQUIRED' | 'OFFERED'` to `SectionConditionSpec`. `vehicleVouchers/types.ts` imports this interface (line 14), so this one edit is enough.
- Create: `src/lib/vehicleVouchers/preopenTemplate.ts`
- Test: `src/lib/vehicleVouchers/preopenTemplate.test.ts`

**Note:** this is five files, but the registry edit is a pure import swap. `registry.test.ts` must stay green unchanged: still 9 templates.

- [ ] **Step 1: Write the failing test.** Run the same invariants as `registry.test.ts`, applied to `PREOPEN_TEMPLATE`:
  - every section has at least one field;
  - field keys are unique per section;
  - slot keys are unique across the template;
  - selects have at least 2 options;
  - every `selectDetail` has a `detailLabel`;
  - section keys match `/^[a-z0-9][a-z0-9-]{0,59}$/`;
  - field keys match `/^[A-Za-z][A-Za-z0-9]*$/`.

  Then the pre-open specifics:
  - `id === 'pre-open-check'`, `category === 'CHECKLIST'`.
  - Exactly one section has a condition: `bodywork`, with `{ role: 'CHECKLIST', vehicle: 'PRIMARY', walkaround: 'REQUIRED' }`.
  - That same section carries the only signature slot, `{ key: 'preopen-staff', signer: 'STAFF', required: true }`, so the condition locks on sign.
  - The plate field has `prefill: 'vehicleNumber'`.
  - The tyre section has `dot{FL,FR,RL,RR,SP}`, `tread{…}` and `sidewall{…}`.
  - `VOUCHER_TEMPLATES` does not contain it.
- [ ] **Step 2: Run** `npx vitest run src/lib/vehicleVouchers`. Expected: FAIL.
- [ ] **Step 3: Implement** `PREOPEN_TEMPLATE`:
  - **`bodywork` "Bodywork & exterior":**
    - `text('vehicleNumber','Vehicle Number',{prefill:'vehicleNumber',required:true})`
    - `sel('touchUp','Bodywork touch-up needed',['NO','YES'])`
    - `sel('panelAlignment','Panel alignment issue',['NO','YES'])`
    - the condition spec above, and the slot `preopen-staff` "Checked by"
  - **`interior` "Interior & cabin":** `seats`, `upholstery`, `roofLining`, `carpet`, `dashboard` → `['OK','NEEDS_CLEANING','NEEDS_REFURB']`; `odour` → `['OK','NEEDS_TREATMENT']`.
  - **`tyres` "Tyres":** for each W in `FL, FR, RL, RR, SP`:
    - `text('dotW','DOT (WWYY)',{half:true})`
    - `num('treadW','Tread mm',{half:true})`
    - `sel('sidewallW','Sidewall',['OK','DAMAGED'])`

    The labels name the wheel ("Front left DOT (WWYY)" and so on).
  - **`kit` "Breakdown & emergency kit":** `spareOrRepairKit`, `jack`, `wheelNutKey`, `warningTriangle` → `['PRESENT','MISSING']`.
  - **`electrical` "Operational & electrical":**
    - `headlamps`, `indicators`, `brakeLights`, `interiorLights` → `['OK','FAULT']`
    - `selD('warningLights','Dashboard warning lights',['NONE','ON'],'Which lights')`
    - `selD('fluidLeak','Fluid leak',['NONE','SEEN'],'Where')`
    - `selD('engineNoise','Unusual engine noise / idling',['NONE','SEEN'],'Describe')`
  - **`action-items` "Action items":** `textarea('item1'..'item5','Extra item n')`.

  Option values are stable codes; the labels are human-readable. Do not change field keys after release, because derivation `field_ref`s depend on them.
- [ ] **Step 4: Run** `npx vitest run src/lib/vehicleVouchers src/lib/vehicleCondition` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/vehicleVouchers/fieldBuilders.ts src/lib/vehicleVouchers/registry.ts src/lib/vehicleVouchers/types.ts src/lib/vehicleCondition/types.ts src/lib/vehicleVouchers/preopenTemplate.ts src/lib/vehicleVouchers/preopenTemplate.test.ts
git commit -m "feat(preopen): pre-open-check voucher template (not yet offered)"
```

---

### Task 1.12: Gated template accessor (server lookups)

**Files:**
- Create: `src/lib/vehicleVouchers/catalog.ts`
- Modify: `src/server/vehicleVoucherForms/voucherRows.ts` (`findTemplate` → `lookupTemplate`; damage-billing fields stay as today)
- Modify: `src/app/api/mobile/voucher-forms/[id]/prefill/route.ts` (line 44) and `src/app/api/mobile/voucher-forms/[id]/send/route.ts` (line 52). Replace `VOUCHER_TEMPLATES.find` with `findTemplate`.
- Modify: `src/app/api/mobile/voucher-forms/route.ts` (create: refuse `pre-open-check` unless `preopenQcEnabled() && conditionEnabled()`)
- Test: `src/lib/vehicleVouchers/catalog.test.ts`
- Test: extend `src/server/vehicleVoucherForms/voucherRows.test.ts` and `src/app/api/mobile/voucher-forms/route.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - `lookupTemplate('pre-open-check')` returns `PREOPEN_TEMPLATE` whatever the flag says, so existing records keep rendering.
  - `lookupTemplate('nope')` returns null.
  - `offeredTemplates(false)` deep-equals `VOUCHER_TEMPLATES`; `offeredTemplates(true)` appends the pre-open.
  - `findTemplate('pre-open-check')` is not null. A rental type with damage billing on still gets the warning-lights field.
  - The create route with the flag off and `voucherType:'pre-open-check'` returns 400 with the body **byte-identical to today's**: `{ success:false, error:'Unknown voucher type: pre-open-check' }` (the existing message interpolates the type). With the flag on but `VEHICLE_CONDITION_ENABLED` off, the same 400. With both on, it proceeds.
  - Note: `createVoucherForm` (`src/server/vehicleVoucherForms/store.ts` line 36) also calls `findTemplate`; after this change it accepts the pre-open id, so the **route** gate is the only refusal. Assert it in the route test.
  - The existing create tests are unchanged.
- [ ] **Step 2: Run** `npx vitest run src/lib/vehicleVouchers/catalog.test.ts src/server/vehicleVoucherForms/voucherRows.test.ts src/app/api/mobile/voucher-forms/route.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
```ts
export const isPreopenTemplateId = (id: string): boolean => id === PREOPEN_VOUCHER_TYPE;
export function lookupTemplate(id: string): VoucherTemplate | null {
  if (isPreopenTemplateId(id)) return PREOPEN_TEMPLATE;
  return VOUCHER_TEMPLATES.find((t) => t.id === id) ?? null;
}
export const offeredTemplates = (preopenOn: boolean): readonly VoucherTemplate[] =>
  preopenOn ? [...VOUCHER_TEMPLATES, PREOPEN_TEMPLATE] : VOUCHER_TEMPLATES;
```
  `findTemplate` keeps its signature and null-on-unknown behaviour. `src/server/damageBilling/inputs.ts` is untouched (it filters on RENTAL).
- [ ] **Step 4: Run** the tests again, plus `npx vitest run src/app/api/mobile/voucher-forms src/server/vehicleVoucherForms`. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/vehicleVouchers/catalog.ts src/lib/vehicleVouchers/catalog.test.ts src/server/vehicleVoucherForms/voucherRows.ts src/server/vehicleVoucherForms/voucherRows.test.ts "src/app/api/mobile/voucher-forms/[id]/prefill/route.ts" "src/app/api/mobile/voucher-forms/[id]/send/route.ts" src/app/api/mobile/voucher-forms/route.ts src/app/api/mobile/voucher-forms/route.test.ts
git commit -m "feat(preopen): one gated template accessor for server lookups"
```

---

### Task 1.13: Gated template accessor (mobile client)

**Files:**
- Modify: `src/app/m/(app)/voucher-forms/_components/formHelpers.ts`. `findVoucherTemplate` uses `lookupTemplate`, then the damage-billing fields as today.
- Modify: `src/app/m/(app)/voucher-forms/_components/TemplatePicker.tsx`. List `offeredTemplates(preopenQcEnabledInBrowserBundle() && conditionEnabled())`, filtered by category. `CATEGORY_LABEL` needs no change (the category is CHECKLIST).
- Test: `src/app/m/(app)/voucher-forms/_components/formHelpers.test.ts` (extend, or create if absent) and `TemplatePicker.test.tsx` (create)

- [ ] **Step 1: Write the failing tests.**
  - `findVoucherTemplate('pre-open-check')` is not null.
  - The picker shows "Pre-Open Check" under Checklist only when both public flags are stubbed on.
  - With the flags off, the picker's rendered list is identical to today: snapshot the template ids.
- [ ] **Step 2: Run.** Expected: FAIL. **Step 3: Implement.** **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add "src/app/m/(app)/voucher-forms/_components/formHelpers.ts" "src/app/m/(app)/voucher-forms/_components/formHelpers.test.ts" "src/app/m/(app)/voucher-forms/_components/TemplatePicker.tsx" "src/app/m/(app)/voucher-forms/_components/TemplatePicker.test.tsx"
git commit -m "feat(preopen): offer the pre-open template on the phone when enabled"
```

---

### Task 1.14: Tyre rules (pure)

**Files:**
- Create: `src/lib/preopen/tyres.ts`
- Test: `src/lib/preopen/tyres.test.ts`

- [ ] **Step 1: Write the failing test.**
  - `parseDot('2423')` returns `{ week: 24, year: 2023 }`.
  - `parseDot` returns null for `'5423'` (week > 53), `'0023'`, `'24A3'`, `'242'` and `''`, and for a DOT in the future relative to `now`.
  - `tyreAgeYears({week:1,year:2020}, new Date('2026-01-10'))` is about 6 (ISO week Monday based).
  - `tyreFlags({ dot:'0120', tread:'1.2', sidewall:'DAMAGED' }, { now, maxAgeYears:5, replaceMm:3 })` returns `['AGE','LEGAL','SIDEWALL']`.
  - A tread of `'2.5'` returns `['REPLACE_SOON']`. A tread of `'3'` returns `[]`.
  - Blank or non-numeric tread or DOT produces no flags (the sign gate handles format).
  - `ROAD_WHEELS = ['FL','FR','RL','RR']`, `ALL_WHEELS = [...ROAD_WHEELS,'SP']`, `WHEEL_LABEL` exists.
- [ ] **Step 2: Run** `npx vitest run src/lib/preopen/tyres.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** The functions are pure and take `now` as a parameter (no `Date.now()` inside). Parse with `Number(value.trim())` and treat `NaN` as absent. The flag order is AGE, LEGAL, REPLACE_SOON, SIDEWALL. LEGAL and REPLACE_SOON are mutually exclusive. Use `LEGAL_TREAD_MM` from `types.ts`.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/preopen/tyres.ts src/lib/preopen/tyres.test.ts
git commit -m "feat(preopen): tyre DOT parsing and auto-flags"
```

---

### Task 1.15: Action derivation (pure)

**Files:**
- Create: `src/lib/preopen/derive.ts`
- Test: `src/lib/preopen/derive.test.ts`

- [ ] **Step 1: Write the failing test.** Use fixtures built from `PREOPEN_TEMPLATE` keys.
  - **Bodywork marks.** Two NEW marks on the same panel (resolved with `panelForLabel(diagramType, zone, view)` from `src/lib/damageBilling/panels.ts`) become one action:
    - `{ category:'BODYWORK', fieldRef:'mark:panel:<panelId>', label:'<Panel label> — 2 marks (scratch, dent)', markIds:[a,b] }`.
    - A COARSE mark becomes `mark:coarse`.
    - Non-panel zones become `mark:zone:<view>:<zoneId>`.
    - PRE_EXISTING and RESOLVED marks are ignored.
  - **Form fields.**
    - `bodywork.touchUp=YES` → `field:bodywork.touchUp`.
    - Each interior field `NEEDS_*` → INTERIOR (label includes the answer).
    - Each tyre flag → TYRES `tyre:FL:AGE` and so on (`tyreFlags` with the settings passed in).
    - `MISSING` kit → KIT.
    - `FAULT` → ELECTRICAL.
    - `warningLights=ON` → ELECTRICAL, with the detail in the label.
    - `fluidLeak` or `engineNoise` `SEEN` → OBSERVATION, with the detail.
    - Each non-blank `action-items.itemN` → OTHER `item:N`, label trimmed to `LABEL_MAX`.
  - **Order and limits.**
    - `sort` is sequential in category order BODYWORK, INTERIOR, TYRES, KIT, ELECTRICAL, OBSERVATION, OTHER.
    - All `fieldRef`s are unique and ≤ `FIELD_REF_MAX`.
    - An empty, all-OK form with no marks gives `[]`.
  - **Determinism.** The same input gives a deep-equal output.
- [ ] **Step 2: Run** `npx vitest run src/lib/preopen/derive.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
```ts
export interface DeriveMark { id: string; view: DiagramView; zone: string | null; damageType: string; status: string }
export interface DeriveInput {
  formData: VoucherFormData; diagramType: DiagramType; marks: readonly DeriveMark[]; now: Date;
  settings: { tyreMaxAgeYears: number; treadReplaceMm: number };
}
export interface DerivedAction { fieldRef: string; category: ActionCategory; label: string; markIds: string[]; sort: number }
export function deriveActions(input: DeriveInput): DerivedAction[]
```
  Split it into small helpers (`markActions`, `fieldActions`, `tyreActions`, `itemActions`), each under 50 lines. Read values through `voucherFieldValueKey(section, field)` and the `.detail` suffix. The grouping pattern is `bucketMarks` in `src/lib/damageBilling/engine.ts`.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/preopen/derive.ts src/lib/preopen/derive.test.ts
git commit -m "feat(preopen): derive prep actions from Stage 1"
```

---

### Task 1.16: Lifecycle rules (pure)

**Files:**
- Create: `src/lib/preopen/lifecycle.ts`
- Test: `src/lib/preopen/lifecycle.test.ts`

- [ ] **Step 1: Write the failing test.**
  - **`ACTION_TRANSITIONS`:**
    - OPEN → IN_PROGRESS | DONE | WAIVED
    - IN_PROGRESS → OPEN | DONE | WAIVED
    - DONE → OPEN (re-open)
    - WAIVED → OPEN
    - `canMoveAction(from, to)`
  - **`statusAfterActions(current, actions)`:**
    - A terminal status (QC_PASSED, LAPSED, CONSUMED) is returned unchanged.
    - Otherwise: any OPEN or IN_PROGRESS action gives IN_PREP; none gives READY_FOR_QC (including zero actions).
  - **`initialStatus(actionCount)`:** 0 gives READY_FOR_QC, otherwise SUBMITTED.
  - **`actionsEditable(status)`:** true for SUBMITTED, IN_PREP, READY_FOR_QC and QC_FAILED; false for the terminal statuses.
  - **`qcSignState(status, actions)`:**
    - `{ ok:false, reason:'Not ready for QC' }` unless READY_FOR_QC;
    - `{ ok:false, reason:'n actions not verified' }` while any DONE/WAIVED action lacks `verifiedAt`;
    - otherwise `{ ok:true }`.
  - **`isConsumable(check)`:** status QC_PASSED and `consumedAt == null` and `lapsedAt == null`.
- [ ] **Step 2: Run** `npx vitest run src/lib/preopen/lifecycle.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use pure functions and `Record<…>` tables, and return new arrays and objects.
- [ ] **Step 4: Run** the test again. Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/lib/preopen/lifecycle.ts src/lib/preopen/lifecycle.test.ts
git commit -m "feat(preopen): check and action lifecycle rules"
```

---

### Task 1.17: Transaction and error plumbing

**Files:**
- Create: `src/server/preopen/errors.ts`
- Create: `src/server/preopen/txn.ts`
- Test: `src/server/preopen/txn.test.ts`

- [ ] **Step 1: Write the failing test.**
  - `inPreopenTransaction(work, label)`:
    - commits on success;
    - rolls back and rethrows on error;
    - maps errors 1205 and 1222 to `PreopenError('BUSY')` with status 503;
    - logs a rollback failure without masking the original error.
  - `isUniqueViolation` covers 2601 and 2627; `isCheckViolation` covers 547.
  - `PreopenError` maps its codes to statuses: `NOT_READY` 404, `NOT_FOUND` 404, `INVALID` 400, `CONFLICT` 409, `BAD_STATUS` 409, `WORKSHOP_ACTIVE` 409, `NOT_ON_REGISTER` 409, `SEQUENCE_EXHAUSTED` 409, `BUSY` 503.
  - `conflict()` reads "Someone else changed this pre-open check — reload it and try again".
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Copy `src/server/damageBilling/txn.ts` (`Exec`, `txExec`, `errorNumber`, `isLockContention`, …).
  - Use the `inAccidentTransaction` signature from `src/server/accidents/txn.ts`, which gets `getPool()` itself.
  - Add `requirePreopenSchema()`, which throws `NOT_READY` unless `hasPreopenQcSchema(await getReadPool())`.
  - Copy `src/server/damageBilling/errors.ts` for `PreopenError` and `conflict`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/errors.ts src/server/preopen/txn.ts src/server/preopen/txn.test.ts
git commit -m "feat(preopen): transaction and error plumbing"
```

---

### Task 1.18: Ref allocator

**Files:**
- Create: `src/server/preopen/refNo.ts`
- Test: `src/server/preopen/refNo.test.ts`
- Test: `src/server/preopen/refNo.concurrency.test.ts`

- [ ] **Step 1: Write the failing tests.**
  - `allocatePreopenRef(exec)` runs the MERGE against `fc_preopen_check_counters WITH (UPDLOCK, HOLDLOCK)` and returns `POC-2026-00001`.
  - A CHECK violation (547) maps to `PreopenError('SEQUENCE_EXHAUSTED')`.
  - An empty recordset throws.
  - Concurrency: copy `src/server/accidents/incidentNo.concurrency.test.ts` (the fake Tx/Request models the row lock) and assert the numbers are unique and gapless under rollbacks.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Copy `src/server/damageBilling/refNo.ts` and format with `formatPreopenRef` from `src/lib/preopen/refNo.ts`. Always call it with the caller's transaction `Exec`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/refNo.ts src/server/preopen/refNo.test.ts src/server/preopen/refNo.concurrency.test.ts
git commit -m "feat(preopen): gapless POC ref allocator"
```

---

### Task 1.19: Event writer and reader

**Files:**
- Create: `src/server/preopen/events.ts`
- Test: `src/server/preopen/events.test.ts`

- [ ] **Step 1: Write the failing test.**
  - `recordPreopenEvent(exec, { checkId: string|null, plate, kind, from?, to?, note? }, actor)`:
    - binds `sql.NVarChar(100)` / `VarChar(20)` / `NVarChar(200)` / `NVarChar(1000)` / `Int`;
    - clips from/to to 200 and note to 1000 (it never throws on long input);
    - normalises the plate with `normalizePlate`;
    - stores the actor's `userId` or `mobileUserId`.
  - `listPreopenEvents(checkId)`:
    - uses the read pool;
    - joins `users` and `mobile_users` for `actor_name = COALESCE(NULLIF(u.full_name,''), NULLIF(mu.full_name,''), mu.email)`;
    - orders by `at, id`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Copy `src/server/accidents/events.ts` (`recordEvent` / `listEvents`). Export `PreopenActor` as `{ userId?: number | null; mobileUserId?: string | null }`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit**
```bash
git add src/server/preopen/events.ts src/server/preopen/events.test.ts
git commit -m "feat(preopen): event trail writer and reader"
```

---

**M1 exit:** `npm run lint`, `npx tsc --noEmit`, `npm test`, `npx vitest run tests/design/dark-mode-guards.test.ts`, `npx react-doctor` (100).
