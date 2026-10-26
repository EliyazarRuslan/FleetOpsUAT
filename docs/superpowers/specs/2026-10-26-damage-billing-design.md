# Close-Rental Damage Billing — Design

Phase 2, Section D. Builds on the vehicle condition engine (Section B,
`2026-10-21-vehicle-condition-design.md`): marks, baseline compare, stamped photos, signed legs.

## 1. Goal

When a rental closes, the CCR records the vehicle's condition on the Close Rental voucher as today,
plus a required walk-around photo set and a few extra checks; the customer signs the **condition**
record on the phone. In the office a CCE opens the check-in, gets an **auto-priced settlement**
(bodywork, stickers, fuel, mileage, cleaning, keys/accessories), adjusts it, signs it and emails a
**Settlement Statement PDF** with photo evidence to the customer. Sending creates a DRAFT Customer
Charge; the CCE then confirms the suggested vehicle status and can start a workshop job.

## 2. Decisions

User, 2026-10-26:
1. **CCE prices later.** Nothing priced on site; the customer signs condition only. CCE may lower a
   line with a reason; raising above the engine price needs a manager.
2. **Editable rate card** in Settings. Bodywork list seeded (price list 2026-10-23); fuel, mileage,
   cleaning, keys/accessories seeded with **no rate** → shown as "Price needed" lines until ops fills them.
3. **List prices are pre-GST**; settlement shows subtotal, GST 9 %, total. GST rate is a setting.
4. **Vehicle status is suggested, CCE confirms** — Available when clean, Pending Repair when damage
   needs a workshop, with a one-click "Start workshop job" that can go to the vendor portal.

Earlier (2026-10-23), unchanged:
- Itemise damaged panels with photo refs; price as a **package per repair type** (scratch panels ×
  rate, dent panels × rate, panel beating); **never per-panel prices on the customer document**.
- Whole-car cap: charge = lower of panels × rate vs whole-car price (dent whole-car price if any dent);
  more than 6 panels → whole car.
- Worst damage per panel counts; check-out marks (PRE_EXISTING) are never charged.
- Make → Japanese/Asian vs Continental table, editable by the CCE per assessment. **Vans and
  lorries (diagram VAN / TRUCK_PICKUP) always use the Asian table, whatever the make** (user, 2026-10-26).
- Continental panel beating and rims → workshop quote (vendor portal) + 50 % markup, not the rate card.
- Deposit stays in AX; FleetOps only raises the charge.

Assumed here (flag in review):
- A1 **Customer acceptance is recorded by the CCE** (Accepted / Disputed / Waived) — no customer portal.
- A2 **Mileage allowance is typed per assessment** (no allowance exists on `fc_agreements`).
- A3 The CHIP type prices as a scratch and CRACK on a body panel as a dent; STAIN/TEAR (interior) and
  MISSING become "Price needed" lines.
- A4 **Asian panel beating** (+$50/panel "if required") is a CCE toggle per dented panel, off by default.
- A5 A new availability status **"Pending Repair"** is added to the vocabulary.

## 3. What exists (reuse) and what is missing

| Need | Exists | Missing |
|---|---|---|
| New vs pre-existing marks | mark `status` NEW/PRE_EXISTING/RESOLVED, `store.carry.ts` | — |
| Panel for a mark | zone **label** stored (`route.ts:84`), diagram defs | label → panel id map; physical-panel dedupe across views |
| Fuel / km | `compare.ts` fuelShortfallEighths, evDropPct, kmDriven | allowance input, rates |
| Keys / accessories / cleanliness | Close voucher `form_data` (remoteKeySet, digitalCard, spareTyre, carJackTools, breakdownSign, floorMats, cleanliness) | read into assessment |
| Warning lights | — | new Close voucher field |
| Walk-around photos | photo `kind` WALKAROUND + `angle` column | mobile capture, required set |
| Make | `fc_fleet_listing.model` free text | brand → table parser |
| Charge | `insertCharge` (single amount, DRAFT), statuses DRAFT→SENT→PAID | source type `DAMAGE` |
| Email + PDF | mailer attachments, `houseStyle.ts`, quotation send route pattern | settlement PDF + send |
| Status / workshop | `PATCH /api/vehicle-availability`, `POST /api/workshop`, `assignVendor` | "Pending Repair" value |
| Manager gate | sensitive catalog action pattern (accidents `override-hold`) | `damage:approve-raise` |

