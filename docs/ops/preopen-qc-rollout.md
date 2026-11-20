# Pre-open readiness & QC sign-off — rollout runbook

Branch `feat/preopen-qc` · spec `docs/superpowers/specs/2026-11-02-preopen-qc-design.md`
(Phase 2, Section E) · plan `docs/superpowers/plans/2026-11-04-preopen-qc/`. Written with M5
(hardening, 2026-11-05).

> **Nothing in this runbook runs against a live database without sign-off.** The migration, the
> permission seed, settings changes and the E2E run each need explicit sign-off from the owner for
> **each** environment (AGENTS.md → Migrations). None of them was run while the feature was built:
> the code was tested against a mocked pool only, and the DDL has never been executed anywhere.

## 1. What ships

- **Mobile Stage 1 (`/m`, Vehicle Vouchers)**: a new template **Pre-Open Check** (`pre-open-check`),
  offered only with the flag on and the schema present. Sections: bodywork (condition diagram and
  marks with photos, role `CHECKLIST`), a **required walk-around set** (8 shots), interior, a
  **tyre grid** (FL / FR / RL / RR / spare: DOT `WWYY`, tread mm, sidewall) with advisory flags
  (older than the age setting, below the legal 1.6 mm, below the "replace soon" setting, sidewall
  damaged), breakdown kit, operational and electrical items, and free-text **action items** with an
  optional photo. A **sign gate** keeps the bodywork signature closed until the walk-around set and
  the required answers are in (a shot still uploading keeps it closed). Offline drafts work as for any
  voucher. Issuing the voucher creates the check `POC-YYYY-NNNNN` (SUBMITTED) and its **derived
  actions** on the server; a replayed offline generate does not create a second check.
- **Web `/pre-open`** with three tabs:
  - **Prep**: Stage 1 read-only beside the action list. Actions go Open → In progress → Done (note
    required) or Waived (reason, `preopen:waive-action`). Manual actions can be added. When every
    action is Done or Waived the check moves to READY_FOR_QC (a check with no actions goes there
    straight away).
  - **QC**: the QC Lead verifies each action, or re-opens it with a note (back to IN_PREP).
  - **All**: every check, with its events.
- **Workshop dispatch**: one or more actions → a workshop job (BODY_WORK when every picked action is
  bodywork, else GENERAL_REPAIR), optionally released to a vendor-portal quote. The job id is
  stamped on the actions.
- **Vehicle status suggestion**: **Pending QC** while the check is in prep, **Available** after a QC
  pass. The CCE confirms; it is written to the availability register only
  (`patchVehicleAvailability`, the same path as damage billing — no canonical status mirror).
- **QC sign-off**: all actions verified → **Ready for Delivery** (typed signature) → QC_PASSED and the
  **QC Log Summary PDF**, stored only in the private bucket `preopen-qc`. Or **Fail** with a note and
  new actions → back to prep.
- **Delivery guard** (`warn` / `block`) at six points: Command Center **Add job** (Open Rental lane /
  Returns outgoing vehicle), web Open Rentals **check-out** and **exchange** (incoming vehicle),
  mobile Rentals **hand-out** and **exchange**, and mobile detailing **Delivered** on an Open Rental
  or Open-Close job. Block → 409 `PREOPEN_REQUIRED`; a manager overrides on the web with a reason
  (10–500 characters); the phone shows "ask the office" (no override on the phone).
- **Consumption and lapse**: the hand-over that a passed check covers marks it CONSUMED. A physical
  return of the plate (rental `CHECK_IN`, `EXCHANGE_IN` or `PICKUP`) lapses an unused passed check.
- **Open-leg baseline**: the open leg of the next rental on the plate carries the QC-passed check's
  **unrepaired** marks in as PRE_EXISTING ("Recorded at pre-open check").
- **Vehicle history**: pre-open events (created, QC pass / fail, override, consumed, lapsed) appear
  in the plate's history. Warn and superseded events are kept in `fc_preopen_events` and on the
  check's own event list, not in vehicle history.
- **Settings → Pre-Open QC** (super_admin): enforcement mode and the two tyre thresholds.

## 2. Prerequisites

- The **vehicle condition engine** is migrated (`scripts/add-vehicle-condition.ts`) and
  `VEHICLE_CONDITION_ENABLED` / `NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED` are on (see
  `docs/ops/vehicle-condition-rollout.md`). Without condition capture there is no diagram, no marks
  and no walk-around set.
