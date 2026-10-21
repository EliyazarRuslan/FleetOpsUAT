/**
 * Access Control v2 seed — writes every fc_field_permissions row the v2 engine
 * needs, then (last) flips the policy marker that turns deny-by-default on.
 *
 * Three passes, in order; later passes overwrite earlier ones for the same
 * (role, module, field_name):
 *
 *   a. LEGACY MIRROR — reproduces each existing built-in role's pre-v2
 *      effective access as explicit rows, so flipping to v2 changes nothing
 *      for them: module view/create from the old nav-config `roles:` arrays,
 *      sensitive-action grants from the old `requireRole([...])` arrays, and
 *      all catalog fields for modules whose PATCH routes had no field filter.
 *   b. GBCR PRESETS — the role template from docs/access-control-redesign.md
 *      (manager view-only, cce/asset/traffic_controller fleet-side full,
 *      admin_team finance-side full, ccr/srt mobile-only hard deny).
 *   c. POLICY MARKER — ('__system__','__policy__','v2') = 1. THE FLIP.
 *
 * Idempotent: every row is a MERGE upsert, and the desired row set is computed
 * in memory first (so re-runs converge and duplicate keys can't collide inside
 * a MERGE batch). Existing rows not named here are left untouched — notably the
 * field grants seeded by scripts/seed-cce-*.ts.
 *
 * Flags:
 *   --no-flip    run passes a+b, skip the policy marker (stage grants, flip later)
 *   --rollback   delete ONLY the marker row (back to legacy defaults), nothing else
 *   --dry-run    compute + summarise, write nothing
 *
 * Run (after sign-off): npx tsx scripts/seed-access-control-v2.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool, sql } from '../src/lib/db';
import {
  ACCESS_MODULES,
  actionFieldName,
  ACTION_PREFIX,
  MODULE_READ_FIELD,
  MODULE_CREATE_FIELD,
  POLICY_ROLE,
  POLICY_MODULE,
  POLICY_V2_FIELD,
} from '../src/lib/accessCatalog';

// ---------------------------------------------------------------------------
// Pass (a) inputs — frozen snapshots of the pre-v2 authorization state.
// These are deliberately copied, not imported: nav-config.ts loses its
// `roles:` arrays in v2 and the requireRole arrays are being deleted from the
// routes, so importing them would make the mirror evaporate.
// ---------------------------------------------------------------------------

/** Built-in roles that get the legacy mirror. Excludes super_admin (bypasses
 *  everything), the three new roles and the two mobile-only roles — all of
 *  those are driven by presets in pass (b) instead. */
const MIRROR_ROLES = [
  'branch_manager', 'customer_service', 'rental_officer', 'inspector', 'driver',
  'finance', 'recovery_team', 'traffic_controller', 'workshop_staff',
  'wash_vendor', 'cce', 'sales_exec',
];

/** nav-config.ts `roles:` arrays as of commit 2d70861. `null` = the item had
 *  no roles array, i.e. every logged-in role could see it. */
const LEGACY_NAV_ROLES: Record<string, string[] | null> = {
  '/command-center': null,
  '/fleet': null,
  '/customers': null,
  '/replacements': ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'],
  '/accidents': ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce'],
  '/call-intakes': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  '/my-approvals': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  '/recoveries': ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'recovery_team'],
  '/workshop': ['super_admin', 'branch_manager', 'rental_officer', 'workshop_staff', 'inspector'],
  '/job-completed': ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'traffic_controller', 'cce'],
  '/repair-completed': ['super_admin', 'branch_manager', 'rental_officer', 'workshop_staff', 'inspector'],
  '/wash-jobs': ['super_admin', 'branch_manager', 'rental_officer', 'wash_vendor', 'inspector'],
  '/traffic': ['super_admin', 'branch_manager', 'rental_officer', 'traffic_controller'],
  '/open-rentals': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'],
  '/close-rentals': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'],
  '/vouchers': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'recovery_team', 'finance'],
  '/customer-charges': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  '/customer-bills': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  '/quotations': ['super_admin', 'branch_manager', 'customer_service', 'finance'],
  '/incentives': ['super_admin', 'branch_manager', 'finance', 'cce'],
  '/dashboards': ['super_admin', 'branch_manager', 'finance', 'traffic_controller', 'workshop_staff', 'rental_officer', 'inspector', 'recovery_team'],
  '/analytics': ['super_admin', 'branch_manager', 'finance'],
  '/utilization': ['super_admin', 'branch_manager', 'finance'],
  '/ai': ['super_admin', 'branch_manager'],
  '/data-load': ['super_admin'],
  '/settings': ['super_admin'],
};

