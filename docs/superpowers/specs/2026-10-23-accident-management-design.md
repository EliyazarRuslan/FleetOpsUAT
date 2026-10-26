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
4. NRIC stored in full, displayed masked (`S****567A`) everywhere except the audited restricted reveal
   and the **full** statement PDF. Review 2026-10-23 (lead): two PDFs — the **masked** copy (driver,
   third parties, passengers, injured all masked) for the phone, the driver's email and staff without
   `reveal-nric`; the **full** insurer copy only for staff holding `accidents:reveal-nric`, every fetch
   or email audited (§3.6). Mobile never receives the full copy.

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
refuses a signature url another statement already carries (and the same image for driver and
policyholder). The `signatures` JSON carries `reportId` and a SHA-256 of the stored form + driver
ciphertext (`formSha256`); rendering either PDF verifies both against the row and refuses a copied or
stale envelope. `signed_at` and the envelope's `signedAt` come from one DB clock read (GETDATE(), SGT
wall time; the envelope writes it with an explicit `+08:00`). `accident_at` and the drawer's typed
timeline are bound as SGT wall-time text and CONVERTed in SQL, so a server process in UTC cannot shift
them. The sketch file (`form_data.sketch.url`, `sketch_url`) is set **only** by the sketch upload route
and only to a file in the statement's own folder — a draft patch's `url` is dropped. Phone drafts carry
`clientSeq` (an increasing edit stamp); the newest applied stamp is kept in `form_data` (bookkeeping,
never signed or returned) and a draft no newer than it is ignored (200 `ignored: true`), so an offline
copy replayed after a live save cannot overwrite it. Draft autosaves write no event (they fire every
800 ms); create, sign and void do.

### 3.4 `fc_accident_events` (timeline + audit)
`id, case_id, kind (STATUS/FIELD/COST/REPORT/NRIC_REVEAL/BOOKING_OVERRIDE/ATTACHMENT), from, to,
note, actor_user_id / actor_mobile_user_id, at`. Drives the case history, downtime maths and audit.

### 3.5 `fc_accident_attachments`
Checklist slots from page 2 of the SAS: PHOTO, IC_DL, COMPANY_STAMP, INSURANCE_CERT,
POLICE_REPORT, VIDEO_LINK, OTHER. Photos reuse the condition-photo pipeline (server stamp,
originals staff-only). Every image is sniffed with sharp (JPEG, PNG, WebP, HEIF only — else 415
UNSUPPORTED); upload routes check the declared Content-Length against a per-route cap (411 / 413)
before reading the body. **NRIC documents** (IC_DL, POLICE_REPORT, INSURANCE_CERT, COMPANY_STAMP):
staff need `reveal-nric` and every open is audited (`FILE:<kind>`); on the phone they are readable
only while the statement is a draft; the drawer shows them as on-click links (never auto-loading
thumbnails) or "NRIC access only". A statement's files are removed only from that statement
(`report-create`, draft only); the case attachment route (`edit-case`) refuses them (409
STATEMENT_FILE), and no file of a signed or VOID statement can be removed.

Storage: the `accident-reports` bucket lives in a **private uploads root** outside `public/`
(`PRIVATE_UPLOADS_ROOT`, default `<repo>/private-uploads`; never SharePoint, even when enabled) so static serving
cannot reach it whatever the URL's casing or encoding. The DB keeps the `/uploads/accident-reports/…`
URL convention. The `next.config.ts` rewrite and the media route's refusal (now on the percent-decoded,
lower-cased path) stay as defence in depth. Every read requires the url to sit in the statement's own
folder (`<reportId>/`), the case's (`<caseId>/`) for case files, or `<caseId>/<reportId>/` for PDFs.

### 3.6 NRIC protection
- AES-256-GCM with `ACCIDENT_PII_KEY` (32-byte base64, required when the flag is on); random IV per
  value; key id stored for rotation.
- Masking helper `maskNric()` in `src/lib/pii/nric.ts`; APIs never return clear NRIC except the
  reveal endpoint and the full PDF (server-rendered).
- Clear-NRIC reads — reveal, full PDF (`GET …/pdf?variant=full`), full-PDF email (`variant: 'FULL'`),
  NRIC documents — need `accidents:reveal-nric`, share the reveal rate budget (10 / 15 min) and write an
  `NRIC_REVEAL` event (`PDF_FULL`, `PDF_EMAIL_FULL`, `FILE:<kind>`) **before** the bytes leave; a failed
  audit returns nothing. The full copy may be emailed to company domains only and needs
  `email-report` + `reveal-nric`; the masked copy may go to the driver's address on the statement or a
  company domain. The masked PDF is rendered on first use and cached at
  `<caseId>/<reportId>/masked.pdf`.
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

