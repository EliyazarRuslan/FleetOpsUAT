# Accident Management (Phase 2 — scope B + E) — Design

Date: 2026-10-23 · Branch `feat/accident-management` (off uat/main b3a5c609) · Owner: Eliyazar

## 1. Goal

Replace the paper GIA "Singapore Accident Statement" (SAS, vJun2022) and the spreadsheet-shaped
accident register with one accident case per incident: captured on mobile by the CCR with the
driver, tracked through repair and insurance to closure, visible on the vehicle, and able to warn
or block bookings of a damaged vehicle.

Scope document mapping (GBCR_FleetOps_Project_Scope_V1.2 – Phase 2):
- **B** timelines, repair/downtime, cost by claim type, excess/cash billing, insurer + claim records.
- **E** SAS report (mobile + web), incident ID linked to vehicle / agreement / driver, repair
  status tracking, vehicle history, booking alerts + auto-block, analytics.

## 2. Decisions

User (2026-10-23):
1. CCR fills the SAS on `/m` together with the driver; the driver signs on the CCR's phone.
2. PDF in FleetOps house style (not a GIA replica). The PDPA notice and declaration text are
   reproduced verbatim because the driver signs against them.
3. Sketch plan: finger-draw on a grid canvas OR upload a photo of a paper sketch.
4. NRIC stored in full, displayed masked (`S****567A`) everywhere except the generated PDF and an
   audited restricted reveal.

Defaults taken (from the 2026-10-19 recommendations, user said "resume the build"; changeable):
5. Booking guard: **block** when the vehicle has an open case with severity MAJOR, or status
   TOWED / IN_WORKSHOP / UNDER_REPAIR / QC; **warn** for MINOR or REPORTED. Manager override with
   reason, audited. Clears at "Repaired & cleared".
6. Incident ID `ACC-YYYY-NNNNN` (per-year sequence), shown everywhere; MX accident no. stays a
   separate field.
7. NRIC reveal: roles `cce`, `manager`, `super_admin` (catalog action `accidents:reveal-nric`);
   every reveal writes an audit row.
8. Feature flag `ACCIDENT_SAS_ENABLED` (default off), schema-presence probe like vendor portal.

## 3. Data model

New tables (idempotent DDL in `src/server/accidents/schema.ts`, runner
`scripts/add-accident-management.ts`, `--print-tsql` for PROD SSMS). Existing
`fc_accident_cases` is **extended, never rewritten**; legacy rows keep working.

### 3.1 `fc_accident_cases` — added columns
- `incident_no NVARCHAR(20) NULL` + filtered unique index (legacy rows NULL; new cases always set).
- `status NVARCHAR(20) NULL` — REPORTED, TOWED, IN_WORKSHOP, UNDER_REPAIR, QC, CLOSED (NULL on
  legacy rows → derived from `section` for display). `section` stays the grouping truth for the
  existing registers; status changes write the matching section so the old board still agrees.
- `severity NVARCHAR(10) NULL` — MINOR / MAJOR.
- Typed timeline (DATETIME2 NULL): `accident_at`, `notified_at`, `report_filed_at`,
  `claim_submitted_at`, `surveyor_at`, `repair_approved_at`, `vehicle_returned_at`, `cleared_at`.
  Legacy free-text dates stay; a one-off parser backfills only unambiguous values (report counts,
  never guesses).
- Insurance: `insurer`, `policy_no`, `coverage` (COMPREHENSIVE/TPFT/TP), `claiming`
  (OWN/THIRD_PARTY/RECORD_ONLY), `claim_status` (NOT_FILED/SUBMITTED/SURVEYED/APPROVED/DISPUTED/
  REJECTED/SETTLED), `claim_outcome` (OD/TP/SPLIT/NONE), `dispute_reason NVARCHAR(1000)`.
