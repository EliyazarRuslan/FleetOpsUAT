# Vehicle condition — rollout runbook

Branch `feat/condition-engine` · spec `docs/superpowers/specs/2026-10-21-vehicle-condition-design.md`
· plan `docs/superpowers/plans/2026-10-21-vehicle-condition.md`.

## 1. What ships

CCRs capture the vehicle's condition on the mobile voucher legs that hand a vehicle over or take it back:
- the rental **Open** leg (check-out) and **Close** leg (check-in)
- the two SWOP forms (customer vehicle in, replacement out)
- the CCE checklist

On each leg the CCR taps damage onto a type-specific diagram: car, SUV/MPV, van, truck/pickup, or a generic
outline. Each mark gets a type, a severity, a note and photos; a Major mark needs at least one photo.
Odometer and fuel/EV come prefilled from the visit's dashboard readings. Photos are stamped on the server
with time, GPS, plate and inspector.

A check-in shows the check-out marks as pre-existing, plus a comparison: new damage, fuel shortfall and
km driven. When a leg's required signatures are in, that leg locks. The voucher PDF gains a condition block
for each leg: the diagram, a marks table, readings and photos. The CCR can email the signed PDF to the
customer.

Staff get the **Vehicle checks** page (`/vehicle-checks`): search, a detail drawer and the original
(unstamped) photos. Each check also appears on the Vehicle History timeline.

### Flags

| Variable | Where | Default | Effect |
|---|---|---|---|
| `VEHICLE_CONDITION_ENABLED` | server env | off | `1` / `true` / `yes` / `on` turns it on. When off, the prefill endpoint returns `{ enabled: false, sections: [] }` and the condition API stays dormant. |
| `NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED` | client, **build time** | off | Shows the condition card in the mobile voucher editor. Next inlines `NEXT_PUBLIC_*` at **build** time, so changing it needs a **rebuild**; a restart is not enough. Set it to the same value as the server flag. |
| `VEHICLE_RECORD_REPLY_TO` | server env, optional | unset | Reply-to address for the emailed customer copy (one plain address, e.g. an ops mailbox). Unset or invalid falls back to `MAIL_REPLY_TO`. |

SMTP (`SMTP_*`, `MAIL_FROM`) is already in use. Without it, "send customer copy" answers 503 "Email is not set up".

## 2. Behaviour that changes regardless of the flags

### Once the migration has run, even with both flags OFF

Leg locks follow **schema presence**, not `VEHICLE_CONDITION_ENABLED`
(see `src/server/vehicleVoucherForms/lockedWrites.ts`).

- **Signed legs lock.** When every required signature of a voucher section is in, the section key is
  added to `section_locks`. Re-signing a slot of a locked leg answers 409 `SECTION_LOCKED`. This fixes the
  rental Open leg (the check-out baseline) staying editable after it is signed.
- **Autosave is lenient.** The default PATCH mode is `autosave`. It keeps the stored values of a locked
  leg, saves everything else, and answers 200 with `droppedSections`. The editor then toasts "Some changes
  to signed parts were not saved". Drafts already queued on phones (no mode) replay leniently. Explicit
  `strict` saves still get 409.
- **A check-in accounts for every check-out mark.** When the Open leg locks, and on every Close-leg save,
  each check-out mark the check-in does not cite is added to it as "Already there" (PRE_EXISTING, stable
  id). This covers the editor's Close card having autosaved an empty check-in before the Open leg was
  signed (`src/server/vehicleCondition/store.carry.ts`).
- **The Vehicle checks page, its API and the Vehicle History `condition` entries work** for anyone with
  the `vehicle-checks` view (section 4). They show nothing until checks exist.

### Shipped with the code, no migration needed

- **Voucher create drops a foreign job link.** `POST /api/mobile/voucher-forms` with a `jobId` the caller
  is not on still creates the voucher, as a manual one (job link dropped and logged), so a reassigned job
  never blocks the CCR at the vehicle. The picker only offers the caller's own jobs.
- **Prefill only for your own job.** The prefill treats a voucher whose job the caller is no longer on as
  manual: no agreement, no customer email, no readings.
- **Vehicle-reading ownership hotfix (already shipped).** `POST /api/mobile/assignments/[id]/vehicle-reading`
  answers 404 unless the caller is on the job (admin, a stamped pair, picked up / attended / completed by
  them, or an open dispatch while no pair is attributed).
- **SWOP Form 2 prefill fix.** The replacement-vehicle section prefills the replacement plate and model
  (it used the customer vehicle before).
- **Detailing card fields.** The card gains `vehicleType`, `replacementVehicleType` and `userEmail`
  (section 5).