Every mobile write (create, autosave, file upload / removal, sketch, sign, PDF, email, void) needs
`accidents:report-create` (checked in `mobileAccidentRoute`); void keeps the creator + draft rule on
top. Reads stay ownership-only. Access (creator, or a teammate on the job) ends when the case is CLOSED
or 30 days after the statement was signed / voided (`CREATOR_ACCESS_DAYS`); a draft stays reachable.
The phone's PDF and its email are always the **masked** copy. A live write answered 503 BUSY (row lock)
is retried twice before failing.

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
- Statement actions: "Open PDF" (masked, module view), "PDF with NRIC" (reveal-nric, audited), Email
  (masked by default; a "full NRICs" option for reveal-nric holders, company addresses only).
- "Statement filed" (`report_filed_at`) can be set in the drawer only once the case has a SIGNED
  statement (signing stamps it).

## 6. Booking alerts & blocks

Single server helper `vehicleAccidentHold(plate)` (`src/server/accidents/bookingHold.ts`) →
`{level: NONE|WARN|BLOCK, plate, caseId, incidentNo, status, severity}`. One read on
`IX_fc_accident_cases_vehicle_status` (plate normalised with `normalizeVehiclePlate`); the worst hold
across the plate's open cases wins (newest first on ties).

Rules (`src/lib/accidents/bookingHold.ts`):
- **Incident case** (incident_no set): BLOCK when severity MAJOR or status TOWED / IN_WORKSHOP /
  UNDER_REPAIR / QC; WARN when MINOR or REPORTED (severity not yet set counts as WARN); CLOSED = NONE.
- **Legacy case** (no incident no.): never BLOCK. WARN only while its section is an open-repair band —
  Active Backlog, In Workshop, AETOS / CERTIS pending arrangement, arrange at next servicing. "Repair done —
  pending billing", the two bill-on-close-rental bands and every Repair Done band are NONE (money
  follow-ups on a repaired car); a NULL or unknown section is NONE.

Hooked endpoints — only the plate(s) the booking **hands to a customer** are guarded:
- Command Center create `POST /api/detailing`: the `replacementVehicle` plate when the create sets one,
  and the job's `vehicleNumber` only on an Open Rental job (lane OPEN_RENTAL, or the merged RETURNS lane
  while it has no replacement plate). Every other lane (servicing / detailing slots, Breakdown, Close
  Rental, Safekeeping, Waitlist) carries the customer's own vehicle coming in for work — often the
  damaged car itself — and is never guarded (`src/lib/accidents/dispatchPlates.ts`).
- Replacement assign: `POST /api/vehicle-availability/assign-replacement` (the availability vehicle) and
  `PATCH /api/fleet/replacements` when it sets `replacementFor` (the pool vehicle).
- Rentals: `POST /api/rentals/check-out` (the vehicle) and `POST /api/rentals/exchange` (the incoming
  vehicle only). Pickup and check-in take a vehicle back and are not guarded.
- Mobile twins `/api/mobile/rentals/{check-out,exchange}` (`guardMobileBooking`): same rules, **no
  override on the phone** — BLOCK is 409 ACCIDENT_HOLD (`canOverride: false`) whose message names the
  incident and says "Ask the office to clear the case or release the vehicle"; `/m` shows a blocked card
  by the confirm button. WARN proceeds with `accidentHold` in the response.
- A replacement plate typed straight onto a job (`PATCH /api/detailing` `replacementVehicle`): guarded
  only when the plate is new or changed (clearing it, or re-saving the plate already on the job, is not a
  dispatch); same 409 / override contract as Add job, event "Command Center job (replacement plate)".
  No current web screen edits that field directly (Assign / Remove go through the replacement routes).

The read matches the plate normalised on both sides (UPPER, spaces and hyphens removed on the column),
which scans instead of seeking the index (small table; a persisted normalised-plate column would restore
the seek — not added). An incident case whose register band says repaired (Repair Done register or
"pending billing") while its status is still open is judged as **QC** (BLOCK) — what the status sync
would have written — so a failed sync never releases the hold.

Responses: BLOCK → 409 `{code:'ACCIDENT_HOLD', error, plate, caseId, incidentNo, status, severity,
canOverride}` before any write. The caller retries with `accidentHoldOverride: {reason}` (trimmed, 10–500
chars; else 400 `INVALID_OVERRIDE`); without `accidents:override-hold` (legacy fallback: super_admin,
manager) it is 403 `OVERRIDE_DENIED`. An accepted override proceeds and writes one BOOKING_OVERRIDE event
per blocked case: `from` = case status, `to` = "where · ref · plate" (e.g. "Rental exchange ·
EXC-20261023-AB12CD · SBA1234A"), `note` = reason + "(by email)", actor = the user. The events are written
in one transaction **before** the booking's first write (after the guard; every replacement cover mode
included); if they cannot be written the endpoint answers 503 `OVERRIDE_AUDIT_FAILED` and books nothing.
Check-out's ref is the booking id (the rental event id does not exist yet). WARN (and an overridden BLOCK) proceed and add `accidentHold` to the response.