## 4. Mobile changes (CCR)

- **Walk-around set** on the Close Rental condition section: Front, Rear, Left, Right, Dashboard /
  odometer, Fuel or EV gauge, Interior cabin, Boot / cargo. Live camera, stamped like mark photos,
  stored as `kind=WALKAROUND`, `angle=<code>`. Required before the close leg can be signed (offline
  queue rules unchanged). Optional on Open Rental (gives a richer baseline).
- **Warning lights** question on the Close voucher (None / On — with note + photo).
- The voucher's cleanliness answer is written to the condition's `cleanliness` column too.
- Flag: `DAMAGE_BILLING_ENABLED` / `NEXT_PUBLIC_DAMAGE_BILLING_ENABLED` (default off). Flag off = no change.

## 5. Data model (`scripts/add-damage-billing.ts`, guarded idempotent DDL; app no-ops until schema present)

**`fc_damage_rates`** — the rate card.
`id`, `code` UNIQUE (e.g. `BODY_SCRATCH_ASIAN`), `category` (BODYWORK / STICKER / FUEL / MILEAGE /
CLEANING / KEYS / ACCESSORY / OTHER), `price_table` (ASIAN / CONTINENTAL / ANY), `label`, `unit`
(PANEL / WHOLE_CAR / EIGHTH / PCT / KM / EACH / FLAT / BAND), `rate DECIMAL(12,2) NULL` (NULL = price
needed), `band_min`/`band_max` (sticker bands), `active`, `sort`, `updated_by_user_id`, `updated_at`.

**`fc_damage_assessments`** — one per CHECK_IN condition.
`id`, `condition_id` UNIQUE, `voucher_id`, `vehicle_number`, `agreement_no`, `customer_code`,
`customer_name`, `price_table`, `mileage_allowance_km NULL`, `status`, `subtotal`, `gst_rate`,
`gst_amount`, `total`, `needs_manager BIT`, `manager_approved_by/at`, `signed_by_user_id/at`,
`pdf_url`, `sent_to`, `sent_at`, `charge_id`, `outcome_note`, `suggested_status`,
`confirmed_status`, `workshop_job_id`, `created_*`, `updated_at`, `row_version`.

Status: `DRAFT → (PENDING_MANAGER →) READY → SENT → ACCEPTED | DISPUTED | WAIVED`, plus `NO_CHARGE`
(nothing billable, closes immediately).

**`fc_damage_assessment_lines`**
`id`, `assessment_id`, `kind` (SCRATCH / DENT / PANEL_BEATING / WHOLE_CAR / STICKER / FUEL /
FUEL_SURCHARGE / MILEAGE / CLEANING / KEYS / ACCESSORY / WORKSHOP_QUOTE / MANUAL), `label`,
`mark_ids` (JSON), `panel_ids` (JSON), `quantity`, `unit_rate NULL`, `engine_amount NULL`,
`amount NULL`, `adjust_reason NULL`, `raised BIT`, `sort`.

## 6. Pricing engine (pure, `src/lib/damageBilling/engine.ts`)

Input: NEW marks (label, view, damage type), the diagram type, compare output, voucher checklist
answers, rate card, price table, allowance, Asian panel-beating toggles. Output: lines + totals.

1. **Panels.** Map each NEW mark's zone label → panel id for its diagram type
   (`panels.ts`: bonnet, roof, bumpers, wings, doors, quarters, boot/tailgate/rear-doors, side
   skirts, sliding door, cargo panel, bed side…). The same panel seen on several views (e.g. bonnet
   on Front/Left/Top) is **one panel**. TOP-view `side-l/-r` and generic "sections" are coarse → the
   CCE assigns the panel on screen before pricing.
2. **Non-panel zones** (glass, lamps, mirrors, grille, plate, wheels/rims, interior) → MANUAL "Price
   needed" lines, except rims → WORKSHOP_QUOTE.
