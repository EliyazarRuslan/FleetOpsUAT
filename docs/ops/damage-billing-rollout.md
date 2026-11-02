# Close-rental damage billing — rollout runbook

Branch `feat/damage-billing` · spec `docs/superpowers/specs/2026-10-26-damage-billing-design.md`
(Phase 2, Section D). Written with M5 (hardening, 2026-11-02).

## 1. What ships

- **Mobile (CCR, `/m`)**: on the rental **Close** leg, a required **walk-around photo set** (front,
  rear, left, right, dashboard / odometer, fuel or EV gauge, interior cabin, boot / cargo) and a
  **warning lights** question. The close leg cannot be signed until every angle has a shot on the
  server (a shot still uploading keeps the sign button closed with "still uploading"). The set is
  optional on the Open leg. The voucher's cleanliness answer is written through to the condition.
- **Vehicle checks → To assess / Needs manager / Assessments** (`/vehicle-checks`): locked
  close-rental check-ins with something billable. The CCE opens an **assessment** (`DMG-YYYY-NNNNN`):
  the engine prices bodywork (one package per repair type, whole-car cap), panel beating, logo sticker
  removal, fuel / EV, mileage over a typed allowance, cleaning, missing keys / accessories (only if
  present at Open and missing at Close) and warning lights. The CCE edits, removes or adds lines;
  raising a line, a manual line above $0, or pricing a "Price needed" line above **$300** needs a
  **manager** (approve / send back). Broad marks must be put on a panel before Mark ready / Sign.
- **Settle**: the CCE signs (typed signature) → **Settlement Statement PDF** (house style, photo
  evidence) stored in the **private** uploads root → emails it to the customer → a **DRAFT Customer
  Charge** (source `DAMAGE`, amount = subtotal, tax = GST) is created. The CCE records the outcome
  (Accepted / Disputed / Waived — the charge follows), confirms the suggested vehicle status
  (Available / Pending Repair) and can start a BODY_WORK **workshop job** (optionally released to a
  vendor-portal quote).
- **Settings → Damage rate card** (super_admin): edit rates; GST and the "price needed" manager
  threshold shown read-only.

## 2. Prerequisites

- The **vehicle condition engine** is migrated (`scripts/add-vehicle-condition.ts`) on the target
  database — the damage billing migration refuses to run without `fc_vehicle_conditions`.
- `VEHICLE_CONDITION_ENABLED` / `NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED` are on (see
  `docs/ops/vehicle-condition-rollout.md`). With condition capture off there is no way to take the
  walk-around set, so the walk-around sign gate stays off too.
- Customer charges and the vendor portal (`scripts/add-vendor-portal.ts`, which also creates
  `fc_app_settings`) are already live.
- SMTP is configured (`SMTP_*`, `MAIL_FROM`) — the settlement is emailed with the PDF attached.

## 3. Environments

| Step | dev | UAT | PROD |
|---|---|---|---|
| Migration `scripts/add-damage-billing.ts` (DDL + rate-card seed) | pending | pending | **pending** — SSMS + seed |
| Permission seed `scripts/seed-damage-billing-permissions.ts` | pending | pending | **pending** |
| Env flags + **rebuild** | pending | pending | **pending** |
| Rate card filled in Settings | pending | pending | **pending** |
| Smoke test (§7) | pending | pending | **pending** |

Each migration needs explicit sign-off per environment (AGENTS.md → Migrations).

### Migration (dev / UAT)

```bash
npx tsx scripts/add-damage-billing.ts            # dry run: lists statements, schema present?, rate codes to seed
npx tsx scripts/add-damage-billing.ts --apply    # DDL, then seeds every missing DEFAULT_RATES code
```

Creates `fc_damage_rates`, `fc_damage_assessments` (incl. the send-claim columns `send_claimed_at`,
`send_claimed_by`, `mailed_at`), `fc_damage_assessment_lines` (incl. `code`),
`fc_damage_assessment_counters` and `fc_damage_assessment_options`, plus their indexes. Every
statement is guarded; nothing existing is altered or dropped. The seed only inserts rate codes that
are missing — rates ops already edited are kept. The scripts read `.env.local` first, then `.env`.

### Migration (PROD)