- **Manual vouchers.** A voucher started "No job — fill manually" takes its condition plate from the
  Vehicle Reg No. the CCR typed (the condition save answered 422 `NO_VEHICLE` before).
- **Condition photos for a mark not synced yet** answer 503 `PENDING` (Retry-After 2 s) instead of 404;
  the phone retries live 3× (1.5 / 3 / 5 s), then queues it as transient. Before, the photo was parked under
  Sync as refused and the Major mark stayed "needs photo".
- **Mobile answers never carry a photo's `originalUrl`** (the unstamped, full-EXIF original is staff-only).
- **New mobile read routes.** `GET /api/mobile/assignments/[id]/readings` and `GET …/voucher-forms/[id]/prefill`.

### With no migration at all

Everything condition-related no-ops:
- condition reads return empty and the condition write paths do nothing
- vouchers behave exactly as before, with no leg locks
- the send route still emails the PDF, but skips the `sent_at` / `sent_to` stamp (logged)
- Vehicle checks is empty, and History has no condition entries

## 3. Database

`scripts/add-vehicle-condition.ts` is idempotent: every statement is guarded with `IF … IS NULL` /
`IF NOT EXISTS`. Its first statement `THROW`s if `fc_vehicle_voucher_forms` is missing.

It adds:
- **Tables:** `fc_vehicle_conditions`, `fc_vehicle_condition_marks` and `fc_vehicle_condition_photos`, with
  CHECK constraints built from the TS vocabulary, and indexes `IX_vc_vehicle_role`, `IX_vc_agreement`,
  `IX_vc_chassis`, `IX_vc_captured`, `IX_vcm_condition`, `IX_vcp_condition` and `IX_vcp_mark`.
- **Voucher columns** on `fc_vehicle_voucher_forms`, all nullable: `agreement_no`, `customer_email`,
  `sent_at`, `sent_to` and `section_locks`.

There is **no data backfill**. Existing vouchers have no locks and no conditions; legs lock as they are
next signed.

### dev / UAT (needs sign-off)

```bash
npx tsx scripts/add-vehicle-condition.ts
```

### PROD (CRMDB01V) — via SSMS

The dev Mac cannot SQL-login to PROD.

1. Generate the T-SQL locally:
   ```bash
   npx tsx scripts/add-vehicle-condition.ts --print-tsql > vehicle-condition-prod.sql
   ```
2. In SSMS, switch on **Query → SQLCMD Mode** before running. The file starts with `:on error exit`, so the
   first failure stops the batch. Every statement is followed by `GO`.
3. Run the file once, top to bottom.

### Verify (each environment)

This is the same SELECT as `hasVehicleConditionSchema` (`src/server/vehicleCondition/schema.ts`). It must
return `ready = 1`:

```sql
SELECT CASE
  WHEN OBJECT_ID('fc_vehicle_conditions') IS NOT NULL
   AND OBJECT_ID('fc_vehicle_condition_marks') IS NOT NULL
   AND OBJECT_ID('fc_vehicle_condition_photos') IS NOT NULL
   AND COL_LENGTH('fc_vehicle_voucher_forms', 'section_locks') IS NOT NULL
   AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_vc_vehicle_role'
               AND object_id = OBJECT_ID('fc_vehicle_conditions'))
   AND EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_vcp_mark'
               AND object_id = OBJECT_ID('fc_vehicle_condition_photos'))
  THEN 1 ELSE 0 END AS ready;
```

The app caches only "ready". Once the schema exists, condition paths start working without a restart.
Until then it logs once:
`[vehicle-condition] schema missing — run npx tsx scripts/add-vehicle-condition.ts`.

## 4. Permissions

New catalog module: `vehicle-checks` (view only; nav `/vehicle-checks` under Fleet).

- **Legacy mode (pre-v2), no seed needed.** The Vehicle checks page, its API and the staff original-photo
  route allow `VEHICLE_CHECKS_ROLES` (`src/server/vehicleCondition/access.ts`, the Vehicle History list):
  `super_admin`, `branch_manager`, `cce`, `customer_service`, `rental_officer`, `traffic_controller`,
  `recovery_team`. `ccr`, `srt`, `driver` and `finance` get 403. The sidebar entry
  (`src/components/layout/nav-config.ts`) carries the same roles.
- **Access Control v2.** `scripts/seed-access-control-v2.ts` line 264 adds `'vehicle-checks'` to
  `CCE_FULL_MODULES`, which reaches `cce`, `asset` and `traffic_controller` through `ASSET_FULL_MODULES`. The
  legacy-mirror pass also grants view to the nav-config roles above.
  - **Warning:** this is the **whole v2 seed**. Run without flags, it also **switches the entire app to
    v2 deny-by-default permissions** for every user. That is a separate, app-wide decision — never a
    side effect of this rollout.
  - For this rollout, always use `--no-flip`:
    1. `npx tsx scripts/seed-access-control-v2.ts --dry-run --no-flip` — review the output.
    2. `npx tsx scripts/seed-access-control-v2.ts --no-flip` — stages the grants; the policy mode is unchanged.
  - Only run it without `--no-flip` as part of the separately signed-off v2 switch.
  - To check whether v2 is live:
    `SELECT 1 FROM fc_field_permissions WHERE role='__system__' AND module='__policy__' AND field_name='v2'`.
  - Permission changes apply within 60 s.

