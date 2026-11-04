# FleetOps Access Control v2 — Design

Date: 2026-07-29. Basis: full-repo authorization scan (227 web API routes, 32 UI surfaces,
~230 actions, 151 catalogued fields). Raw inventories: session scratchpad `scan-api.md`,
`scan-ui.md`.

## Problem

Four disconnected permission layers today:

| Layer | Mechanism | Coverage |
|---|---|---|
| Route guard | hardcoded `ROLE_PROTECTED_PATHS` in `src/proxy.ts` | 7 routes |
| Nav | hardcoded `roles:` arrays in `nav-config.ts` ∪ `nav_access` (additive only) | 26 items |
| Field edit | `fc_field_permissions` (deny-by-default) | 12 modules / 151 fields / 8 call sites |
| API roles | 103 files with hardcoded `requireRole([...])` arrays | inconsistent |

Consequences found by the scan:

- 61 mutation endpoints with **no role gate** (incl. `fleet/[id]/status` → protected
  dual-master cascade, all rental transitions, `quotations/[id]/approve`, money fields).
- 3 AI endpoints + `runner/rates` with **no auth at all**.
- Custom roles can never satisfy `requireRole` — arrays are hardcoded `Role` literals.
- 17 routes check primary role only, ignoring multi-role users.
- No button/action-level permission concept at all.
- 28 accepted fields missing from the catalog (permanently super_admin-only).

## Model

**One source of truth: `fc_field_permissions` (role, module, field_name, can_edit).**
`nav_access` is retired (kept readable for rollback). Four permission kinds encoded in
`field_name`:

| Kind | field_name | Default (legacy mode) | Default (v2 mode) |
|---|---|---|---|
| View module | `__module__` | allow | **deny** |
| Create records | `__create__` | allow | deny (needs view) |
| Edit field | `<fieldKey>` | deny | deny |
| Click button / run action | `__action__:<key>` | allow-if-view | plain actions: allow-if-view · `sensitive` actions: **deny** |

