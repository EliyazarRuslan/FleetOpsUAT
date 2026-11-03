# Vehicle Condition (Digital Checklist Engine) — Design

Phase 2, Section B — the shared condition engine reused by D (close-rental damage billing) and E (pre-open QC).
Date: 2026-10-21. Status: APPROVED (user decisions 2026-10-21). Bar: outstanding UX, react-doctor 100, top security, offline-safe.

## 1. Goal

When a CCR hands a vehicle out, takes it back, swaps it, or a CCE checks it, they record its condition **inside the voucher form** they already use: tap damage on a 2D diagram (exterior + interior), set severity, attach photos per mark, confirm fuel/EV and odometer (prefilled from their Start/handover readings), and both parties sign. Check-in automatically compares against the vehicle's check-out baseline and flags new damage and fuel/mileage shortfall. The signed PDF (with diagram and photos) is saved to the job and emailed to the customer. Everything works offline and syncs later. Staff can search every check by plate, chassis or agreement.

## 2. Decisions (2026-10-21)

| # | Decision |
|---|---|
| D1 | Diagrams: **Car** (sedan, hatchback), **SUV/MPV**, **Van** (incl. electric van), **Truck/Pickup**. Bus, motorcycle, others → generic outline + photo-only marks for now. |
| D2 | The condition check lives **inside the mobile voucher forms** as a new "Vehicle condition" block on the sections that hand a vehicle over or check it. |
| D3 | Customer copy: **email**, address prefilled from the job/customer record and editable at signing; plus a **Share** button (native share sheet — WhatsApp etc. — sends the PDF file itself). No WhatsApp API, no SMS. |
| D4 | Stay on the `/m` web app (no React Native/Flutter). |
| D5 | Photos are **stamped on the server** with date/time (SGT), GPS, plate and inspector; the unstamped original is kept. |
| D6 | **Signing works offline** and syncs when back online. |
| D7 | Severity: **Minor / Major** (user requirement wording). |

## 3. What exists (reuse) and what is missing

Reuse: voucher templates/registry (`src/lib/vehicleVouchers`), editor (`src/app/m/(app)/voucher-forms/**`), sign/generate/PDF (`src/server/vehicleVoucherForms/**`, `src/server/pdf/houseStyle.ts`), draft autosave + offline queue (`useVoucherDraft`, kind `voucher-draft`), idempotent photo upload (`/api/mobile/photos` with `clientPhotoId` + server-side tag linking like `readingKey`), readings (`src/server/vehicleReadings`), mailer with attachments + send-route pattern (`src/server/vendorPortal/customerEmail.ts`), legacy diagram coordinate model (`src/components/inspection/VehicleDiagram.tsx`: views + normalised 0–1 pins), `lib/format/vehicleType.ts` normaliser, `VEHICLE_FLEET_JOIN` on the card query.

Missing (built here): structured condition storage; diagrams per vehicle type incl. interior; mark UI; baseline comparison; per-leg lock (today an Open-signed rental leg stays editable — bug); offline sign/generate; mobile readings read; one-shot GPS; photo stamping; diagram in PDF; customer email + share; admin search; vehicle-history entry; SWOP replacement-section prefill fix (today both sections prefill the customer plate — bug).

Unused legacy tables (`inspections`, `damage_records`, `inspection_photos`, `rental_events`) have 0 rows on dev/UAT and are **not** reused; the legacy web inspections module is left untouched.

## 4. Where condition appears (template change)

`VoucherSection` gains optional `condition?: { role: 'CHECK_OUT' | 'CHECK_IN' | 'CHECKLIST'; vehicle: 'PRIMARY' | 'REPLACEMENT'; baselineFrom?: string /* section key in same voucher */ }`.

| Template | Section → condition |
|---|---|
| ST/LT rental (commercial/passenger) | `open` → CHECK_OUT PRIMARY · `close` → CHECK_IN PRIMARY, baseline = `open` (same voucher) else the vehicle's latest locked CHECK_OUT |
| SWOP (commercial/passenger) | `customer-vehicle` → CHECK_IN PRIMARY (baseline = latest locked CHECK_OUT of that plate) · `replacement-vehicle` → CHECK_OUT REPLACEMENT |
| CCE checklist (van/passenger) | `vehicle` → CHECKLIST PRIMARY (no baseline compare; shows last known marks as reference) |
| Spare key | none |