## 5. Caches, dependencies, devices

- **Phone caches.** `QUERY_CACHE_BUSTER` went from `v8` to `v9` (`src/lib/offline/queryPersistence.ts`). After
  the rebuild, phones drop their persisted query cache once and refetch job cards with the new fields. **No
  relog is needed.**
- **Server dependencies.** None new.
- **Fonts.** The photo stamp draws its text from built-in glyph outlines (`src/server/vehicleCondition/stampGlyphs.ts`),
  so the server needs no system fonts. This matters in the Docker image; see the fonts-self-hosted lesson.
- **HEIC.** iPhone HEIC photos are re-encoded to JPEG on the phone before upload; the server never sees HEIC.

## 6. Rollout order

1. Push UAT: `git push uat main`, then **rebuild** UAT. A push alone does not deploy.
2. Run the UAT migration with sign-off (section 3) and verify `ready = 1`.
3. Set `VEHICLE_CONDITION_ENABLED=1` and `NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED=1` (optionally
   `VEHICLE_RECORD_REPLY_TO`) on UAT. **Rebuild** (client flag) and restart.
4. Run the smoke checklist (section 8) on UAT, then pilot with **1–2 CCRs** for a few days. Watch the logs
   for `[vehicle-condition]`, `[voucher-forms]` and `[voucher-form send]`.
5. Before pushing PROD, check the ancestry. origin and uat histories currently **diverge**, because the
   PROD server commits directly to origin.
   ```bash
   git fetch origin uat
   git merge-base --is-ancestor origin/main HEAD && echo "safe to push"
   ```
   If it fails, merge `origin/main` into the branch first; when pushing, merge uat into origin. **Never
   force-push.**
6. `git push origin main`.
7. Run the PROD migration in SSMS (section 3) and verify `ready = 1`.
8. Set the PROD env (section 1 flags). **Rebuild** PROD and restart.
9. Run the smoke checklist on PROD with one CCR.
10. Optionally run the v2 permission seed (section 4).

## 7. Automated checks (run from the worktree, dev DB only)

The dev DB (GBWH03V) is shared with UAT. These create only `e2e-cond-<run>-` mobile users and what the
real routes create as them (vouchers, conditions, marks, photos, audit rows), with fresh `E2E####X`
plates, and purge it all at the end. Uploads go to `test-results/condition-e2e-uploads/`, never
`public/uploads`. PROD (CRMDB01V) is refused.

```bash
# Contract suite (no DB): every mobile voucher-form route × 401 / foreign 404 / locked 409 / bad 400 / flag-off 404, + leaks
node_modules/.bin/vitest run src/app/api/mobile/voucher-forms/__contract__

# Real-DB concurrency + replay suite (needs the migration on dev)
RUN_DB_TESTS=1 node_modules/.bin/vitest run -c vitest.db.config.ts e2e/db/condition

# Playwright end-to-end: spawns `next dev --webpack` on 4021 with both flags on and the mailer off
E2E_CONDITION=1 node_modules/.bin/playwright test -c e2e/playwright.condition.config.ts
#   E2E_CONDITION_PORT=…    another port
#   E2E_CONDITION_SCRATCH=… folder for screens-part2/ (320 / 375 / 768 + overflow JSON) and part2/ (saved PDFs);
#                           default test-results/condition-scratch
#   E2E_CONDITION_REUSE_SERVER=1  reuse a dev server you started yourself on that port with
#   VEHICLE_CONDITION_ENABLED=1 NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED=1 UPLOADS_ROOT=$PWD/test-results/condition-e2e-uploads SMTP_HOST=

# Interrupted run (machine slept, Ctrl-C)? Idempotent purge of every e2e-cond- row + the uploads folder:
node_modules/.bin/tsx e2e/db/conditionCleanup.ts
```

The E2E dev server uses its own port, but two `next dev` processes cannot share one worktree's `.next`:
do not run it while another dev server runs from the same worktree. (Next 16 locks `.next/dev`, so the
second server just exits.) Run it from a second worktree of the same commit, which has its own `.next`.

## 8. Smoke checklist (after each environment)