/**
 * Module view/create lists that must NOT come from the sidebar item, keyed by
 * module. Takes precedence over LEGACY_NAV_ROLES.
 *
 * - The four dashboards tabs shared one `/dashboards` sidebar entry but each
 *   had its own, narrower role array (DashboardsShell + the dashboards/*
 *   route guards). Mirroring the shared nav list would widen them.
 * - `self-collect` never had a sidebar entry at all; its access came from
 *   SELF_COLLECT_ROLES on jobs/[id]/self-collect/{ready,picked}. Without this
 *   the module would land super_admin-only after the flip.
 * - `reports` was added after the LEGACY_NAV_ROLES snapshot was frozen, so the
 *   nav pass can't see it. Its list mirrors the roles the new sidebar item
 *   ships with.
 */
const MODULE_VIEW_OVERRIDES: Record<string, string[]> = {
  // Management Dashboard (2026-09-04) — one module per tab.
  'mgmt-dash-jobs': ['super_admin', 'branch_manager', 'finance'],
  'mgmt-dash-cce': ['super_admin', 'branch_manager', 'finance'],
  'mgmt-dash-incentives': ['super_admin', 'branch_manager', 'finance'],
  'mgmt-dash-crew': ['super_admin', 'branch_manager', 'finance'],
  'self-collect': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  reports: ['super_admin', 'branch_manager', 'finance'],
};

/**
 * Sensitive actions that DID have a pre-v2 `requireRole([...])` / inline role
 * array — mirrored verbatim from that array (scan-api §3/§4).
 */
const PRE_V2_ACTION_ROLES: Record<string, string[]> = {
  // BILL_ROLES / FINANCE_ROLES (customer-bills/**)
  'customer-bills::add-lines': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  'customer-bills::submit': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  'customer-bills::mark-billed': ['super_admin', 'branch_manager', 'finance'],
  'customer-bills::mark-paid': ['super_admin', 'branch_manager', 'finance'],
  // CRUD_ROLES / WAIVE_ROLES (customer-charges/**, customer-claims/**)
  'customer-charges::send': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  'customer-charges::mark-paid': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  'customer-charges::dispute': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  'customer-charges::waive': ['super_admin', 'branch_manager', 'finance'],
  'customer-charges::claim-approve': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  'customer-charges::claim-reject': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  'customer-charges::claim-promote': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  // MUTATE_ROLES (incentive-ledger/[id]/{approve,reject,paid})
  'incentives::ledger-approve': ['super_admin', 'branch_manager', 'finance'],
  'incentives::ledger-reject': ['super_admin', 'branch_manager', 'finance'],
  'incentives::ledger-paid': ['super_admin', 'branch_manager', 'finance'],
  // LEGACY_DECIDER_ROLES (workshop/quotations/[qid]/{approve,reject})
  'workshop::decide-quotation': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  // CCE_SIDE_ROLES (call-intakes/[id]/{close,route-to-downstream})
  'call-intakes::route-downstream': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  'call-intakes::close': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  // CCE_ROLES (cce-followups/[id]/cancel — plus owner-or-ELEVATED at runtime)
  'cce-followups::cancel': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  // TOW_WRITE_ROLES (breakdowns/[id]/tow-dispatch, tow-dispatches/[id])
  'recoveries::tow-dispatch': ['super_admin', 'branch_manager', 'recovery_team'],
  // accidents ROLES
  'accidents::mark-repair-done': ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce'],
  'accidents::mark-billed': ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce'],
  'accidents::close-mx': ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce'],
  'accidents::reopen': ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce'],
  // inspections ALLOWED_ROLES
  'inspections::submit': ['super_admin', 'branch_manager', 'rental_officer', 'inspector'],
  // lta-inspections WRITE_ROLES
  'lta-inspections::delete-document': ['super_admin', 'branch_manager', 'rental_officer', 'inspector', 'workshop_staff', 'cce', 'customer_service'],
  // ACCEPT_ROLES / EXCHANGE_ROLES (jobs/[id]/open-rental/accept, rentals/exchange)
  'open-rentals::accept': ['super_admin', 'branch_manager', 'customer_service', 'sales_exec'],
  'open-rentals::exchange': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  // literal 4-role arrays
  'detailing::approve-reopen': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  // detailing PATCH past-cutoff override — legacyRoles ['cce']
  'detailing::promote-past-cutoff': ['super_admin', 'cce'],
  'vehicle-availability::move': ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'],
  'quotations::portal-link': ['super_admin', 'branch_manager', 'customer_service', 'cce'],
  // export/[type] TYPE_ROLES (bookings)
  'bookings::activate': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  'bookings::cancel': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
};

