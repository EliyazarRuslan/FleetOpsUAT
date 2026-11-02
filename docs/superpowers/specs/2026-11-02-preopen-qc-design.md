# Pre-Open Readiness & QC Sign-off — Design

Phase 2, Section E. Reuses the vehicle condition engine (B), the walk-around set and panel map (D), the
accident booking-hold pattern (C), and the workshop / vendor-portal dispatch (A).

## 1. Goal

Before a vehicle goes out on any rental, field staff run a **pre-open check** on the phone. The office
tracks the prep work it raises. A **QC Lead** verifies every item and signs the vehicle off as
**Ready for Delivery**. Until then, the delivery is **blocked** (manager can override, audited). The
signed check becomes the condition baseline for that rental's check-out.

## 2. Decisions

User, 2026-11-02:
1. **All rentals** (short and long term) need a QC-passed pre-open before delivery.
2. **Block with manager override** — reason required, audited — exactly like the accident hold.
3. New built-in role **`qc_lead`** (Rick, Lucia; either signs). Assigned in Settings.
4. **Stage 1 on the phone** by field staff, offline-capable; the office views it on the web.

Design calls (flag in review):
- E1 **One sign-off covers one handover.** A QC-passed check is *consumed* by the next rental
  check-out / exchange-out / Open Rental "Delivered" for that plate; the next rental needs a new check.
  A check also lapses if the vehicle is checked in again before it is used.
- E2 **Rollout safety: enforcement setting** `preopen.enforcement` = `warn` | `block` (default `warn`),
  so turning the flag on does not stop deliveries on day one while no vehicle has a check yet.
- E3 Stage 1 is a **voucher template** (`pre-open-check`) so it inherits offline drafts, live photos,
  the diagram, walk-around set and PDF. Its condition uses role `CHECKLIST` (no change to the live
  condition CHECK constraint); the pre-open is identified by the voucher type.
- E4 **Stage 1 edits stay on the phone**; the web shows Stage 1 read-only and edits Stage 2 (actions)
  and Stage 3 (QC). Voucher signing today is mobile-only and creator-scoped.
- E5 QC sign-off is **typed** ("Signed by <name>", time) like the damage settlement — no web pad exists.
- E6 Replacement-vehicle assigns are **not** blocked (not a rental delivery); exchange-out is.

## 3. Stage 1 — Pre-check (mobile, template `pre-open-check`)

Sections (all required signatures are STAFF; a section with the condition carries the signature so the
condition locks on sign):
- **Bodywork & exterior** — condition (role CHECKLIST, diagram + marks with photos), required
  walk-around set (8 shots), "Bodywork touch-up needed" / "Panel alignment issue" flags.
- **Interior & cabin** — seats, upholstery, roof lining, carpet, dashboard: each OK / Needs cleaning /
  Needs refurbishment; odour/hygiene OK / Needs treatment.
- **Tyres** — per wheel (FL, FR, RL, RR, spare): DOT week/year (4 digits WWYY), tread depth mm, sidewall
  OK / Damaged. Auto-flag: tyre older than 5 years (setting), tread < 1.6 mm (legal) or < 3 mm (setting,
  "replace soon"), sidewall damaged.
- **Breakdown & emergency kit** — spare tyre or repair kit, jack, wheel nut key, warning triangle:
  Present / Missing.
- **Operational & electrical** — headlamps, indicators, brake lights, interior lights: OK / Fault;
  dashboard warning lights None / On (+ which); fluid leak, unusual engine noise / idling: None / Seen
  (+ note).
- **Action items** — free-text extra items with an optional photo.
- **Sign** (field staff) → status SUBMITTED.

## 4. Data model (`scripts/add-preopen-qc.ts`, guarded idempotent DDL; app no-ops until schema present)

**`fc_preopen_checks`** — one per submitted pre-open voucher.
`id`, `ref` (`POC-YYYY-NNNNN`), `voucher_id` UNIQUE, `condition_id`, `vehicle_number`, `status`
(`SUBMITTED → IN_PREP → READY_FOR_QC → QC_PASSED | QC_FAILED`; `LAPSED`, `CONSUMED`), `submitted_by`,
`submitted_at`, `qc_signed_by_user_id`, `qc_signed_at`, `qc_note`, `qc_pdf_url`, `consumed_by_kind`
(RENTAL_CHECK_OUT / EXCHANGE / DELIVERED / OVERRIDE), `consumed_ref`, `consumed_at`, `row_version`.

**`fc_preopen_actions`** — Stage 2 work items.
`id`, `check_id`, `source` (DERIVED / MANUAL / QC), `category` (BODYWORK / INTERIOR / TYRES / KIT /
ELECTRICAL / OBSERVATION / OTHER), `label`, `field_ref`, `mark_ids` JSON, `status` (OPEN / IN_PROGRESS /
DONE / WAIVED), `assignee_note`, `done_note`, `done_by_user_id`, `done_at`, `verified_by_user_id`,
`verified_at`, `workshop_job_id`, `sort`.