| # | Check | Expected |
|---|---|---|
| 1 | CCR opens a new ST rental voucher on one of their jobs | The Open leg shows the **Vehicle condition** card with the diagram for the job's vehicle type (van, car…) |
| 2 | Tap the diagram on two views, set damage type and severity, add a note | Numbered pins appear; each mark's zone is auto-labelled (e.g. "Front door (L)"); the list below matches |
| 3 | Set one mark to **Major** with no photo, then try to continue | Blocked: "needs photo" cue; after adding a photo it clears |
| 4 | Open the readings | Odometer and fuel/EV are prefilled from the visit's Start / handover reading |
| 5 | Hirer and CCR sign the Open leg | The leg turns read-only "Signed — locked"; editing it again is refused (autosave keeps the stored values) |
| 6 | On the return visit, fill the Close leg | Open-leg marks show as pre-existing (grey); the comparison shows new damage, fuel shortfall and km driven |
| 7 | Generate the PDF | A **Vehicle condition** block per leg: diagram with numbered pins, mark table, readings + comparison, photo contact sheet |
| 8 | **Send customer copy** to your own address | Email arrives with the PDF and the subject "Goldbell vehicle return record — <plate>"; sending again within the hour works until 10 sends (then 429) |
| 9 | Staff open `/vehicle-checks` and search the plate | Both checks are listed (check-out, check-in) with damage chips, "−x/8 fuel · km" and **Emailed**; the drawer shows diagram, marks, stamped photos with an **Original** link, signatures and "Sent to … at …" |
| 10 | Vehicle History for the plate | "Check-out" and "Check-in" rows ("N new (M major) · fuel −x/8 · km"); the link opens the Vehicle checks drawer |

## 9. Rollback

- **Switch off.** Set `VEHICLE_CONDITION_ENABLED=0` and restart. Set `NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED=0`
  and **rebuild**, because the client flag is build-time. The mobile card disappears and the prefill
  returns empty.
- **Schema.** It is additive (new tables, nullable columns), so older builds ignore it. No down migration
  is needed.
- **Locks remain**, and that is intended. Leg locks follow schema presence, so signed legs stay locked
  with the flags off. That is the fix for editable signed baselines, not a side effect to undo.
- **Code rollback** to a pre-condition build is safe. The extra voucher columns are simply unused.

## 10. Known limitations / follow-ups

- **No chassis source.** No fleet or vehicles table holds a chassis number today, so `chassisNo` is always
  null. The admin chassis filter is there for when a source exists.
- **Bus, motorcycle and other types** use the generic box outline with coarse zones; detail relies on photos.
- **SMS / WhatsApp sending is out of scope.** The customer copy goes by email, or by the phone's share sheet.
- **Damage billing (Phase 2 D) and pre-open QC (Phase 2 E)** build on these condition records and marks.
  They are not part of this rollout.

## 11. Voucher forms v2 (Part 1 — the six forms)

Spec: `docs/superpowers/specs/2026-11-16-voucher-forms-v2-design.md`.

**What changes**

- Six forms replace all nine: `rental-st-passenger`, `rental-st-commercial`, `rental-lt-passenger`,
  `rental-lt-commercial`, `exchange-passenger`, `exchange-commercial`. The spare-key undertaking and both
  CCE checklists are gone with the old rental and SWOP forms.
- The phone picker shows **three** forms (Short-Term Rental, Long-Term Rental, Vehicle Exchange) since
  2026-11-17; Passenger or Commercial is taken from the job's vehicle, or asked when it cannot be told.
  The six ids above are still what is stored and printed (spec §12).
- Rentals have three sections, `details`, `open` and `close`. Exchanges have `details` plus four
  independently signed stages: `cust-in`, `cust-out`, `repl-out`, `repl-in`.
- **No database migration.** Old voucher rows stay in `fc_vehicle_voucher_forms`. They are listed as
  "Old form" and are read-only: a signed one keeps its stored PDF, a draft cannot be continued. On PROD at
  2026-11-16 that is 11 drafts and 2 signed.
- Damage billing reads the new answers (`details` / `open` / `close` keys, the new list filter).
- The first signature on a voucher now writes one extra `VOUCHER_SECTION_LOCKED` audit row, because the
  `details` section locks with it. Expect one more row per voucher in audit reports.
- **The server now refuses to sign a stage that is not complete** (409 `STAGE_INCOMPLETE`, nothing stored).
  It checks, inside the sign transaction: the required `details` answers (Hirer, Make / model, Vehicle reg
  no. on a rental; Company on an exchange) while `details` is still open, then the stage's own required
  answers, then, for every stage, a saved condition with an odometer reading and a fuel level or EV battery %.
  It also refuses to issue the PDF (409 `STAGE_INCOMPLETE`, "Readings are missing for …") when a signed
  stage has no readings. A voucher signed on UAT before this release without readings cannot be issued:
  void it and start a new one.