/**
 * Sensitive actions that were **login-only** pre-v2 (part of the 61 ungated
 * mutations the scan found — nothing to mirror). Granting "everyone" would
 * defeat the redesign, so each list narrows to the roles that actually work
 * that surface, taken from the module's old nav / export role list.
 *
 * REVIEW THESE AT SIGN-OFF: they are the only entries in this script that
 * tighten access rather than preserve it.
 */
const UNGATED_ACTION_ROLES: Record<string, string[]> = {
  // fleet/[id]/status → changeVehicleStatus() dual-master cascade; override
  // and vehicle-return kept to management only (fleet POST was [sa, bm]).
  'fleet-listing::status-change': ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce', 'traffic_controller'],
  'fleet-listing::override': ['super_admin', 'branch_manager'],
  'fleet-listing::vehicle-return': ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce'],
  // fleet/[id]/servicing — CCE corrects Last Servicing on the Fleet row (2026-10)
  'fleet-listing::correct-servicing': ['super_admin', 'branch_manager', 'cce', 'manager'],
  // fleet/replacements/unassign, vehicle-availability/* — /replacements nav list
  'vehicle-availability::unassign-replacement': ['super_admin', 'branch_manager', 'rental_officer', 'customer_service'],
  // detailing/[id]/dispatch + detailing/failed-accident — command-center export list
  'detailing::dispatch': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'traffic_controller'],
  'detailing::failed-accident': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'traffic_controller'],
  // breakdowns/[id]/dispatch + close — /recoveries nav list
  'recoveries::dispatch': ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'recovery_team'],
  'recoveries::close-case': ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'recovery_team'],
  // workshop/[id]/quotations POST — /workshop nav list
  'workshop::submit-quotation': ['super_admin', 'branch_manager', 'rental_officer', 'workshop_staff', 'inspector'],
  // rentals/check-out, rentals/check-in — open/close-rentals nav lists
  'open-rentals::check-out': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'],
  'close-rentals::check-in': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'],
  // vouchers/** — union of ALWAYS_ALLOWED, RECOVERY_ROLES and EXCHANGE_ROLES
  'vouchers::issue': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'recovery_team'],
  'vouchers::send': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'recovery_team'],
  'vouchers::redeem': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'recovery_team'],
  'vouchers::void': ['super_admin', 'branch_manager', 'recovery_team'],
  // breakdown-roster (2026-09) — roster edits gate No. 1 SRT; rates are payroll
  'breakdown-roster::edit': ['super_admin', 'branch_manager', 'cce'],
  'breakdown-roster::generate': ['super_admin', 'branch_manager', 'cce'],
  'breakdown-roster::adjust': ['super_admin', 'branch_manager', 'cce'],
  'breakdown-roster::manage-rates': ['super_admin', 'branch_manager'],
  // quotations/[id]/{approve,reject} — LEGACY_DECIDER_ROLES ∪ /quotations nav
  'quotations::approve': ['super_admin', 'branch_manager', 'customer_service', 'cce', 'finance'],
  'quotations::reject': ['super_admin', 'branch_manager', 'customer_service', 'cce', 'finance'],
  // incentives CCR/SRT claim decisions — /incentives nav list
  'incentives::ccr-approve': ['super_admin', 'branch_manager', 'finance', 'cce'],
  'incentives::ccr-reject': ['super_admin', 'branch_manager', 'finance', 'cce'],
  'incentives::ccr-amend': ['super_admin', 'branch_manager', 'cce'],
  'incentives::srt-approve': ['super_admin', 'branch_manager', 'finance', 'cce'],
  'incentives::srt-reject': ['super_admin', 'branch_manager', 'finance', 'cce'],
};