- Links: `rental_agreement_no`, `driver_name`, `customer_id` (nullable soft links),
  `workshop_job_id NVARCHAR(100) NULL` (`workshop_jobs.id` is NVARCHAR(100) on every env, so not INT; the ACCIDENT_REPAIR workshop job — replaces "every case for that
  plate" on completion when set).
- `override_*` not here — booking overrides live in their own audit table.

### 3.2 `fc_accident_costs`
`id, case_id, cost_type (REPAIR/TOWING/WINDSCREEN/EXCESS/CASH/PRIVATE_SETTLEMENT/OTHER),
claim_type (OD/TP/CASH/PRIVATE/WINDSCREEN), payer (INSURER/CUSTOMER/GOLDBELL/THIRD_PARTY),
amount DECIMAL(12,2), invoice_no, note, created_by, created_at`. Totals by claim type and payer are
derived. Existing excess columns stay readable and are shown as legacy lines.

### 3.3 `fc_accident_reports` (the SAS)
One row per statement (a case can have more than one, e.g. driver + policyholder).
`id, case_id, status (DRAFT/SIGNED/VOID), form_data NVARCHAR(MAX) JSON (validated by zod per
section), driver_nric_enc VARBINARY, sketch_url, signatures JSON (url + sha256 + signedAt + role),
pdf_url, gps_lat/lng, created_by_mobile_user_id / created_by_user_id, signed_at, revision`.
Repeating groups inside `form_data`: third parties (0..n, at least 1 when 2+ vehicles are involved),
passengers (0..n), injured (0..n). Third-party, passenger and injured NRICs are encrypted the same way
inside an `enc` sub-object, bound to the report and the person.
Signing re-hashes each stored signature PNG against the SHA-256 the pad recorded (voucher rule) and
the `signatures` JSON also carries a SHA-256 of the stored form + driver ciphertext. Draft autosaves
write no event (they fire every 800 ms); create, sign and void do.

### 3.4 `fc_accident_events` (timeline + audit)
`id, case_id, kind (STATUS/FIELD/COST/REPORT/NRIC_REVEAL/BOOKING_OVERRIDE/ATTACHMENT), from, to,
note, actor_user_id / actor_mobile_user_id, at`. Drives the case history, downtime maths and audit.

### 3.5 `fc_accident_attachments`
Checklist slots from page 2 of the SAS: PHOTO, IC_DL, COMPANY_STAMP, INSURANCE_CERT,
POLICE_REPORT, VIDEO_LINK, OTHER. Photos reuse the condition-photo pipeline (server stamp,
originals staff-only).

### 3.6 NRIC protection
- AES-256-GCM with `ACCIDENT_PII_KEY` (32-byte base64, required when the flag is on); random IV per
  value; key id stored for rotation.
- Masking helper `maskNric()` in `src/lib/pii/nric.ts`; APIs never return clear NRIC except the
  reveal endpoint and the PDF renderer (server-side).
- `docs/DATA_GOVERNANCE.md` updated (FleetOps now stores NRIC for insurer accident statements;
  purpose, access, retention 7 years after case closure).

## 4. Mobile — SAS capture (`/m`)

Entry points: the detailing job page action "Report accident" (any job the CCR is assigned to,
via `callerJobAccess`), the Recoveries tab for ACCIDENT dispatches, and More → "Accident report"
(standalone, plate picked from the fleet list). Creating a report creates (or attaches to) the
open case for that plate.

Steps (one screen each, progress bar, autosave 800 ms, offline queue):
1. Accident — date/time (default now), country/state, location (GPS + typed), plate (prefilled).
2. Driver — name, NRIC, DOB, occupation (indoor/outdoor + text), licence date, gender, mobile,
   office, address, email, relationship to insured, owns other vehicle (+ plate, insurer).
3. Conditions — weather, road surface; injury (+ ambulance), foreign vehicle (+ plate), video
   (+ link), police report (station + upload), notice of intended prosecution, approached by touts,
   vehicles involved, passengers (repeating).
4. Third parties — repeating cards (plate, driver, NRIC, address, contact, other); injured persons
   (repeating).
5. Sketch & story — grid canvas (pen, eraser, undo, car/arrow stamps) or photo; circumstances text.
6. Photos & documents — damage photos (stamped), IC/DL, insurance cert, other.
7. Review & sign — summary, PDPA notice + declaration, driver signature, optional policyholder
   signature, CCR "witnessed by". Signing locks the report (same SHA-256 integrity as vouchers).

Insured block (registered owner, ROC, insurer, coverage, policy) is **prefilled by the office**
from settings/vehicle and not asked on mobile; the CCR can see it read-only. It is never required to
sign (a blank block prints blank on the PDF).

## 5. Web — case management (`/accidents`)

- Register gains an "Incidents" view (new cases with incident no., status chips, severity, days
  down) beside the existing Backlog / Repair Done registers.
- Case drawer (ui/case kit): Summary, SAS (read view, masked NRIC, reveal button, PDF, email),
  Timeline (typed dates + events), Insurance & claim, Costs (lines + totals by claim type/payer),
  Repair (workshop, workshop job link, est. ready, status pipeline buttons), Attachments, History.
- Web can also create a case and fill/complete an SAS (office path) using the same zod schemas.
- Status pipeline buttons are **server-enforced** with catalog actions (fixes the existing gap
  where lifecycle actions were only checked on the client).

## 6. Booking alerts & blocks

Single server helper `vehicleAccidentHold(plate)` → `{level: NONE|WARN|BLOCK, caseId, incidentNo,
status, severity}`. Used by:
- Command Center Add job / New job (`/api/detailing` POST) and the plate hint in `VehicleSection`.
- Replacement assign (`/api/vehicle-availability/assign-replacement`, `/api/fleet/replacements`).
- Rental check-out / exchange (`/api/rentals/*`).
BLOCK returns 409 `ACCIDENT_HOLD` unless the caller has `accidents:override-hold` and gives a
reason (audited event BOOKING_OVERRIDE). UI shows the alert inline with a link to the case.
The guard ships behind the flag and respects schema presence; legacy cases without status/severity
never block (WARN only when section is an active backlog section).

## 7. Vehicle history & fleet

`src/server/vehicleHistory/sources/accident.ts` gains incident events (reported, each status
change, cleared) with typed dates and links to the case drawer. Fleet row / vehicle profile get an
accident summary: incidents (12 months / all), total downtime days, total repair cost, worst
severity.

## 8. Analytics

New report defs in `src/server/reports/defs/accidents.ts` (xlsx + dashboard via existing registry):
accident frequency by month, high-risk drivers (incidents per driver, 12 months), hotspots (by
location text / GPS cluster), average downtime per repair, repair cost trend by claim type.
A compact Accidents tab on the management dashboard reuses the chart theme.

## 9. Permissions

Catalog `accidents` gains actions: `report-create`, `report-void` (sensitive), `set-status`
(sensitive), `edit-costs` (sensitive), `reveal-nric` (sensitive), `override-hold` (sensitive),
`email-report`, `edit-case` (sensitive — office edits of case fields and case attachments; cce,
admin_team), `export` (Incidents .xlsx; cce, admin_team, manager). Sensitive = denied under Access Control v2 unless granted, like the four existing
lifecycle actions. Mobile: CCR/SRT may create
and sign reports for jobs they can access; no NRIC reveal on mobile. Seed script with dry run,
`--apply`, `--no-flip`.

## 10. Rollout

Migration (dev/UAT after sign-off; PROD via SSMS `--print-tsql`) → seed → env `ACCIDENT_SAS_ENABLED`,
`ACCIDENT_PII_KEY` → rebuild. Flag off = no visible change except server-side lifecycle permission
enforcement. Runbook `docs/ops/accident-management-rollout.md`.

## 11. Milestones

- **M1 Foundation** — schema + probe + migration script, NRIC crypto/mask, zod SAS schemas,
  incident no. sequence, store/repository, events, catalog actions + seed, server enforcement of
  lifecycle actions, flag.
- **M2 Mobile SAS** — steps 1–7, repeating groups, sketch canvas, photos/attachments, signatures,
  offline, PDF (house style) + email.
- **M3 Web case management** — Incidents view, case drawer tabs, costs, timeline, status
  pipeline, reveal, office SAS entry, workshop job link. Keep `status` in step on incident cases when
  the legacy paths move `section` (register actions REPAIR_DONE / MARK_BILLED / CLOSE_MX / REOPEN,
  group moves, and the Workshop board's "Repair Completed" sync in `api/workshop`); M1 refuses status
  changes on legacy rows (status NULL). Workshop completion of the ACCIDENT_REPAIR job (the case's
  `workshop_job_id`, else unlinked incident cases of the plate) moves the case to **QC**, still
  writing section "Repair Completed" for the register; the office closes it with "Repaired &
  cleared" (CLOSED), the booking-hold clear point (§6). Legacy rows keep the plate-wide section move.
- **M4 Guard, history, analytics** — `vehicleAccidentHold` + 3 hook points + override, vehicle
  history/fleet summary, reports + dashboard tab.
- **M5 Hardening** — security review (PII, IDOR, mobile ownership), axe + keyboard, widths
  320–1440, real-DB tests, E2E, runbook.

Quality bar (same as 2A/2B): TDD, react-doctor 100, files < 800 lines, functions < 50, tokens not
hex, no CRITICAL/HIGH open at the end.

## 12. Out of scope here

Damage billing for close rental (scope F — separate spec, uses the price list of 2026-10-23),
Maximo write-back of accident data (Maximo two-way track), insurer portals.