- `fc_vehicle_voucher_forms` exists (`scripts/add-vehicle-voucher-forms-table.ts`).
- `fc_app_settings` exists (`scripts/add-vendor-portal.ts`). The pre-open migration refuses to run
  without these three tables.
- `PRIVATE_UPLOADS_ROOT` is set (the QC Log PDFs live there).
- Accident management is live (`docs/ops/accident-management-rollout.md`) **if** its booking hold is
  also wanted. The two guards are independent; when both apply, the accident hold is checked first.

## 3. Environments

| Step | dev | UAT | PROD |
|---|---|---|---|
| Prerequisites (§2) confirmed | pending | pending | **pending** |
| Migration `scripts/add-preopen-qc.ts` (DDL only) | pending | pending | **pending** — `--print-tsql` + SSMS |
| Permission seed `scripts/seed-preopen-qc-permissions.ts --apply --no-flip` | pending | pending | **pending** |
| `preopen.enforcement` confirmed **warn** | pending | pending | **pending** |
| Env flags + **rebuild** | pending | pending | **pending** |
| `qc_lead` assigned (Rick, Lucia) | pending | pending | **pending** |
| Smoke test (§7), warn mode | pending | pending | **pending** |
| A few days in warn, then switch to **block** | pending | pending | **pending** |

Each migration and seed needs explicit sign-off per environment (AGENTS.md → Migrations).

**dev and UAT share one database** (GBWH03V / `GBCR_Platform`). The migration, the seed and every
Settings change (including `preopen.enforcement`) applied on one apply to both; only the env flags
and the build are separate.

### Migration (dev / UAT)

```bash
npx tsx scripts/add-preopen-qc.ts            # dry run: lists the statements, reads whether the schema is present
npx tsx scripts/add-preopen-qc.ts --apply    # runs the DDL
```

Creates four tables and their indexes:

- `fc_preopen_check_counters` (one row per year, for `POC-YYYY-NNNNN`);
- `fc_preopen_checks` + `IX_fc_preopen_checks_plate`, `IX_fc_preopen_checks_status`;
- `fc_preopen_actions` + `IX_fc_preopen_actions_check`, `UX_fc_preopen_actions_field_ref`
  (filtered unique: one derived action per Stage 1 field);
- `fc_preopen_events` + `IX_fc_preopen_events_check`, `IX_fc_preopen_events_plate`.

Every statement is guarded, so a re-run is a no-op. **Nothing existing is altered, updated or
dropped**, and there is no seed step. The CHECK constraints are built from the TypeScript vocabulary
(`src/lib/preopen/types.ts`) and are frozen when the tables are created. The script reads
`.env.local` first, then `.env`. The dry run opens the read pool; only `--print-tsql` connects to
nothing.

### Migration (PROD)

The dev Mac cannot SQL-login to PROD. Generate the T-SQL and give it to the DBA:

```bash
npx tsx scripts/add-preopen-qc.ts --print-tsql > preopen-qc.sql
```

`--print-tsql` opens no DB connection. Run the file in SSMS with **SQLCMD mode ON**
(Query → SQLCMD Mode): it starts with `:on error exit`, so a missing prerequisite table stops the run
at its guard instead of carrying on into the next batch.

### Permission seed

```bash
npx tsx scripts/seed-preopen-qc-permissions.ts                    # dry run (reads only)
npx tsx scripts/seed-preopen-qc-permissions.ts --apply --no-flip
```

Module `pre-open` (spec §9). Module **VIEW is granted here** (the module is new, so deny-by-default
hides it from everyone but super_admin until these rows exist):

| Field | Granted to | Explicit deny for | Sensitive |
|---|---|---|---|
| module view | cce, admin_team, traffic_controller, manager, qc_lead | — | — |
| `preopen:manage-actions` | cce, admin_team | traffic_controller, manager, qc_lead | no |
| `preopen:waive-action` | cce, manager | admin_team, traffic_controller, qc_lead | no |
| `preopen:workshop` | cce, admin_team | traffic_controller, manager, qc_lead | no |
| `preopen:qc-sign` | qc_lead | cce, admin_team, traffic_controller, manager | **yes** |
| `preopen:override` | manager | cce, admin_team, traffic_controller, qc_lead | **yes** |

- The explicit denies matter: under Access Control v2 a **non-sensitive** action with no row is
  allowed to any role that can view the module.