The dev Mac cannot SQL-login to PROD. Generate the T-SQL and run it in SSMS:

```bash
npx tsx scripts/add-damage-billing.ts --print-tsql > damage-billing.sql
```

`--print-tsql` is **DDL only** (no DB connection). Seed the rate card afterwards from a host that can
reach PROD (the app server), using the same script: dry run, then `--apply` (the DDL re-runs as no-ops,
then the missing rate codes are seeded). Until seeded, the damage-billing surface answers 404
(rate card not ready).

### Permission seed

```bash
npx tsx scripts/seed-damage-billing-permissions.ts                  # dry run
npx tsx scripts/seed-damage-billing-permissions.ts --apply --no-flip
```

Module `vehicle-checks`: `damage:assess` → cce, admin_team · `damage:approve-raise` (**sensitive**) →
manager · `damage:send` → cce · `damage:outcome` → cce, admin_team. `--no-flip` inserts missing grants
only and never flips an admin's explicit deny. super_admin bypasses and gets no row. Module VIEW is not
granted here. Vehicle status confirm uses the `vehicle-availability` status field permission; workshop
start uses `workshop:check-in`. Self-approval is allowed (a manager who also assesses may approve
their own raise).

### Environment

| Variable | Notes |
|---|---|
| `DAMAGE_BILLING_ENABLED` | server flag; `1` / `true` / `yes` / `on` turns it on |
| `NEXT_PUBLIC_DAMAGE_BILLING_ENABLED` | client flag, inlined at **build** time — set the same value and **rebuild** (a restart is not enough) |
| `PRIVATE_UPLOADS_ROOT` | the signed settlement PDFs live here under `damage-settlements/<assessmentId>/` — **never** SharePoint, never `public/`. Same folder as accident statements: outside the app folder, outside `public/` and `FILE_STORAGE_ROOT`, backed up, survives a rebuild |
| `SMTP_*`, `MAIL_FROM` (`MAIL_REPLY_TO`) | the existing mailer; without it Send fails and nothing changes |

**UAT reads `.env`, not `.env.local`.** Put both flags in `.env` on UAT, then rebuild — the
`NEXT_PUBLIC_` value is baked into the bundle at build time.

### Ops tasks (after the migration)

1. **Fill the rate card** in Settings → Damage rate card (super_admin). Bodywork is seeded from the
   2026-10-23 price list; fuel, EV, mileage, cleaning, keys / accessories and warning lights are seeded
   **blank** ("Price needed") — until filled, every such line must be priced by hand.
2. **GST** (`damage_billing.gst_rate`, default 0.09) and the **"price needed" manager threshold**
   (`damage_billing.price_needed_manager_threshold`, default 300, SGD pre-GST) are read-only in
   Settings. To change one, set it in SQL (`fc_app_settings`, JSON text value):

   ```sql
   MERGE fc_app_settings WITH (HOLDLOCK) AS t
   USING (SELECT N'damage_billing.price_needed_manager_threshold' AS setting_key) AS s
     ON t.setting_key = s.setting_key
   WHEN MATCHED THEN UPDATE SET value = N'300', updated_at = GETDATE()
   WHEN NOT MATCHED THEN INSERT (setting_key, value) VALUES (s.setting_key, N'300');
   ```

   A value outside its range reads as the default. A changed GST rate or rate card makes open
   assessments "out of date": the CCE saves to reprice (a signed one drops back to draft).

### Order

Prerequisites → migration (+ rate-card seed) → permission seed → env flags → **rebuild**
(`npm run build`, then restart) → fill the rate card → smoke test. Pushing alone does not deploy.

## 4. Flag off

With `DAMAGE_BILLING_ENABLED` off (or the schema / rate card missing): no To assess / Needs manager /
Assessments tabs, every `/api/damage-assessments/**` route and the rate-card settings API answer 404,
the Settings rate-card section is hidden, the mobile walk-around card and warning-lights question are
not shown and the close leg signs as before. Server-side permission enforcement is **not** behind the
flag. Private settlement files stay refused by `/uploads` and `/api/media` either way.

## 5. Behaviour worth knowing (M5)