- Every PDF page after the first carries a details strip under its header (hirer / company, agreement,
  vehicle), so the Close signature page names whose voucher it is.

**Before deploying (each environment)**

1. **Finish or abandon the old-form drafts first.** After the deploy an old-form draft cannot be saved,
   signed or issued. PROD had 11 drafts and 2 signed old-form vouchers on 2026-11-16. A rental whose Open
   was signed on an old form cannot be closed on it; close it before the deploy, or start a new voucher
   after it and do Open again. The 2 signed ones keep their stored PDF.
2. **Phones must run a build with `NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED` on** (set at build time, so the
   rebuild must use it). A browser bundle built with it off shows no condition card and no readings gate on
   any voucher, including drafts already open, so the CCR cannot enter readings and the server then refuses
   every sign with "Readings still needed in …".
3. **Expect old-build queued items for old-form vouchers to be set aside.** A draft, sign or issue that a
   phone queued offline before the deploy and that replays against an old-form voucher gets 409
   `FORM_RETIRED`. Once the phone runs the new code (page reloaded; the new service worker installs on the
   first visit after the deploy) it is set aside on `/m/sync` with "This voucher was started on an old form
   and can't be continued. Start a new one." — a queued issue included, which is now set aside by its kind
   even though an older build queued it without `conflictOn409`. If an item replays while the phone still
   runs the previous build (a tab left open, the old worker), a draft or sign is set aside as the generic
   "Conflict — changed elsewhere" and an issue is dropped as if sent. Drain phones (open `/m/sync` while
   online) before the deploy where you can.
4. **UAT: damage-billing assessments on old-type vouchers drop out of the assessment list.** The list now
   only reads the new rental types (`assessmentList.ts`, `v.voucher_type IN …`), including rows that
   already have an assessment. The rows stay in the database (no data is changed or removed).

**Gate: do not release to PROD before vehicle condition is there**

Voucher forms now require vehicle condition. With `VEHICLE_CONDITION_ENABLED` off, or the condition schema
not migrated, creating a voucher is refused (409 `CONDITION_REQUIRED`) and the mobile picker shows a notice
instead of the forms. **This release must not reach PROD before the Phase 2B migration and flags** (section 3
and the flags in section 1, both server and `NEXT_PUBLIC_` build-time). Order: migrate, set flags, rebuild,
then release.

**Phones and the offline queue**

This release changes shared offline code: `src/lib/offline/queue.ts` (opt-in `keepPosition` re-queue, and
a `wait` verdict for a voucher sign), `submitOrQueue.ts`, `conflict409.ts` and `public/sw-replay.js` (new
`STAGE_INCOMPLETE` and `FORM_RETIRED` set-aside messages; the two replayers are kept in step).

- Service worker: nothing needs bumping. `sw-replay.js` is loaded by `sw.js` through `importScripts`, and the
  browser re-checks imported scripts byte-for-byte, so the changed file makes every phone install the new
  worker (`skipWaiting` + `clients.claim` are already on, and the shell is re-synced on activate).
  `SHELL_CACHE` (`fleetops-shell-v10`) is only bumped when `sw.js` and `sw-replay.js` would both stay
  byte-identical, so it stays. The IndexedDB versions are unchanged (`DB_VERSION` 1 for the queue and the
  session store), as `keepPosition` adds an optional field only.
- Query cache: `QUERY_CACHE_BUSTER` stays `v9` in Part 1. Part 2 bumps it to `v10` (see below). It is bumped when a persisted card gains fields the screens
  need. Neither the `DetailingCard` nor the voucher wire shape (`VehicleVoucherForm`) gained a field.
  `voucherType` only carries new ids, and a stale cached old-form row renders as an "Old form" row.
- A queued sign that the server refuses `STAGE_INCOMPLETE` is held (kept, backed off, not set aside, no
  retry budget spent) while that voucher's draft save or a condition save on it is still in the queue and not
  set aside, so a draft that hit a 5xx in the same pass no longer strands the sign. Once nothing queued can
  supply the answers, the sign is set aside: "Some answers in this stage are still missing — open the
  voucher, complete it and sign again". Every other queued item treats a 409 exactly as before.
- A queued issue (`voucher-generate`) now opts into `conflictOn409` (and both replayers treat the kind as
  opted in, for items queued by an older build): a 409 other than `SIGNATURE_PENDING` (old form, missing
  readings, voucher no longer a draft, signature image changed) is set aside on `/m/sync` instead of being
  dropped as if it had been sent.
- Items queued for **new-form** vouchers by an older build of this branch replay normally. Old-form ones:
  see "Before deploying" step 3.

**Verification status**