**Policy mode marker**: row `('__system__','__policy__','v2')`. Absent → legacy defaults
(today's behaviour, nothing breaks). Present (written by the seed, run only after sign-off)
→ v2 deny-by-default. Code supports both; flip is one seeded row, rollback is deleting it.

**super_admin bypasses everything** (single check in the service, not 100 hand-listed arrays).
Multi-role = union across `rolesOf(user)` everywhere.

## Catalog v2 — `src/lib/accessCatalog.ts`

Registry of every module: `{ module, label, group, navHref?, fields[], actions[] }`.
Actions: `{ key, label, sensitive? }`. Sensitive = money/lifecycle/approval actions
(approve, reject, paid, billed, waive, void, promote, dispatch, status-change, import,
delete). Coverage target: **all 30+ modules** (adds workshop, quotations, vouchers,
customer-charges, customer-bills, incentives, call-intakes, cce-followups, recoveries,
inspections, lta-inspections, wash-jobs, traffic, bookings, open/close-rentals,
self-collect, job-completed, customers, dashboards, analytics, utilization, ai, exports…)
plus the 28 drifted fleet/accident fields and the missing `my-vep` / `vehicle-keys` modules.

Fleet tabs stay separate modules but share `navHref: '/fleet'` — nav shows Fleet when any
fleet-tab module is viewable.

## Server service — `src/server/accessControl.ts`

Wraps `fieldPermissions.ts` (kept for field filtering) and adds:

- `canViewModule / canCreateInModule` — mode-aware defaults.
- `canPerformAction(roles, module, actionKey)` — explicit grant > explicit deny >
  default (per table above).
- `requireModuleView(request, module)` / `requireModuleAction(request, module, action)` /
  `requireCreate(request, module)` — route-level helpers throwing `AuthError`, replacing
  hardcoded `requireRole` arrays. `requireRole(['super_admin'])` remains only for
  system/settings/import surfaces.

API sweep: every route from the inventory gets the matching helper; the 61 ungated
mutations get gated; the 3 unauthenticated AI routes get auth + view check; `audit` GET,
`workflow/delegates`, `quotations/[id]/approve`, `fleet/[id]/status` etc. get explicit
gates; the 17 primary-role-only checks move to `rolesOf` union.

## Nav + pages

- `nav-config.ts` drops hardcoded `roles:` — visibility comes from
  `GET /api/me/nav` = hrefs of modules where `canViewModule` (union across roles).
- Dashboard shell guard: client-side check of the same data blocks direct-URL rendering
  of non-granted modules (APIs enforce server-side regardless).
- `proxy.ts` keeps: auth, security headers, mobile-only bounce (adds nothing hardcoded
  beyond `/settings` + `/data-load` super_admin belt-and-braces).
- Management Dashboard tabs are modules (`mgmt-dash-jobs`, `mgmt-dash-cce`,
  `mgmt-dash-incentives`, `mgmt-dash-crew`) so custom roles can be granted tabs.
  (They replaced the `dashboards-*` sub-tab modules on 2026-09-04.)

## UI

- **Settings → Access Control**: one screen replacing Module Access + Read & Write
  Access. Role rail (built-in + custom, user counts, create/delete/hide) → per-role
  module cards: View / Create master toggles, field grid, action grid with sensitive
  badge, search, grant-all/revoke-all per module, **copy-from-role**, per-role summary
  chips. Preset button applies the GBCR role template below.
- **`useModulePermissions(module)`** client hook (extends `useEditableFields`) exposing
  `{ canView, canCreate, canEdit(field), canDo(action) }` from an extended
  `/api/me/permissions`. Wired into the main action surfaces (command center, fleet,
  replacements, accidents, workshop, finance approve/paid/waive buttons, exports) so
  denied buttons grey out with a tooltip instead of 403-ing after click.
- Fixes the 8 concrete missing-guard bugs from the scan (LOUST remarks, inspection
  signatures, accidents `action` bypass, KeysCard, WorkshopScopeEditor, …).

## Roles (GBCR target model)

| Spec name | Role key | Notes |
|---|---|---|
| System Admin | `super_admin` | label → "System Admin"; bypass |
| Managers | `manager` | **new** |
| CCE | `cce` | existing |
| Asset | `asset` | **new** |
| Traffic | `traffic_controller` | label → "Traffic" |
| CSR | `ccr` | label → "CSR"; mobile-only |
| SRT | `srt` | existing; mobile-only |
| Admin Team | `admin_team` | **new** |
| QC Lead | `qc_lead` | **new** (Phase 2E); signs pre-open QC (`pre-open` view + `preopen:qc-sign`, sensitive). Rick, Lucia. See `docs/ops/preopen-qc-rollout.md` |

Existing other roles (branch_manager, finance, …) keep working; seed mirrors their current
effective access so the v2 flip is behaviour-preserving for them.

### Preset grants (seeded, admin-adjustable afterwards)

| Role | View | Create/Edit/Actions |
|---|---|---|
| manager | dashboards, analytics, utilization, command-center | view-only |
| cce | command-center, fleet (all tabs) | full within those |
| asset | command-center, fleet, vehicle-availability | full within those |
| traffic_controller | command-center, fleet, vehicle-availability | full within those |
| ccr (CSR), srt | none (mobile app only) | — |
| admin_team | incentives, quotations | full within those |
| super_admin | everything | everything |

## Rollout

1. Code ships mode-aware — **zero behaviour change** until seed runs.
2. `scripts/migrate-add-roles-v7.ts` — extends users.role CHECK constraint with
   `manager`, `asset`, `admin_team` (idempotent). **Manual run after sign-off.**
3. `scripts/seed-access-control-v2.ts` — writes legacy-mirror grants for existing roles,
   the preset grants above, then the `__policy__ = v2` marker. **Manual run after
   sign-off.** Rollback: delete marker row.
4. Out of scope this pass: mobile-app internal per-role UI, runner token flows
   (unchanged), wiring every one of ~230 buttons client-side (server enforces all;
   client wiring covers the main surfaces first).