/**
 * Modules whose PATCH routes had **no field filter** pre-v2 — any role past
 * the route's requireRole gate could write any accepted key. Those roles get
 * every catalog field of the module (plus view + create, without which the
 * grants are unreachable) so v2 field filtering doesn't silently break them.
 */
const FULL_WRITE_ROLES: Record<string, string[]> = {
  workshop: ['super_admin', 'branch_manager', 'rental_officer', 'workshop_staff', 'inspector', 'cce', 'customer_service'],
  'wash-jobs': ['super_admin', 'branch_manager', 'rental_officer', 'wash_vendor', 'inspector'],
  bookings: ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  'call-intakes': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  'cce-followups': ['super_admin', 'branch_manager', 'cce', 'customer_service'],
  recoveries: ['super_admin', 'branch_manager', 'customer_service', 'rental_officer', 'recovery_team'],
  quotations: ['super_admin', 'branch_manager', 'customer_service', 'finance'],
  'customer-charges': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  'customer-bills': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'finance'],
  vouchers: ['super_admin', 'branch_manager', 'cce', 'customer_service', 'recovery_team', 'finance'],
  'open-rentals': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'],
  'close-rentals': ['super_admin', 'branch_manager', 'cce', 'customer_service', 'sales_exec'],
  inspections: ['super_admin', 'branch_manager', 'rental_officer', 'inspector'],
  traffic: ['super_admin', 'branch_manager', 'rental_officer', 'traffic_controller'],
  'lta-inspections': ['super_admin', 'branch_manager', 'rental_officer', 'inspector', 'workshop_staff', 'cce', 'customer_service'],
};

// ---------------------------------------------------------------------------
// Pass (b) inputs — GBCR presets (docs/access-control-redesign.md §Roles).
// ---------------------------------------------------------------------------

/** Fleet page tabs — one module each, all sharing navHref '/fleet'. */
const FLEET_TAB_MODULES = [
  'fleet-listing', 'lta', 'vep', 'my-vep', 'obu', 'car-track', 'avp',
  'recalls', 'cce-assignment', 'fmp', 'vehicle-keys', 'accidents',
];

/** Managers see the reporting surfaces and the command centre, read-only. */
const MANAGER_VIEW_MODULES = [
  'mgmt-dash-jobs', 'mgmt-dash-cce', 'mgmt-dash-incentives', 'mgmt-dash-crew',
  'analytics', 'utilization', 'detailing', 'reports',
];

// 'vehicle-history' is not a /fleet tab (it has its own nav route), so it sits
// here rather than in FLEET_TAB_MODULES — it still reaches cce, asset and
// traffic_controller through ASSET_FULL_MODULES below.
// 'vehicle-checks' follows 'vehicle-history' (condition entries surface in both).
const CCE_FULL_MODULES = ['detailing', 'vehicle-history', 'vehicle-checks', ...FLEET_TAB_MODULES];
const ASSET_FULL_MODULES = [...CCE_FULL_MODULES, 'vehicle-availability'];