- The Playwright journeys in `e2e/condition.spec.ts` were run on 2026-11-16 against the dev DB (GBWH03V):
  3 of 3 passed (rental online, rental close signed offline, exchange signed out of order and issued), with the
  test rows purged afterwards. An issued rental PDF printed the condition block for both stages.
- **Not verified:**
  - The eight walk-around photos on rental Close. Damage billing is off in the E2E harness, so the step is
    reported as `not-exercised`; check it by hand on UAT with damage billing on (the tile names and the
    "8 of 8" counter have never run).
  - The "Old form" notice screen (the harness cannot create a row on an old voucher type).
  - Damage billing's assessment list filter against a real database (changed for the new answers; the unit
    tests mock the pool). Run the assessment list against UAT before PROD.

### Part 2 (2026-11-17) — a PDF after every signed stage, preview, customer copy, simpler forms

**What the CCR sees now**

- **A PDF is issued after every signed stage.** After each signature the phone opens a sheet such as
  "Open rental signed" with **View PDF**, the customer copy and **Continue**. The voucher **stays a draft**
  until its last stage is signed; only then does it say "Voucher generated" and become read-only. An interim
  PDF prints every stage not yet signed as "Pending — not yet completed".
- **The job's attachments show only the latest PDF of a voucher.** Each new stage replaces the previous
  interim PDF there; older interim PDFs are not listed.
- **Preview PDF** sits above a stage that is still to sign. It shows the whole voucher as it stands,
  watermarked "DRAFT — NOT SIGNED", so the customer can read it before signing. **Preview PDFs are never
  stored**: nothing is written to the voucher or the job, and the browser is told not to cache them.
- **Customer copy: Email or WhatsApp.**
  - Email needs the mailer configured on the server (SMTP). If it is not, the CCR sees "Email isn't set up —
    use WhatsApp instead." and can still use WhatsApp.
  - WhatsApp opens the phone's own share sheet with the PDF attached. FleetOps cannot know whether it was
    actually sent: the phone shows only "Shared from this phone at HH:mm". Where the browser has no share
    sheet (a desktop), the PDF is downloaded instead ("PDF downloaded — attach it in WhatsApp.").
  - Email and WhatsApp are **held until the PDF shows every signature**. While a signature is still syncing
    the step says "Signed — will sync…". If the PDF is behind its signatures (an issue failed), the footer
    shows **Issue PDF**, and the step says to tap it first. A draft whose PDF is up to date shows **View PDF**
    in the footer instead.
- **The picker shows three forms**: Short-Term Rental, Long-Term Rental and Vehicle Exchange.
  - Passenger or Commercial is taken from the picked job's vehicle (car / SUV / MPV → Passenger, van /
    pick-up / truck → Commercial).
  - The phone asks "Passenger or commercial?" only when it cannot tell: no job, or a vehicle type it does
    not know (bus, motorcycle, blank).
  - The six stored form ids do not change.
- **Close rental starts from Open's answers.**
  - Once Open is signed, Close is filled with what Open recorded and, while it is the stage to do (on every
    visit), shows "Copied from Open rental — change anything that is different." The CCR changes only what
    is different.
  - Remarks, readings, photos, the acknowledgement, the staff name and the signature are never copied.
- **Date and time fill themselves:** Open's when the voucher is created; Close's on the CCR's first edit in
  Close (ticking the acknowledgement counts) — not when Open is signed, so the return is dated when the car
  comes back; an exchange stage's on the first edit in it. The copy from Open does not fill them.
- **Rental stages have one Remarks box** (older drafts show their two old boxes joined).
- **Long-Term Passenger has no cargo rows.**
- **Cashcard is Yes / No; the sensors are OK / Faulty / Not fitted.**

**Deploying**

- **No migration**, no new column, no new flag. Rebuild and release as usual.
- **Phones:** they pick up the new service worker on their first visit after the deploy, as before.
- **Saved screen cache:** each phone drops its saved screen cache once: `QUERY_CACHE_BUSTER` v9 → v10
  (a different cache from the shell cache), because the voucher now carries `pdfCurrent`. The first open after the deploy loads from the server, so
  have phones online for it. Queued offline work is not affected.
- **Refusals:** the server can now refuse to email a draft whose PDF is behind its signatures (409
  `PDF_OUT_OF_DATE`), and WhatsApp's PDF fetch (`GET …/pdf?current=1`) refuses the same draft the same way.
  The phone re-issues the PDF once and retries by itself; if that fails it shows why and shares nothing.
  View PDF (no `current`) still opens the stored PDF as is.

**Verified / not verified (2026-11-17)**