**`fc_preopen_events`** — audit trail (created, action changes, QC pass/fail, override, consumed, lapsed).

Counter table for refs as in damage billing.

## 5. Stage 2 — Preparation log (web)

- Actions are **derived on submit** from Stage 1: NEW bodywork marks (grouped by panel), interior items
  marked "needs…", tyre auto-flags, missing kit, light faults, warning lights, leaks/noise, free-text
  items. Ops can add manual actions.
- Each action: Open → In progress → Done (note required) or Waived (reason, `preopen:waive-action`).
- **Send to workshop**: an action (or several) can start a workshop job (repair type mapped:
  BODY_WORK / GENERAL_REPAIR; optional vendor → vendor-portal quote), reusing `checkInWorkshopJob` +
  `assignVendor`; the job id is stored on the actions.
- When every action is Done or Waived → READY_FOR_QC. A check with no actions goes straight to
  READY_FOR_QC.
- Vehicle availability: suggest **Pending QC** while in prep (CCE confirms, via `patchVehicleAvailability`).

## 6. Stage 3 — QC Lead audit (web)

- **QC queue** (`/pre-open?tab=qc`): READY_FOR_QC checks. The QC Lead opens Stage 1 (read-only evidence)
  beside the actions list and ticks each action **Verified** (or re-opens it with a note → back to
  IN_PREP).
- **Sign-off gate**: all actions Verified → "Ready for Delivery" (typed signature) → QC_PASSED, QC Log
  Summary PDF generated (private bucket `preopen-qc`, never SharePoint), vehicle suggestion Available.
- **Fail**: QC_FAILED with note → new actions can be added → IN_PREP.

## 7. Delivery block

`guardPreOpen(user, plate)` beside `guardBooking` at: Command Center Add job (OPEN_RENTAL lane / RETURNS
outgoing vehicle), web Open Rentals check-out and exchange (incoming vehicle), mobile Rentals hand-out
and exchange, and mobile detailing **Delivered** on an Open Rental job.
- Valid = latest check for the plate is QC_PASSED, not consumed, not lapsed.
- Missing / not passed → `warn` mode: alert, booking proceeds, event logged; `block` mode: 409
  `PREOPEN_REQUIRED` with `canOverride`; web override with reason (10–500) needs `preopen:override`
  (manager); phone shows "ask the office" (no override on the phone), like the accident hold.
- Override audit is written before the booking (fail → 503, nothing booked).
- **Consumption** (E1): the successful check-out / exchange-out / Delivered marks the check CONSUMED in
  the same transaction where possible (or right after, idempotent on the rental ref). A CHECK_IN of the
  plate lapses any unconsumed passed check.

## 8. Baseline overlay

The QC-passed pre-open's marks become the **baseline for the rental's Open Rental check-out**: when the
open leg's condition is created, marks from the plate's latest QC-passed, unconsumed pre-open are carried
in as PRE_EXISTING (extends the baseline lookup, which today serves only CHECK_IN). The rental's close
leg still compares against its own open leg, so pre-open damage is never billed (D).

## 9. Permissions (Access Control v2, seed `--no-flip`)

New module `pre-open`: view (cce, admin_team, traffic_controller, manager, qc_lead), `preopen:manage-actions`
(cce, admin_team), `preopen:waive-action` (cce, manager), `preopen:workshop` (cce, admin_team),
`preopen:qc-sign` **sensitive** (qc_lead), `preopen:override` **sensitive** (manager). Mobile: any mobile
user may file a pre-open (template available in Vehicle Vouchers).

## 10. Settings

`preopen.enforcement` (warn/block, default warn), `preopen.tyre_max_age_years` (5),
`preopen.tread_replace_mm` (3.0; legal minimum 1.6 is fixed). Flag `PREOPEN_QC_ENABLED` /
`NEXT_PUBLIC_PREOPEN_QC_ENABLED` (default off; off = no change anywhere).

## 11. Milestones

- **M1 Foundation**: DDL + probe + script, role `qc_lead` in every role list, catalog module + seed,
  settings, flag, `pre-open-check` template (flag-gated), action-derivation rules (pure, tested).
- **M2 Mobile Stage 1**: template UI (tyre grid with DOT input + auto-flags), required walk-around,
  submit → check row + derived actions (server), offline.
- **M3 Web Stage 2 + 3**: `/pre-open` page (Prep / QC / All tabs), actions, workshop dispatch, QC audit,
  sign-off, QC Log PDF, availability suggestion.
- **M4 Block + consumption + baseline**: guard at every enforcement point, override, warn/block mode,
  consumption + lapse, baseline carry into the open leg, vehicle history rows.
- **M5 Hardening**: security + correctness reviews, react-doctor 100, runbook
  `docs/ops/preopen-qc-rollout.md`.

## 12. Out of scope

Maximo sync of prep work (2.6); digital agreement issuance (2.7) — when built, it reuses the same guard.