interface Preset {
  role: string;
  /** '__module__' = 1 only. */
  viewOnly?: string[];
  /** view + create + every field + every action (incl. sensitive). */
  full?: string[];
  /** Individual `module::action` grants on top of viewOnly — for a read-only
   *  role that still needs one button (e.g. downloading a report). */
  actions?: string[];
  /** explicit '__module__' = 0 on every catalog module. */
  denyAll?: boolean;
}

const PRESETS: Preset[] = [
  { role: 'manager', viewOnly: MANAGER_VIEW_MODULES, actions: ['reports::export'] },
  { role: 'cce', full: CCE_FULL_MODULES },
  { role: 'asset', full: ASSET_FULL_MODULES },
  { role: 'traffic_controller', full: ASSET_FULL_MODULES },
  { role: 'admin_team', full: ['incentives', 'quotations'] },
  // Mobile-only roles: the nav/API already excludes them, but an explicit
  // deny survives any future default change.
  { role: 'ccr', denyAll: true },
  { role: 'srt', denyAll: true },
];

// ---------------------------------------------------------------------------
// Row accumulator. Building the full desired set in memory before writing
// keeps the script idempotent, lets later passes override earlier ones, and
// guarantees no duplicate key inside a MERGE batch (which SQL Server rejects).
// ---------------------------------------------------------------------------

interface Row { role: string; module: string; field: string; canEdit: boolean }

const rows = new Map<string, Row>();

function put(role: string, module: string, field: string, canEdit = true): void {
  rows.set(`${role}::${module}::${field}`, { role, module, field, canEdit });
}

function grantFull(role: string, module: string): void {
  const cat = ACCESS_MODULES.find((m) => m.module === module);
  if (!cat) throw new Error(`Unknown module '${module}' — not in ACCESS_MODULES`);
  put(role, module, MODULE_READ_FIELD);
  put(role, module, MODULE_CREATE_FIELD);
  for (const f of cat.fields) put(role, module, f.key);
  for (const a of cat.actions) put(role, module, actionFieldName(a.key));
}

// --- pass (a) --------------------------------------------------------------

function buildLegacyMirror(): void {
  // Module view + create from the old nav-config role arrays (or the
  // per-module override where the sidebar entry was not the real gate).
  for (const mod of ACCESS_MODULES) {
    const override = MODULE_VIEW_OVERRIDES[mod.module];
    const navRoles = override ?? (mod.navHref ? LEGACY_NAV_ROLES[mod.navHref] : undefined);
    if (navRoles === undefined) continue; // no pre-v2 sidebar item and no override
    for (const role of MIRROR_ROLES) {
      if (navRoles !== null && !navRoles.includes(role)) continue;
      put(role, mod.module, MODULE_READ_FIELD);
      put(role, mod.module, MODULE_CREATE_FIELD);
    }
  }

  // Sensitive-action grants from the old requireRole arrays.
  for (const table of [PRE_V2_ACTION_ROLES, UNGATED_ACTION_ROLES]) {
    for (const [key, roles] of Object.entries(table)) {
      const [module, actionKey] = key.split('::');
      const cat = ACCESS_MODULES.find((m) => m.module === module);
      if (!cat) throw new Error(`Action map references unknown module '${module}'`);
      if (!cat.actions.some((a) => a.key === actionKey)) {
        throw new Error(`Action map references unknown action '${key}'`);
      }
      for (const role of roles) {
        if (role === 'super_admin') continue; // bypasses; no row needed
        put(role, module, actionFieldName(actionKey));
      }
    }
  }

  // Every catalog field for roles that had unfiltered PATCH access, plus the
  // view/create the grants depend on (several of these modules never had a
  // sidebar item, so the nav pass above skipped them).
  for (const [module, roles] of Object.entries(FULL_WRITE_ROLES)) {
    const cat = ACCESS_MODULES.find((m) => m.module === module);
    if (!cat) throw new Error(`FULL_WRITE_ROLES references unknown module '${module}'`);
    for (const role of roles) {
      if (role === 'super_admin') continue;
      put(role, module, MODULE_READ_FIELD);
      put(role, module, MODULE_CREATE_FIELD);
      for (const f of cat.fields) put(role, module, f.key);
    }
  }
}