- `--no-flip` inserts missing grants only and never flips an admin's explicit deny. Deny rows are
  always insert-only (an admin's explicit grant is never turned into a deny).
- super_admin bypasses every check and gets no row.
- Vehicle status confirm also needs the `vehicle-availability` status field permission; the workshop
  dispatch reuses the workshop check-in path.
- `branch_manager` is not a view role (the spec omits it), so it gets no nav item.
- The permission cache refreshes within 60 s; no restart is needed for the seed.
- Mobile: any mobile user can file a pre-open (the template is in Vehicle Vouchers with the flag on).

### Role

Assign the built-in role **`qc_lead`** (QC Lead) to **Rick** and **Lucia** in Settings → Users.
Either may sign. First check that no custom role already uses the key (a duplicate would show twice
in the role picker):

```sql
SELECT * FROM fc_custom_roles WHERE role_key = 'qc_lead';   -- expect no rows
```

Separation of duties (owner decision Q5): a QC Lead cannot verify an action they marked Done
themselves (409 `SELF_VERIFY`, "Another QC Lead must verify an action you completed"). super_admin
does **not** bypass this. The seed gives `qc_lead` no prep grants, so this only bites a user who can
do both (a super_admin, or a QC Lead an admin also granted `preopen:manage-actions`).

### Environment

| Variable | Notes |
|---|---|
| `PREOPEN_QC_ENABLED` | server flag; `1` / `true` / `yes` / `on` turns it on |
| `NEXT_PUBLIC_PREOPEN_QC_ENABLED` | client flag, inlined at **build** time — set the same value and **rebuild** (a restart is not enough) |
| `PRIVATE_UPLOADS_ROOT` | QC Log PDFs live under `preopen-qc/<checkId>/<uuid>.pdf` — **never** SharePoint, never `public/`. Same folder as the accident and damage-settlement PDFs: outside the app folder, outside `public/` and `FILE_STORAGE_ROOT`, backed up, survives a rebuild |

**UAT reads `.env`, not `.env.local`.** Put both flags in `.env` on UAT, then rebuild.

### Settings

Settings → **Pre-Open QC** (super_admin; the pane and its API exist only with the flag on). Values
are stored system-wide in `fc_app_settings`; a stored value outside its range reads as the default.

| Key | Default | Notes |
|---|---|---|
| `preopen.enforcement` | `warn` | `warn` \| `block` (decision E2) |
| `preopen.tyre_max_age_years` | 5 | 1–20 |
| `preopen.tread_replace_mm` | 3.0 | 1.6–10, "replace soon"; the legal 1.6 mm is fixed, not a setting |

**Before the flag goes on**, confirm the enforcement is `warn` so day one does not stop deliveries
while no vehicle has a check yet. No row means `warn`:

```sql
SELECT setting_key, value FROM fc_app_settings WHERE setting_key LIKE 'preopen.%';
-- expect no preopen.enforcement row, or value = 'warn'
```

Switch to **block** (Settings → Pre-Open QC) only after every fleet vehicle about to go out has a
QC-passed check, and after a few days in warn (the `WARN` rows in `fc_preopen_events` show which
hand-overs would have been stopped). The switch takes effect immediately; no rebuild.

### Order

1. Prerequisites (§2).
2. Migration (DDL) — dev / UAT `--apply`; PROD `--print-tsql` → DBA → SSMS.
3. Permission seed `--apply --no-flip`.
4. Confirm `preopen.enforcement` is `warn` (no row, or `warn`).
5. Env flags on → **rebuild** (`npm run build`, then restart). Pushing alone does not deploy.
6. Assign `qc_lead` to Rick and Lucia (after the duplicate-key check).
7. Smoke test (§7) in warn mode.
8. A few days in warn → switch `preopen.enforcement` to `block`.

## 4. Flag off

With `PREOPEN_QC_ENABLED` off, **or** with the schema absent, every touched surface behaves exactly
as before:

- the settings API (`/api/settings/preopen-qc`) and the mobile `/api/mobile/pre-open/**` routes
  answer **404** before any session check, and open no DB pool with the flag off;
- the staff `/api/pre-open/**` routes check the session **first** (same order as the damage-billing
  routes: a write's same-origin / JSON guard, then the session, then the flag). Without a session
  they answer **401**, not 404, and a signed-in request still does the usual session lookup on the
  read pool (and the throttled last-seen stamp on the write pool). Then they answer **404** without
  touching any pre-open table or setting. A flag-off smoke check of these routes therefore needs a
  signed-in session to see the 404;
- no `/pre-open` nav item, no Settings pane, no Pre-Open Check in the template picker;
- the guard returns clear before any read or settings lookup — no warn, no block, no new response
  keys; a request body carrying `preOpenOverride` / `preOpenJobId` behaves like one without;
- no consume, no lapse, no baseline change (an open leg that already stored its baseline keeps it),
  no pre-open history rows;
- the walk-around semantics revert to the damage-billing flag (see §5, open question 6);
- private QC PDFs stay refused by `/uploads` and `/api/media` either way.

Server-side permission enforcement is **not** behind the flag. The `pre-open` catalog module still
shows in Settings → Access control with the flag off (permission data, not behaviour).

## 5. Behaviour worth knowing (M5)

**Owner decisions (2026-11-04)**

- **Q1 Lapse on any physical return**: rental `CHECK_IN`, `EXCHANGE_IN` and `PICKUP` of the plate
  lapse an unconsumed passed check. The guard also treats a pass as used after any later rental
  hand-out or return of the plate, as a second line of defence.
- **Q4 The new check supersedes**: filing a new pre-open for a plate lapses every older non-terminal
  check for that plate (SUBMITTED, IN_PREP, READY_FOR_QC, QC_FAILED, and an unconsumed QC_PASSED) in
  the same transaction, with a `SUPERSEDED` event naming the new ref. Their open actions close with
  them.
- **Q5 No self-verification** (see §3 Role).
- **Q11 Baseline carries only unrepaired marks**: a mark whose BODYWORK action ended **Done**
  (repaired in prep) is **not** carried into the open leg; marks with a Waived action or with no
  action are carried as PRE_EXISTING.

**Hand-overs**

- One sign-off covers one hand-over (E1). The next rental needs a new check.
- **Add job** in the Command Center warns or blocks but does **not** consume.
- **Delivered** consumes only on an Open Rental or Open-Close job (the job's own vehicle).
- Replacement-vehicle assigns are not guarded (E6). Exchange-out is.
- One Open Rental job recorded at two points (web or mobile check-out, and Delivered) consumes once
  under the key `job:<id>`; the second point reads it as the same hand-over and passes (open
  question 12). The job is verified server-side (same plate, rental job, still live).
- Consumption runs straight after the rental event, not in the same transaction (the rental routes
  are autocommit; open question 2). A failed consume is logged as `CONSUME_FAILED`, and the guard
  still treats the pass as used after any later rental event.
- Two hand-overs that race past the guard: the second is recorded as `CONSUME_FAILED`
  ("not covered").
- An overridden hand-out (not Add job) consumes the plate's latest non-terminal check with kind
  OVERRIDE, so a stale prep record cannot be signed and reused later (open question 13).
- In warn mode a hand-out writes a `WARN` event and proceeds. A car handed out after its inspection
  makes a later QC pass of that inspection stale. The inspection time is the phone's clock when the
  inspector opened the bodywork card (`fc_vehicle_conditions.captured_at`), never later than the
  time the issued voucher reached the server and never more than 2 days before it. So a hand-out
  between an offline inspection and its sync still counts. Limits: if the inspector re-opens the
  draft after the hand-out, the inspection time moves to that re-opening; a phone clock that is
  badly behind can make an older hand-out count (the check then reads used, so file a new one).
- A warned hand-over is recorded as a `WARN_HANDOVER` event (a warned **Add job** stays `WARN`: a
  job was only booked). The guard reads `WARN_HANDOVER` back, so a car that left through
  **Delivered** alone — which writes no rental event — still makes a later QC pass of an earlier
  inspection stale.
- The rental open leg takes its baseline from the pre-open only while the guard also reads that
  pass as unused (same rule, one shared query).
- QC sign time is the database clock, like the rental events it is compared with.
- The check-out hint on Open Rentals knows its job: after the CCR's Delivered, the same job's web
  check-out no longer shows the check as already used.
- **Accident + pre-open override**: the accident override audit commits first, then the pre-open
  override audit, as two separate transactions. If the pre-open audit then fails, the route answers
  503 and **nothing is booked**, but an accident `BOOKING_OVERRIDE` event remains. It records an
  attempt, not a booking.

**Prep and QC**

- QC pass suggests **Available**; confirming it clears any replacement cover on the plate (same as
  damage billing; open question 7).
- A signed pre-open voucher whose check was not created (a failed generate) shows on `/pre-open`
  under "Signed pre-open checks not logged" with **Log it** (needs `preopen:manage-actions`).
  Logging is idempotent.
- Stage 1 is edited only on the phone (E4). Since the new voucher forms (merged 2026-11-20) the
  signature issues the PDF at once and locks every section, so nothing can be edited after
  signing. The sign button waits until every Stage 1 answer is in, and — like every form with a
  vehicle condition — until the odometer and fuel / EV reading are saved.
- The Pre-Open Check is the fourth form on the phone's New Voucher list, shown only while the
  feature is on and the schema is ready. It never asks Passenger or Commercial.

**Still open (decide before or during the warn period)**

- **Q6 Walk-around semantics with only the pre-open flag on**: the walk-around flag is now
  `damageBillingEnabled() || preopenQcEnabled()`, so turning on pre-open alone also gives the
  optional SWOP walk-around the damage-billing behaviour (a retake replaces the photo; walk-around
  photos have their own budget of 8). Known side effect: the **rental voucher PDF** orders its
  walk-around photos the damage-billing way in that case.
- **Q9 Baseline stability**: the open leg prefers its stored `baseline_condition_id`, so later
  autosaves resolve the same baseline after the check is consumed. Watch for this in the smoke test.
- **Q10 Dual-master cascade**: Pending QC / Available are written to the availability register only;
  no canonical `changeVehicleStatus` mirror (the canonical `AVAILABLE → PENDING_QC` transition is
  invalid). Add a best-effort mirror later only if the owner asks.
- **Q16 Visual screenshots** (plan Task 5.5 Step 5) were **skipped**, pending the owner's go-ahead.

**One-off, only if `fc_preopen_events` was created before 2026-11-20** (the migration is
additive-only and will not change an existing constraint). Without it a warned hand-over is still
allowed, but its `WARN_HANDOVER` event is refused and only logged:

```sql
IF EXISTS (SELECT 1 FROM sys.check_constraints
           WHERE name = 'CK_fc_preopen_events_kind' AND definition NOT LIKE '%WARN_HANDOVER%')
BEGIN
  ALTER TABLE fc_preopen_events DROP CONSTRAINT CK_fc_preopen_events_kind;
  ALTER TABLE fc_preopen_events ADD CONSTRAINT CK_fc_preopen_events_kind CHECK (kind IN (
    'CREATED','ACTION_ADDED','ACTION_STATUS','ACTION_VERIFIED','ACTION_REOPENED','STATUS','WORKSHOP',
    'VEHICLE_STATUS','QC_PASS','QC_FAIL','WARN','OVERRIDE','CONSUMED','CONSUME_FAILED','LAPSED',
    'SUPERSEDED','WARN_HANDOVER'));
END
```

**Known limitations accepted at M4 review**

- The guard's scan of `rental_events` for a plate cannot use an index (older rows hold the plate,
  newer ones the vehicle id). Fine at today's volume; the fix is a normalised plate column with an
  index on `rental_events`, which is a schema change on a shared table and needs sign-off.

- A photo upload on a **major-damage mark** that is still in flight does not hold the sign button
  (the walk-around set does).
- If **two live rental jobs** exist on one plate, the web check-out cannot pick the job, so it falls
  back to the event key `event:<id>` instead of `job:<id>`; a later Delivered for that job is then a
  separate hand-over.
- With the flag off, a **super_admin on Access Control v2** who opens `/pre-open` directly sees the
  "No access" panel rather than a 404 page.

## 6. Private file checks

- `curl -I https://<host>/uploads/preopen-qc/<checkId>/<file>.pdf` (also
  `/uploads/PreOpen-QC/…` and `/uploads/%70reopen-qc/…`) → **404**, never the file.
- `curl -I https://<host>/api/media/preopen-qc/<checkId>/<file>.pdf` → **404**.
- `curl -I https://<host>/api/pre-open/<checkId>/pdf` without a session → **401**; with a user
  without `pre-open` module view (e.g. a CSR) → **403**; signed in, with the flag off → **404**
  (without a session it stays 401 with the flag off too; §4).
- The file exists under `$PRIVATE_UPLOADS_ROOT/preopen-qc/<checkId>/` and **not** under
  `public/uploads/` or SharePoint.

## 7. Smoke test (after rebuild, flags on, enforcement `warn`)

Use a test plate with no live rental, and a second test plate with no pre-open.

1. `/m` → Vehicle Vouchers → **Pre-Open Check** for the test plate. Tyres: one with DOT `0119`
   (age flag), FL tread `1.2` (legal flag). One kit item **Missing**. Warning lights **On** with a
   detail. A **NEW** door scratch with a photo. All 8 walk-around shots. Try to sign before the last
   shot lands: the gate stays closed. Sign, then Issue.
2. Web `/pre-open?tab=prep`: the check `POC-…` is listed (SUBMITTED) with derived actions — the door
   panel, two tyres, the kit item, warning lights. The vehicle status card suggests **Pending QC** →
   Confirm → the availability register shows Pending QC.
3. As a **CCE**: send the bodywork (door) action to the workshop (a BODY_WORK job appears under
   Workshop; a second send answers "already started"), then mark it Done when the repair is back.
   Mark the tyre, kit and warning-light actions Done with notes, except one: as a **manager**, waive
   that one with a reason. The check moves to **READY_FOR_QC**.
4. As a **QC Lead**: verify every action. (Separation of duties: a user who can both prep and sign,
   e.g. a super_admin, who marked an action Done gets `SELF_VERIFY` when verifying it.) **Ready for Delivery** (typed signature)
   → QC_PASSED. **View PDF** opens the QC Log Summary (verifier shown beside the doer).
5. Vehicle status suggests **Available** → Confirm.
6. **Warn**: web Open Rentals check-out of the **second** plate (no check) → it proceeds and the
   alert shows; a `WARN` event is written to `fc_preopen_events` for that plate (not shown in
  vehicle history).
7. In a test window only, Settings → Pre-Open QC → **block**. Check-out of the second plate → 409
   dialog → as a manager, override with a reason → booked; the `OVERRIDE` event is in history. On
   the phone, the same hand-out shows "ask the office" with no override. Set enforcement back to
   **warn**.
8. Check-out of the **test plate** → no alert; the check reads CONSUMED (RENTAL_CHECK_OUT). The open
   leg does **not** show the door scratch, because its action ended Done (repaired, Q11). A mark
   whose action was waived, or that raised no action, shows as "Recorded at pre-open check".
9. A second check-out of the test plate (in block, test window) → blocked as already used.
10. Lapse: on another plate with a passed but unused check, record a rental check-in (or pickup /
    exchange-in) → the check reads LAPSED.
11. Supersede: file a second pre-open on a plate whose check is still in prep → the older check
    reads LAPSED, and its event list on `/pre-open` shows a `SUPERSEDED` event naming the new ref.
12. Run the private file checks (§6).
13. Clean up: note the test check refs, workshop job and rental events; confirm enforcement is back
    to the intended mode.

The full flow is also an opt-in Playwright spec (written, **not yet run**). It needs the dev schema
and permission seed applied first, and creates users on the dev DB, so it runs only on the owner's
go-ahead:

```bash
E2E_PREOPEN=1 node_modules/.bin/playwright test -c e2e/playwright.preopen.config.ts
```

**The spec changes the global `preopen.enforcement` on the shared dev/UAT database.** Setup saves
the current value and sets **warn**; test 6 switches it to **block** until the teardown puts the
saved value back. The setting has no per-environment key, so while the run is going every UAT
hand-out follows it: with UAT's flag on, a UAT check-out of a plate without a QC-passed check is
refused (409, and no override on the phone) from test 6 to the end of the run, and a UAT that was
already on block is downgraded to warn from the start. Therefore:

- run it in a quiet UAT window agreed with the UAT users, or before UAT's flag is turned on;
- afterwards, check Settings → Pre-Open QC shows the intended mode;
- if the run was interrupted before its teardown (hard kill, crash, machine sleep, a second Ctrl-C),
  run `node_modules/.bin/tsx e2e/db/preopenCleanup.ts` from the worktree root. It removes the run's
  rows and puts `preopen.enforcement` back from the run's state file when the run was its last
  writer; otherwise it prints the current value and leaves it. Then confirm the mode in Settings
  and set it by hand if needed.

## 8. Rollback

- **Soft rollback (no rebuild)**: set `preopen.enforcement` back to **warn**. Hand-overs proceed with
  an alert; everything else keeps working.
- **Full rollback**: turn both flags off and **rebuild**. Every pre-open surface disappears (404s, no
  nav, no template, no guard, no consume / lapse, no baseline change, no history rows) and the
  walk-around semantics revert to the damage-billing flag.
- The tables, events and PDFs stay (nothing reads them with the flag off). **Do not delete the
  PDFs** — they are the QC record.
- Roles and grants can stay; the `qc_lead` role and the `pre-open` grants have no effect while the
  flag is off.
- Workshop jobs and availability changes made through the pre-open stay as ordinary records.