- **Verified end to end** (Playwright, `e2e/condition.spec.ts`, dev DB GBWH03V, mailer off, 3 of 3 passed,
  test rows purged), on a phone-sized headless Chrome:
  - **Picker:** shows exactly three forms. A manual voucher asks "Passenger or commercial?". A job with a
    sedan goes straight to the editor as `exchange-passenger`. That job list was a stand-in: the test user
    has no real jobs, so the class rule ran on the phone, but against a stubbed list.
  - **Rental, after Open is signed:**
    - The sheet "Open rental signed" opens, and the voucher stays DRAFT with a stored interim PDF that prints
      Close as pending.
    - Email shows "Email isn't set up — use WhatsApp instead.", and WhatsApp asks for the PDF with
      `current=1` and falls back to a download.
    - Continue → Close is active, filled from Open, with the copy note. The copy was saved before a reload,
      without a Close date or time.
    - Close's date and time are blank right after Open is signed and again after a reload (the note still
      shows); the first Close edit fills both.
  - **Rental, preview and Close:**
    - Preview PDF answers `private` and `no-store`, is watermarked, and includes an answer typed just before.
      Nothing is stored: `pdf_url` is unchanged.
    - Signing Close shows "Voucher generated", the voucher is SIGNED, and its PDF has no pending line.
  - **Offline Close sign:**
    - The sheet says "Signed — will sync", with no View PDF, Email or WhatsApp.
    - Back in the editor, Email and WhatsApp are held with "Signed — will sync…".
    - Back online, the voucher becomes SIGNED with a final PDF, and Email and WhatsApp are offered.
  - **Exchange:**
    - Form 2 Check-out signed first → "Form 2 · Replacement vehicle · Check-out signed", and its PDF prints
      three pending stages.
    - WhatsApp → "Shared from this phone at HH:mm". The share sheet itself was a stand-in.
    - The other three stages, then the final sheet.
  - **Screens at 320 / 375 / 768:** no horizontal overflow on any sheet or stage screen.
- **Unit tests only:**
  - the `PDF_OUT_OF_DATE` re-issue-and-retry on Email, and on WhatsApp (`…/pdf?current=1` refusing a PDF
    behind its signatures; one re-issue, one retry, nothing shared on failure)
  - "Earlier copy sent to …" once a stage is signed after the email
  - Preview PDF held while the draft save is queued or failed
  - a job left with more than one PDF of the same voucher (replay / interleaved issues) keeping only the newest
  - a stored PDF that is not complete being replaced by the fresh render
  - **Issue PDF** after a failed issue, and a reopened draft whose PDF is behind
  - the "Updating the PDF…" hold while an issue is in flight
  - 429 / 413 wording
  - the job attachments list showing only the latest PDF
  - Long-Term forms (31 / 34 rows, sensors), the Commercial forms, and old remarks / cashcard values
  - the query cache bump
- **Not verified — no voucher was created linked to a real job:** the E2E job list was a stand-in (the
  test user has no real jobs). So the vehicle class taken from a real job card, the swap of the voucher's
  PDF in the job's attachments, and the customer email prefilled from the job were not exercised end to
  end. Hand-check on UAT with a real car job and a real van job.
- **Not verified — hand-test on a real phone over https before PROD:**
  - camera capture
  - the native share sheet (WhatsApp actually receiving the PDF)
  - Email with the mailer configured (the harness has it off)
  - the eight walk-around photos on rental Close with damage billing on
  - the one-time cache drop after deploy

**Still to come**

- Part 3: the second CCR.

## 12. Job marking (marking damage from the detailing job)

Phase 1 · spec `docs/superpowers/specs/2026-11-20-job-marking-design.md`.

A CCR can record readings and damage marks from the mobile detailing job form. It writes the same condition
record the job's voucher uses, so the voucher shows the same marks. No migration, no schema change, no new
table and no permission seeding.

### Flags