// --- pass (b) --------------------------------------------------------------

function buildPresets(): void {
  for (const preset of PRESETS) {
    for (const mod of preset.viewOnly ?? []) {
      if (!ACCESS_MODULES.some((m) => m.module === mod)) {
        throw new Error(`Preset '${preset.role}' references unknown module '${mod}'`);
      }
      put(preset.role, mod, MODULE_READ_FIELD);
    }
    for (const mod of preset.full ?? []) grantFull(preset.role, mod);
    for (const entry of preset.actions ?? []) {
      const [module, actionKey] = entry.split('::');
      const cat = ACCESS_MODULES.find((m) => m.module === module);
      if (!cat) throw new Error(`Preset '${preset.role}' references unknown module '${module}'`);
      if (!cat.actions.some((a) => a.key === actionKey)) {
        throw new Error(`Preset '${preset.role}' references unknown action '${entry}'`);
      }
      put(preset.role, module, actionFieldName(actionKey));
    }
    if (preset.denyAll) {
      for (const mod of ACCESS_MODULES) put(preset.role, mod.module, MODULE_READ_FIELD, false);
    }
  }
}

// --- coverage check --------------------------------------------------------

/** Sensitive actions nobody can perform after the flip except super_admin.
 *  Not fatal (an admin can grant them in Settings → Access Control), but the
 *  operator should see the list before flipping. */