3. **Worst per panel:** DENT (or CRACK) beats SCRATCH (or CHIP).
4. **Bodywork package:** scratch panels × scratch rate, dent panels × dent rate (+ Asian panel
   beating × toggled panels). If panels > 6, or whole-car price is lower, one WHOLE_CAR line (dent
   whole-car price when any dent). Continental panel beating → WORKSHOP_QUOTE.
5. **Fuel:** shortfall eighths × FUEL rate + FUEL_SURCHARGE flat (the voucher's "$25 + GST plus
   top-up" footnote); EV: drop % × EV rate. Overfill never credits.
6. **Mileage:** max(0, kmDriven − allowance) × MILEAGE rate; no allowance → no line.
7. **Cleaning / keys / accessories / warning lights:** from checklist answers → lines at rate or
   "Price needed".
8. Lines with no rate keep `amount = NULL`; the settlement cannot be signed while any line is NULL
   (CCE prices or removes it).
9. GST = round2(subtotal × gst_rate).

## 7. CCE screen (web)

- **Vehicle checks → "To assess" tab**: locked CHECK_IN conditions with new damage, fuel shortfall,
  dirty, missing items or km over allowance, without an assessment. Badge count.
- **Assessment drawer**: diagram + photos left; lines right, grouped by type, photo refs per line.
  Price table switch, allowance input, panel-beating toggles, per-line edit (lower → reason
  required; raise → reason + `needs_manager`), add manual line, remove line (reason).
- **Manager**: `PENDING_MANAGER` items in the same tab ("Needs manager" filter); approve / send back.
- **Sign & send**: CCE signs → PDF rendered → email dialog (customer email prefilled, editable,
  CC up to 5) → status SENT, DRAFT Customer Charge created (source `DAMAGE`, amount = subtotal,
  tax = GST, description = assessment ref).
- **Outcome**: Accepted / Disputed (note) / Waived (reason).
- **Vehicle status card**: suggestion (Available if no bodywork lines, else Pending Repair) →
  Confirm; "Start workshop job" (BODY_WORK) with optional vendor → vendor portal quote.

## 8. Settlement Statement PDF

House style (`houseStyle.ts`). Header: ref `DMG-YYYY-NNNNN`, plate, make/model, agreement, customer,
check-out and check-in dates. Readings table (out / in / difference). Charges **grouped by repair
type** with the list of affected panels and photo refs — no per-panel price. Fuel, mileage, cleaning,
items. Subtotal, GST, total. Photo evidence: NEW-mark photos then walk-around set (cap 24). CCE
signature + name + date; acceptance note and contact line. Stored in the private uploads root
(customer data, not SharePoint).

## 9. Permissions (Access Control v2, seed with `--no-flip`)

Module `vehicle-checks`: `damage:assess` (cce, admin_team), `damage:approve-raise` **sensitive**
(manager), `damage:send` (cce), `damage:outcome` (cce, admin_team). Settings rate card:
super_admin (settings rule). Status confirm reuses `vehicle-availability` field permission; workshop
start reuses `workshop:check-in`.

## 10. Security & robustness

- Server recomputes engine lines on every save; client amounts are proposals only; raised amounts
  re-flag `needs_manager`.
- Assessment rows locked at SENT (`row_version` optimistic concurrency).
- One assessment per condition (unique); charge creation and status flip in one transaction.
- Email: same-origin, JSON-only, zod, 20/h/user, recipients audited, PDF attached from private root.
- Every price change audited (old, new, reason, user).

## 11. Milestones

- **M1 Foundation**: DDL + probe, rate card table + seed + Settings section, panel map, engine
  (pure, table-tested against the price list), permissions catalog + seed, flag.
- **M2 Mobile capture**: walk-around set, warning lights, cleanliness write-through, offline queue.
- **M3 CCE assessment**: To assess tab, drawer, edits, manager approval.
- **M4 Settle**: PDF, send + charge, outcome, status suggestion + workshop start.
- **M5 Hardening**: security + correctness reviews, react-doctor 100, E2E, runbook
  `docs/ops/damage-billing-rollout.md`.

## 12. Out of scope

Customer self-service acceptance portal; AX deposit deduction; SMS/WhatsApp (later, with 2.7);
Maximo sync of damage (2.6); pre-open QC (Section E) — E reuses the rate card's panel map and the
walk-around set.