| Variable | Where | Default | Effect |
|---|---|---|---|
| `JOB_MARKING_ENABLED` | server env | off | `1` / `true` / `yes` / `on`. Turns on the job voucher route: `GET /api/mobile/assignments/[id]/voucher?kind=exchange\|rental` (the job's voucher of that kind of form; `kind` is required, anything else answers 400) and `POST /api/mobile/assignments/[id]/voucher` (find or create it). Off answers 404. |
| `NEXT_PUBLIC_JOB_MARKING_ENABLED` | client, **build time** | off | Shows the Vehicle condition block in the job form. Inlined at **build**, so set it **before `npm run build`**; a restart is not enough. Same value as the server flag. |

Both vehicle-condition flags (section 1) must be on too. Job marking is off whenever either of them is off.
Only the two job-marking flags are in `.env.example`; the two vehicle-condition flags are not listed there —
add them by hand as section 1 describes.

### What a driver sees (flags on)

A **Vehicle condition** block in the Vehicle section of the job form: one chip per stage with its state,
**Mark damage** (the same drawing and mark sheet as the voucher), **No new damage**, and **Open voucher**.

- Marking is never required. It never blocks saving, submitting or completing the job.
- **Open voucher** saves the job form first when it is editable, then opens the voucher.
- The block shows for someone on the job. A caller not on the job gets 404 and sees nothing. A viewer sees
  it read-only. A signed stage is read-only, as on the voucher.
- Flags off: no block, no new network calls, behaviour as before.

### How the voucher comes to exist

On the driver's first tap the server finds the job's draft voucher or creates one, linked to the job
(`src/server/jobMarking/ensureJobVoucher.ts`). One draft per job and form; two phones tapping together get one
voucher (a per-job application lock on the lock pool). A job where marking is never touched gets no voucher.
A draft the driver already started by hand for that job and form is reused.

Which form (`src/lib/jobMarking/jobVoucher.ts`):

- a rental job (Open / Close rental) gets the rental form and is asked short- or long-term once
- any other detailing job gets the Exchange form
- Passenger / Commercial comes from the vehicle type, and is asked only when it is unknown

The block only ever uses a voucher of the job's own kind of form (the phone asks with `?kind=`). A pre-open
check, or a voucher of the other kind linked to the same job, is ignored.

Which stage is selected when the block opens: the collection stage, or the return stage once the job is ready
to return or the visit's vehicle is returned. On a rental job a Close Rental visit opens on **Close rental**.

### Connection limits

Operators will be asked, so plainly:

- **The first tap on a job needs a connection**, because it creates the voucher. After that, **Mark damage**
  works offline exactly as the voucher form does. The phone remembers which voucher the job has (for a day),
  so the block still opens after the app is closed and reopened with no signal.
- **Marks made offline stay on the phone until they sync.** After **Done** the chip reads e.g.
  "1 mark · 1 new · on this phone", and opening **Mark damage** again shows the same marks. The words
  "on this phone" go once the mark is on the server and the stage has been read again.
- **No new damage needs a connection every time.** It reads the server fresh and saves directly; it is never
  queued. With no connection it saves nothing, does not open the sheet, and says
  "No connection. Use Mark damage — it works offline." A one-tap save carries no marks, so it is never sent on
  stale data.
- With no connection and nothing remembered for the job, the block says "Could not load vehicle condition.
  Check your connection." with **Try again**. A stage whose state could not be read shows "Could not check".
- **After the app reloads with no connection, a stage must be loaded once with a connection before marking
  from the job works again.** Until then **Mark damage** answers "Connect once to load this stage. After
  that, marking works offline." and opens nothing. Marks already saved on the phone are kept and still sync.
- Rarely, on a poor connection, **Mark damage** answers "Could not load the latest saved marks. Connect and
  try again." That means a save reached the server (or is still being sent) and could not be read back; the
  sheet stays shut rather than open without those marks. Pressing again once there is signal opens it.

### Known limit (Phase 2)

A job with no replacement vehicle still gets an Exchange voucher whose two Replacement stages stay unsigned.
A voucher started by hand does the same today.

### Rollout order

1. UAT first: set both job-marking flags and both vehicle-condition flags, **rebuild**, run the smoke
   checklist below.
2. PROD can take the code with the flags off (nothing changes). Turn the flags on later with a rebuild.

### Smoke checklist

| # | Check | Expected |
|---|---|---|
| 1 | Open a detailing job, tap **Mark damage** | The voucher is created; the mark sheet opens with the stage's drawing |
| 2 | Add a mark, tap **Done**, then **Mark damage** again | The chip reads "1 mark · 1 new"; the reopened sheet shows the same mark |
| 3 | Tap **Open voucher** | The job saves, the voucher opens, the same mark is on it |
| 4 | Select another stage (the stage from row 2 now has a mark, and **No new damage** is only offered for a stage with nothing recorded), tap **No new damage** | "Saved"; that chip reads "No new damage" and the button is gone for it |
| 5 | Airplane mode, on a job already started: **Mark damage**, add a mark, **Done** | The chip reads "… · on this phone"; **Mark damage** again shows the mark; a second mark keeps the first |
| 6 | Still in airplane mode, on a stage with nothing recorded tap **No new damage** | Nothing saved, no sheet; "No connection. Use Mark damage — it works offline." appears at once and the button is usable again |
| 7 | Back online | The marks from row 5 sync (the Sync screen empties); reopening the job, the chip no longer says "on this phone" and the voucher shows both marks |
| 8 | A Close Rental job, open the Vehicle section | **Close rental** is the selected stage |
| 9 | Flags off | No block in the job form |

### Rollback

Unset both job-marking flags and **rebuild**. Vouchers already created stay ordinary vouchers; there is
nothing to undo in the database.