function unmappedSensitiveActions(): string[] {
  const out: string[] = [];
  for (const mod of ACCESS_MODULES) {
    for (const action of mod.actions) {
      if (!action.sensitive) continue;
      const field = actionFieldName(action.key);
      const granted = [...rows.values()].some(
        (r) => r.module === mod.module && r.field === field && r.canEdit,
      );
      if (!granted) out.push(`${mod.module}::${action.key}`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

const BATCH_SIZE = 200;

async function ensureTable(pool: sql.ConnectionPool): Promise<void> {
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name = 'fc_field_permissions' AND xtype = 'U')
    BEGIN
      CREATE TABLE fc_field_permissions (
        role VARCHAR(30) NOT NULL,
        module VARCHAR(50) NOT NULL,
        field_name VARCHAR(100) NOT NULL,
        can_edit BIT NOT NULL DEFAULT 0,
        CONSTRAINT PK_fc_field_permissions PRIMARY KEY (role, module, field_name)
      );
    END
  `);
}

async function upsertBatch(pool: sql.ConnectionPool, batch: Row[]): Promise<void> {
  const request = pool.request();
  const tuples: string[] = [];
  batch.forEach((row, i) => {
    request.input(`r${i}`, sql.VarChar(30), row.role);
    request.input(`m${i}`, sql.VarChar(50), row.module);
    request.input(`f${i}`, sql.VarChar(100), row.field);
    request.input(`c${i}`, sql.Bit, row.canEdit);
    tuples.push(`(@r${i}, @m${i}, @f${i}, @c${i})`);
  });
  // Parameter names come from the loop counter only — no interpolated values.
  await request.query(`
    MERGE fc_field_permissions AS t
    USING (VALUES ${tuples.join(', ')}) AS s (role, module, field_name, can_edit)
      ON t.role = s.role AND t.module = s.module AND t.field_name = s.field_name
    WHEN MATCHED THEN UPDATE SET can_edit = s.can_edit
    WHEN NOT MATCHED THEN INSERT (role, module, field_name, can_edit)
      VALUES (s.role, s.module, s.field_name, s.can_edit);
  `);
}

async function writeMarker(pool: sql.ConnectionPool): Promise<void> {
  await upsertBatch(pool, [{
    role: POLICY_ROLE, module: POLICY_MODULE, field: POLICY_V2_FIELD, canEdit: true,
  }]);
}

async function deleteMarker(pool: sql.ConnectionPool): Promise<number> {
  const result = await pool.request()
    .input('role', sql.VarChar(30), POLICY_ROLE)
    .input('module', sql.VarChar(50), POLICY_MODULE)
    .input('field', sql.VarChar(100), POLICY_V2_FIELD)
    .query(`
      DELETE FROM fc_field_permissions
      WHERE role = @role AND module = @module AND field_name = @field
    `);
  return result.rowsAffected[0] ?? 0;
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

function printSummary(): void {
  const byRole = new Map<string, { view: number; create: number; fields: number; actions: number; denies: number }>();
  for (const row of rows.values()) {
    const s = byRole.get(row.role)
      ?? { view: 0, create: 0, fields: 0, actions: 0, denies: 0 };
    if (!row.canEdit) s.denies++;
    else if (row.field === MODULE_READ_FIELD) s.view++;
    else if (row.field === MODULE_CREATE_FIELD) s.create++;
    else if (row.field.startsWith(ACTION_PREFIX)) s.actions++;
    else s.fields++;
    byRole.set(row.role, s);
  }

  console.log('\nrows by role (view / create / fields / actions / denies):');
  for (const role of [...byRole.keys()].sort()) {
    const s = byRole.get(role)!;
    const total = s.view + s.create + s.fields + s.actions + s.denies;
    console.log(
      `  ${role.padEnd(20)} ${String(s.view).padStart(4)} ${String(s.create).padStart(7)}` +
      ` ${String(s.fields).padStart(8)} ${String(s.actions).padStart(8)}` +
      ` ${String(s.denies).padStart(8)}   (${total} rows)`,
    );
  }
  console.log(`  ${'TOTAL'.padEnd(20)} ${rows.size} rows`);
}

// ---------------------------------------------------------------------------

async function main() {
  const argv = process.argv.slice(2);
  const noFlip = argv.includes('--no-flip');
  const rollback = argv.includes('--rollback');
  const dryRun = argv.includes('--dry-run');

  if (rollback) {
    const pool = await getPool();
    await ensureTable(pool);
    const deleted = await deleteMarker(pool);
    console.log(deleted > 0
      ? '✓ policy marker deleted — engine back to LEGACY defaults (grant rows kept).'
      : '• policy marker not present — already on legacy defaults.');
    console.log('Permission cache refreshes within 60s; no restart needed.');
    process.exit(0);
  }

  buildLegacyMirror();
  buildPresets();

  const unmapped = unmappedSensitiveActions();
  if (unmapped.length > 0) {
    console.log('! sensitive actions with no grant (super_admin only after the flip):');
    for (const key of unmapped) console.log(`    ${key}`);
  }

  printSummary();

  if (dryRun) {
    console.log('\n--dry-run — nothing written, no DB connection opened.');
    process.exit(0);
  }

  const pool = await getPool();
  await ensureTable(pool);

  const all = [...rows.values()];
  let written = 0;
  for (let i = 0; i < all.length; i += BATCH_SIZE) {
    const batch = all.slice(i, i + BATCH_SIZE);
    await upsertBatch(pool, batch);
    written += batch.length;
    console.log(`  upserted ${written}/${all.length}`);
  }

  if (noFlip) {
    console.log('\n✓ grants written. --no-flip: policy marker NOT set, engine stays on');
    console.log('  legacy defaults. Re-run without --no-flip to flip to v2.');
  } else {
    await writeMarker(pool);
    console.log('\n✓ grants written and policy marker set — Access Control v2 is LIVE.');
    console.log('  Rollback: npx tsx scripts/seed-access-control-v2.ts --rollback');
  }
  console.log('Permission cache refreshes within 60s; no restart needed.');
  process.exit(0);
}

main().catch((e) => {
  console.error('seed failed:', e);
  process.exit(1);
});