Plate lookup `GET /api/accidents/hold?plate=` for UI hints: any signed-in staff who can create Command
Center jobs or view the replacement or Open Rentals registers; returns the hold object only (level, case
id for the drawer link, incident no., status, severity — no driver, customer or statement data);
rate-limited 120/min per user. UI: inline alert (amber WARN, red BLOCK, "Open case" link to
`/accidents?tab=incidents&case=<id>`) on Add job (Open Rental lanes), rental check-out and exchange
(incoming plate); replacement assign shows it after a refused pick. A 409 opens a dialog: with the
override permission, a reason field (10+ characters) that retries the booking; without it, a blocked
message naming the incident and "ask a manager".

Flag off (or no schema): no read, no hold, request and response bodies unchanged on every endpoint; the
lookup route is 404.

## 7. Vehicle history & fleet

`src/server/vehicleHistory/sources/accident.ts` keeps the legacy treatment for register rows and, while
the flag is on and the schema exists, emits incident cases from `fc_accident_events` instead
(`./accidentIncidents.ts`): the accident itself at `accident_at`, "Accident reported", every status move
("Accident case: <status>", "Accident repaired & cleared" for CLOSED) and "Accident hold overridden".
FIELD / COST / REPORT events stay on the case. Each row links to the case drawer
(`/accidents?tab=incidents&case=<id>`) and carries the incident no. and severity.

The Vehicle History header gains an **Accidents** band (`vehicleAccidentSummary`, flag-gated, a failure
only drops the band): incidents in the last 12 months / all time, days off the road, accident cost (all
live cost lines on the plate's incident cases) and worst severity. Incident cases only; legacy register
rows are counted separately ("+ N register cases from before incident numbers") because their created_at
is the sheet-import time (accepted 2026-10-23). Days off the road per case = `accident_at` (else `notified_at`) →
`vehicle_returned_at` (else `cleared_at`); an open case counts to today only while the vehicle is off the
road (TOWED / IN_WORKSHOP / UNDER_REPAIR / QC). A case whose end is before its start (bad dates) is
excluded from the total and from the downtime report / average. A Fleet-table badge is not built (M5
candidate).

## 8. Analytics

`src/server/reports/defs/accidents.ts`, registered by `activeReports()` in `src/server/reports/index.ts`
only while the flag is on (group Higher Management, xlsx + dashboard): `accident-frequency` (per month by
severity), `accident-high-risk-drivers` (incidents per driver name — case-insensitive, spaces collapsed —
over the 12 calendar months ending on the range end), `accident-hotspots` (location text of the latest
signed statement, grouped after upper-casing, dropping punctuation, "Singapore" and postcodes, and unifying
St/Ave/Rd/Dr/Cres/Expwy; the commonest spelling names the group; GPS clustering not built),
`accident-repair-downtime` (finished repairs only, same day maths as §7) and
`accident-cost-by-claim-type` (live cost lines, all cost types, by accident month). Incident cases only;
a case is placed by `accident_at`, else `notified_at`, as an SGT date. Folds are pure
(`src/lib/accidents/analytics.ts`) and shared with the dashboard.

Management dashboard **Accidents** tab: KPI strip (incidents / major, still open, average days down,
accident cost), incidents by month (stacked by severity), repeat drivers, hotspots and cost by month
(stacked by claim type), on the shared chart theme. Gated on the flag and the `accidents` module view
(legacy fallback: the dashboard roles plus the accident roles); no Excel export on the tab — the Accident
reports carry the workbooks.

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
  `workshop_job_id`, else unlinked incident cases of the plate already IN_WORKSHOP / UNDER_REPAIR — a
  case reported after the car went in is left alone) moves the case to **QC** through the allowed
  pipeline steps (one STATUS event per step), still writing section "Repair Completed" for the
  register; the office closes it with "Repaired & cleared" (CLOSED), the booking-hold clear point
  (§6). Legacy rows keep the plate-wide section move.
  **QC-max rule (review 2026-10-23):** a legacy register / Fleet Accidents move into a repaired band
  (Repair Done register, "pending billing") takes an open incident case **at most to QC**; a closed
  case stays closed. Only "Repaired & cleared" (`set-status`) or the register's CLOSE_MX action by a
  user who also holds `set-status` closes it. QC survives Mark Billed and section re-saves. The sync
  runs before the route answers; a failure is logged and reported as `statusSync: 'failed'` (the edit
  stands; the guard's repaired-band-as-QC rule covers the drift).
- **M4 Guard, history, analytics** — `vehicleAccidentHold` + 3 hook points + override, vehicle
  history/fleet summary, reports + dashboard tab.
- **M5 Hardening** — security review (PII, IDOR, mobile ownership), axe + keyboard, widths
  320–1440, real-DB tests, E2E, runbook.

Quality bar (same as 2A/2B): TDD, react-doctor 100, files < 800 lines, functions < 50, tokens not
hex, no CRITICAL/HIGH open at the end.

## 12. Out of scope here

Damage billing for close rental (scope F — separate spec, uses the price list of 2026-10-23),
Maximo write-back of accident data (Maximo two-way track), insurer portals.