- Broad (coarse) marks with no panel block Mark ready, Sign and Send (`COARSE_MARKS_UNASSIGNED`).
- The send is claimed before the email; a second click gets `SEND_IN_PROGRESS`. If the response says
  "The email went out but the charge was not recorded" (`SEND_NOT_RECORDED`), press Send again: it
  completes the record **without** a second email. A claim whose email never went frees itself after
  10 minutes.
- Outcome Disputed / Waived moves the linked charge; if the charge is already PAID (or WAIVED for a
  dispute) the outcome is refused (`CHARGE_STATE`) — sort the charge out first.
- NO_CHARGE assessments can be **Reopened** to add a manual charge or a mileage allowance.
- No customer on the agreement: the drawer warns and takes a customer code (checked against the
  customer master); Send needs a customer.

## 6. Private file checks

- `curl -I https://<host>/uploads/damage-settlements/<id>/<file>.pdf` (also
  `/uploads/Damage-Settlements/…` and `/uploads/%64amage-settlements/…`) → **404**, never the file.
- `curl -I https://<host>/api/media/damage-settlements/<id>/<file>.pdf` → **404**.
- `curl -I https://<host>/api/damage-assessments/<id>/pdf` without a session → **401**; with a user
  lacking the vehicle-checks damage actions → 403.
- The file exists under `$PRIVATE_UPLOADS_ROOT/damage-settlements/<id>/` and **not** under
  `public/uploads/` or SharePoint.

## 7. Smoke test (after rebuild, flags on)

Use a test plate with a rental voucher.

1. `/m` → Open Rental for the test plate: take a few walk-around shots (optional here), sign.
2. Close Rental: add a NEW scratch on a door and a mark on a broad TOP-view side zone; set fuel two
   eighths lower than at Open; answer **Remote key set = NO** (it was YES at Open) and **Spare tyre =
   NO** (also NO at Open); set **warning lights = On**; cleanliness = dirty.
3. Try to sign straight after taking the last walk-around shot: the gate says "still uploading" until
   it lands, then "Take the walk-around photos…" lists any angle missing. Take all eight, sign with the
   customer — the leg locks.
4. Web `/vehicle-checks?tab=to-assess`: the check-in is listed with its badge. Open it → an assessment
   `DMG-…` opens as DRAFT. Lines: scratch package, fuel + surcharge, cleaning, **missing remote key**
   (not the spare tyre), warning lights. The broad mark's panel picker is highlighted; **Mark ready is
   disabled** ("Choose the panel for mark …"). Pick the panel → Save → the scratch package covers it.
5. Price any "Price needed" line at ≤ $300 → no manager. Price one at $450 (reason required) → the
   button reads **Save & send to manager** → status PENDING_MANAGER.
6. As a **manager** (Needs manager tab): approve → READY. (Or Send back with a note → DRAFT with the
   note shown.)
7. As the CCE: **Sign** → View PDF opens: grouped charges, no per-panel price, photo refs match the
   photo pages, mark photos then the walk-around set.
8. **Send to customer** (customer email prefilled) → toast "Sent — a draft customer charge was raised";
   status SENT; Settlement card shows the charge `CC-…` as **DRAFT** under Customer charges. Pressing
   Send twice quickly sends one email.
9. Record the outcome: **Disputed** with a note → the charge moves to DISPUTED. (On another test
   assessment: **Waived** → the charge moves to WAIVED.)
10. Vehicle status card: suggested **Pending Repair** → Confirm → the availability register shows
    Pending Repair for the plate.
11. **Start workshop job** (workshop name, optional vendor) → a BODY_WORK job appears under Workshop
    (and the vendor portal quote if a vendor was picked); a second start answers "already started".
12. A clean return (no damage, full fuel): opening it closes as **NO_CHARGE**; **Reopen** → DRAFT;
    add a mileage allowance or manual line.
13. Run the private file checks (§6).
14. Clean up: waive / note the test charge and job ids for cleanup.

## 8. Rollback

Turn both flags off and **rebuild**: every damage-billing surface disappears (404s, tabs and mobile
cards hidden) and the close leg signs without the walk-around gate. Charges already created stay as
ordinary DRAFT/SENT customer charges; workshop jobs stay. The tables, rate card and private PDFs stay
(nothing reads them with the flag off); do not delete the PDFs — they are the customer record.