## 5. Data model (idempotent script `scripts/add-vehicle-condition.ts`, guarded DDL; app no-ops until `hasVehicleConditionSchema`)

`fc_vehicle_conditions` — one per (voucher, section):
`id NVARCHAR(100) PK` (client-minted UUID → offline idempotency), `voucher_id` FK, `section_key`, `role` CHECK(CHECK_OUT/CHECK_IN/CHECKLIST), `vehicle_number`, `chassis_no` NULL, `agreement_no` NULL, `job_id` NULL, `visit_seq` NULL, `diagram_type` CHECK(CAR/SUV_MPV/VAN/TRUCK_PICKUP/GENERIC), `odometer_km INT NULL`, `energy` CHECK(FUEL/EV) NULL, `fuel_eighths TINYINT NULL` (0–8), `battery_pct TINYINT NULL` (0–100), `cleanliness` NULL, `remarks NVARCHAR(1000) NULL`, `gps_lat/gps_lng DECIMAL(9,6) NULL`, `gps_accuracy_m INT NULL`, `gps_status` CHECK(OK/DENIED/UNAVAILABLE), `inspector_mobile_user_id`, `inspector_name`, `captured_at`, `baseline_condition_id NULL`, `locked_at NULL` (set when the section's signatures complete), `created_at/updated_at`. Unique (voucher_id, section_key).

`fc_vehicle_condition_marks`:
`id NVARCHAR(100) PK` (client UUID), `condition_id` FK, `view` CHECK(TOP/FRONT/REAR/LEFT/RIGHT/INTERIOR), `x/y DECIMAL(6,4)` (0–1), `zone` NVARCHAR(40) (computed from position, e.g. "Front bumper"), `damage_type` CHECK(SCRATCH/DENT/CRACK/CHIP/STAIN/TEAR/MISSING/OTHER), `severity` CHECK(MINOR/MAJOR), `note NVARCHAR(300)`, `status` CHECK(NEW/PRE_EXISTING/RESOLVED), `baseline_mark_id NULL`, `created_at`.

`fc_vehicle_condition_photos`:
`id NVARCHAR(100) PK` (= clientPhotoId), `condition_id` FK, `mark_id NULL` FK, `kind` CHECK(MARK/WALKAROUND/DASHBOARD/OTHER), `angle NVARCHAR(30) NULL` (for D's walkaround set), `url` (stamped, `^/uploads/` or accepted stored pattern), `original_url`, `taken_at`, `gps_lat/lng NULL`, `created_at`.

Voucher additions: `fc_vehicle_voucher_forms.agreement_no NULL`, `customer_email NULL`, `sent_at NULL`, `sent_to NULL`, `section_locks NVARCHAR(MAX) NULL` (JSON map sectionKey → lockedAt, enforced server-side).

Indexes: conditions (vehicle_number, role, locked_at DESC) for baseline lookup; (agreement_no), (chassis_no), (captured_at) for admin search.

## 6. Behaviour

1. **Prefill** (server, at voucher create + a refresh endpoint): plate/model per section vehicle (PRIMARY = job vehicle, REPLACEMENT = `replacementVehicle`/model — fixes SWOP bug), diagram type from `fc_fleet_listing.vehicle_type` via `vehicleType.ts` (fallback template `vehicleClass`), agreement no + customer email (job `user_email` → `fc_agreements` by plate → `fc_customers.email`), latest readings for the visit (new mobile GET `/api/mobile/assignments/[id]/readings`; odometer + fuel eighths + battery %).
2. **Baseline**: CHECK_IN section loads baseline (same-voucher open section, else latest locked CHECK_OUT for the plate within 400 days) → baseline marks shown as **pre-existing** (muted pins); CCR can mark a pre-existing item RESOLVED; new marks are NEW. Comparison panel: new damage count (Major/Minor), fuel shortfall in eighths / EV % drop, km driven.
3. **Marks**: tap a view → pin → bottom sheet: damage type, severity, note, photos (≥1 required for MAJOR). Pins draggable to adjust, keyboard-addressable list of marks below the diagram (accessibility), zone auto-labelled.
4. **Lock**: when a section's required signatures complete (server-side in `addSignature`), its condition row + that section's form fields lock (`section_locks`) — later PATCHes of locked keys are rejected 409 `SECTION_LOCKED`. Fixes the editable-baseline bug.
5. **Offline**: condition + marks autosave into the existing voucher draft queue (separate queue kind `vehicle-condition`, idempotent by client ids); photos queue with `clientPhotoId` and tags `{ conditionId, markId, kind }` so the server links them after replay; signatures: the signature PNG is queued as a photo upload (`kind: signature`, clientPhotoId) and the sign call is queued with `clientSignatureId` + the photo's deterministic key; server accepts sign when the signature file exists (replay order guaranteed by queue). Generate is queued last; UI shows "Signed — will sync" and the customer copy step waits for connectivity.
6. **GPS**: one-shot `getCurrentPosition` helper (8 s timeout, `maximumAge` 60 s) at condition start and at each signature; denial/unavailable recorded, never blocks.
7. **Photo stamp**: on upload of condition photos (category `vehicle-condition`), the server uses `sharp` to composite a bottom band: `DD Mon YYYY HH:mm SGT · GPS 1.3521,103.8198 ±12 m · SNB4821K · Ahmad (CCR)`; stores stamped + original; EXIF orientation respected; max 2560 px long edge.
8. **PDF**: after each section's fields, a "Vehicle condition" block: diagram per view with numbered pins (pre-existing grey, new Minor amber, new Major red), mark table (no., view/zone, type, severity, status, note), readings + comparison, then mark photos (contact sheet, captions with mark no.). Diagram drawn with pdf-lib `drawSvgPath` from the same outline paths as the UI (single source of truth in `src/lib/vehicleCondition/diagrams/*`).
9. **Customer copy**: after generate, a "Send customer copy" step: email (prefilled, editable, required valid email to send; can skip with reason) → server sends PDF attachment (rate-limited, audited, `sent_at/sent_to` saved); Share button uses the Web Share API with the PDF file (fallback: download).
10. **Admin**: web `Vehicle checks` page (`/vehicle-checks`): search by plate / chassis / agreement / date range / role / has-new-damage; detail drawer with diagrams, marks, photos, readings, signatures, PDF link; entries appear in Vehicle History timeline (`src/server/vehicleHistory`).

## 7. Security & robustness

- Mobile routes: existing mobile auth + ownership (caller's voucher) checks; condition ids are client UUIDs validated as UUID v4 and must belong to the voucher on every write (no cross-voucher writes); 404 on foreign ids.
- All coordinates/enums/lengths zod-validated; marks ≤ 60 per condition, photos ≤ 40 per condition, notes ≤ 300 chars; control chars stripped (PDF safety lesson).
- Locked sections immutable server-side; audit rows for create/lock/send.
- Photo stamping never trusts client metadata for time (server clock), GPS from the condition row/photo field validated ranges.
- Stamp provenance: the stamped time is the server clock; the stamped GPS is client-reported (range-validated, not verified) and is evidence of what the phone said, not proof of location. Staff views show the photo's server `takenAt` as the evidence time and label the condition's `capturedAt` as device time.
- Cross-voucher baseline (a CHECK_IN's baseline from another voucher — the plate's latest locked CHECK_OUT): shown in full only when the caller is on this voucher's job (callerJobAccess OK). A manual voucher, or one whose job the caller is not on, gets mark id / position / zone / type / severity / status only — no note, no readings (odometer, fuel, battery), no inspector, agreement, GPS or remarks — and the compare runs on that limited baseline so deltas cannot leak readings. Same-voucher baselines (rental close ← open) are always full.
- Customer email: zod email, max 3 recipients, rate limit per mobile user, CR/LF stripped, no other customer data in the body; send logged.
- Admin page: deny-by-default `vehicle-checks` module view; legacyRoles explicit (M1 lesson).
- Real-DB concurrency tests for lock vs PATCH races and offline replay duplicates.

## 8. Out of scope (later sections)

Damage pricing / settlement / walkaround photo set (D), QC lead workflow (E), digital agreements upload & e-sign (2.7), Maximo.
