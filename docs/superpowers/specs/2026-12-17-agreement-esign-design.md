# Rental agreement e-signing — design (v2)

Date: 2026-12-17 · Status: ready for approval · Repo: FleetOps (base `uat/main` 8768118e)
v2 folds in the builder check (`2026-12-17-agreement-esign-buildercheck.md`, cited as BC-x).

## Problem

Office staff hold the owner-signed rental agreement as a scanned PDF (Apeos
scanner, image-only: each page one full-page JPEG, A4 595.44 × 842.4 pt, no
rotation, not encrypted). The Hirer block ("SIGNED for and on behalf of the
Hirer by / Name / Designation / NRIC No") sits on the right half of the last
page. Today the customer signs on paper. Goal: office uploads the PDF on the
job, the CCR's phone shows it at Open Rental handover, the customer signs on
the phone, and the signature lands in the PDF itself. No AI anywhere.

## Decisions (user-approved)

| # | Decision |
|---|----------|
| D1 | Placement: fixed default Hirer box on the last page; staff see a preview and Confirm or drag the box (and may pick another page). |
| D2 | "+ Add attachments" accepts drag-and-drop **and** Browse, multiple files. |
| D3 | NRIC captured as last 4 only, shown and stamped as `XXXXX123A`. |
| D4 | CCR is witness automatically (name + timestamp), no second signature; witness NRIC line stays blank. |
| D5 | Signing is part of the Open Rental handover: **Delivered** is blocked until the agreement is signed. |
| D6 | Escape hatch "Can't get signature" with a required reason; handover proceeds, job flagged. |
| D7 | Replace only while unsigned. After signing: **Void** (reason, kept in history) then new upload for re-signing. |
| D8 | The server stamps the PDF (pdf-lib). The phone never builds the final file. |
| D9 | Original and signed copy stored where job attachments go today (SharePoint plate folder). |
| D10 | v1 offers phone signing on **scanned (image-only) PDFs only**. Other PDFs upload as normal attachments. |

## User flows

### Office (Command Center expanded card → ATTACHMENT section)

1. **+ Add attachments** opens a drop panel: "Drop files here or Browse",
   `multiple`, whole panel highlights on drag (dragenter/leave counter so it
   doesn't flicker). Same types and limits as today (JPEG/PNG/WebP/HEIC/PDF,
   10 MB, 10 files per request). `UploadDropzone` is spreadsheet-only, so it is
   generalised (props for copy, accept, multiple) or a sibling component is made.
2. Each PDF in the batch shows a tickbox **Customer signs this on the CCR
   phone** — only on Open Rental / Open-Close jobs, only when no active
   agreement exists. Disabled with "Only scanned PDFs can be signed on the
   phone for now" when the file is not an image-only scan (D10). Originals over
   9 MB are refused for signing (the signed copy plus record page must fit the
   10 MB mail cap).
3. Upload. Server stores the file as a normal attachment, creates the
   agreement row in **placing**, extracts page images, and proposes the
   default box.
4. Placement view: page images, last page selected, "Sign here" box pre-placed
   over the Hirer signature line. Staff **Confirm**, or drag/resize, or pick
   another page (duplex scans may end on a blank page). Row → **awaiting**.
   Cancel removes the agreement row (file stays as a plain attachment).
5. Tile badges: amber **Awaiting signature**, green **Signed by <name>**
   (signed copy beside the original), red **Agreement unsigned — <reason>**,
   grey **Voided / Replaced** (history), amber **Awaiting signature — no open
   visit** when the Open Rental leg is already delivered.
6. Actions: **Replace** (awaiting only), **Void** (signed or unable; reason;
   new sensitive permission), download. **Remove** is hidden on agreement
   files; the DELETE route refuses them with 409 `AGREEMENT_SIGN_LINKED`
   ("Void it instead").
7. Warning at upload if the Open Rental leg is already delivered.

### CCR (mobile `/m`, Open Rental or Open-Close visit)

1. Job card shows gold **1 document to sign** when an awaiting agreement
   exists and the CCR holds an open, undelivered pair on the job.
2. Opening the job online pre-fetches page images and agreement state into
   offline storage, so the sign screen works without signal later.
3. Delivered is shown disabled with reason "Customer must sign the rental
   agreement" through the existing sign-gate pipeline (`nextAction.ts`,
   `GateResult`), linking to the sign screen.
4. Sign screen: page previews (swipe, pinch zoom), signature pad, Name
   (prefilled from the job's Customer Name, editable, "check the name" hint),
   Designation, NRIC last 4 (`XXXXX[____]`), "Witness: <CCR> (you) · <date
   time>", tick "I have read and agree to the terms of this agreement",
   **Sign agreement**.
5. After signing: the signature drawn over the page image at the box (local
   overlay) until the stamped PDF is back from the server, then the real file.
6. Offline: the PNG and the sign go into the offline queue (new kinds
   `agreement-sign`, `agreement-unable`, sign waits for its PNG), like voucher
   signatures.
7. **Delivered press** (already needs signal): first pushes this agreement's
   queued PNG + sign/unable, then posts Delivered. If the server still says
   unsigned or pending: "Signature still uploading — Retry", with **Can't get
   signature** as the way out. No "delivered while signature pending" state.
8. **Can't get signature** → Customer refused / Signatory not present / Other
   (note required). Not offered while a sign for this agreement is queued, and
   vice versa.
9. **Email copy** once the signed PDF exists: prefilled from job User Email,
   else the customer email on the plate's active agreement; editable, up to 3
   addresses; never automatic.

## Architecture

Names avoid "agreement" alone, which already means the Maximo rental agreement
(BC M3): table `fc_job_agreement_signings`, module `src/server/agreementSigning/`,
codes `AGREEMENT_SIGN_*`.

### Data

`fc_job_agreement_signings` (script `scripts/add-agreement-signing.ts`, each
DDL guarded, `--print-tsql` for SSMS on PROD; modelled on
`scripts/add-vehicle-condition.ts`):

| column | notes |
|--------|-------|
| id | PK (NVARCHAR cuid) |
| job_id | `fc_detailing_jobs.id`, indexed |
| original_photo_id, original_url, original_sha256, original_filename | |
| page_count, sign_page | default last page |
| box_x, box_y, box_w, box_h | PDF points relative to the sign page's CropBox |
| status | `placing` · `awaiting` · `signed` · `unable` · `voided` · `replaced` |
| stamp_status | `pending` · `done` · `failed` |
| signer_name, signer_designation, signer_nric_last4 | |
| signature_url, signature_sha256 | PNG hash as uploaded |
| witness_mobile_user_id, witness_name | |
| signed_at_device, received_at | device time accepted only within [received − 7 d, received + 5 min] |
| signed_photo_id, signed_url, signed_sha256 | |
| unable_reason, unable_note | |
| voided_by, voided_at, void_reason, replaced_by_id | |
| client_sign_id | idempotency |
| customer_email, sent_to, sent_at | |
| created_by, created_at, updated_at | |

Filtered unique index: one row per job `WHERE status IN ('placing','awaiting','signed','unable')`.

`fc_job_agreement_signing_events` (signing_id, event, actor, at, detail JSON),
written inside each state-change transaction. This is the real record; the
fire-and-forget audit log is extra.

Flag: `src/lib/agreementSigning/flag.ts` (`AGREEMENT_SIGNING_ENABLED` /
`NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED`) plus `hasAgreementSigningSchema()`.
Everything no-ops when the flag is off or the table is missing.

### Server (`src/server/agreementSigning/`)

- `store.ts` — state machine under `UPDLOCK`: placing → awaiting → signed |
  unable; awaiting → replaced (new row inserted, old kept); signed | unable →
  voided. Photo rows go through Prisma and can't share the mssql transaction,
  so writes are ordered (below).
- `scan.ts` — detect image-only pages (each page draws one image XObject
  covering the CropBox; DCTDecode or Flate RGB/Gray) and extract page images
  with pdf-lib + sharp (both installed; checked on the sample: two 800 px
  JPEGs in under a second). Also checks `%PDF-` magic bytes, refuses
  encrypted files (clear 400), refuses files with existing digital signature
  fields, caps pages at 30.
- `defaultBox.ts` — measured on the sample (A4 points from bottom-left, ±3 pt,
  to be confirmed by rendering): signature box x 318, y 570, w 166, h 110;
  Name baseline ≈ 555 at x ≈ 352; Designation ≈ 543 at x ≈ 374; NRIC ≈ 531 at
  x ≈ 364; Witness name ≈ 487 at x ≈ 356; date/time ≈ 463. Stored as offsets
  from the box; scaled by width and height for non-A4 pages; if staff move the
  box far from the default, the values print as a block under the box instead.
- `stamp.ts` — respects CropBox offsets and `/Rotate`; draws the signature
  PNG fitted with its aspect ratio and `BlendMode.Multiply` so the pad's white
  background doesn't blank the watermark; writes name, designation,
  `XXXXX` + last 4, witness name, device date/time (SGT); appends a
  "Signing record" page: job id, plate, original filename, signer fields
  (masked NRIC), witness, device and server times, SHA-256 of original and of
  signature PNG, "Signed electronically on FleetOps CCR app". Refuses if the
  stored original or PNG no longer matches its hash.
- Name and designation limited to printable Latin-1 at the zod boundary (the
  house PDF font can't print CJK; a Unicode font is a later add).
- Signature PNG protected from overwrite: add `fc_job_agreement_signings` to
  `REFERENCED_BY` in `signatureIntegrity.ts`.

**Write order on sign:** (1) lock row, check id + original hash + status,
record signer fields, `status='signed'`, `stamp_status='pending'`, commit;
(2) stamp, `putStorageFile`, `db.photo.create`; (3) set signed ids/hash,
`stamp_status='done'`, merge `photo_urls`; (4) on failure `stamp_status='failed'`,
`console.error`, retried on next GET or from a dashboard **Retry**. No lock
held across pdf-lib or SharePoint.

**Voucher side effect fix:** agreement PDFs (and any non-image Photo) are
excluded from voucher photo sets (`voucherPhotosFor`, `labelVoucherJobPhotos`)
so uploads don't make the draft voucher PDF stale (`PDF_OUT_OF_DATE`).

### API

Dashboard (policy v2 actions: `upload-attachment` for upload/confirm/replace,
new `void-agreement` marked sensitive):
- `POST /api/detailing/[id]/attachments` — unchanged contract plus optional
  per-file flag (by index) "customer signs"; checks for an active signing
  before storing bytes; the unique index is the final arbiter (409).
- `GET /api/detailing/[id]/agreement-signing` — current + history, page image
  URLs, badges. Attachments GET gains agreement state for tiles.
- `POST …/agreement-signing/confirm` (box, page) · `…/cancel` · `…/replace` ·
  `…/void` · `…/retry-stamp`.
- `DELETE /api/detailing/[id]/attachments` — 409 `AGREEMENT_SIGN_LINKED` for
  files of a non-voided signing.

Mobile (`callerJobAccess === 'OK'` else 404; sign/unable also need an open,
undelivered Open Rental or Open-Close pair held by the caller, same `isMine`
rule as delivered):
- `GET /api/mobile/assignments/[id]/agreement-signing` — `signingId`,
  `originalSha256`, status, page image URLs, box, prefill (name, email).
- `POST …/sign` — `{ signingId, originalSha256, clientSignId,
  signatureClientPhotoId, name, designation, nricLast4, agreed: true,
  signedAt }`. `client_sign_id` looked up first: a replay returns 200 with
  current state. Then 409 `SIGNATURE_PENDING` (retryable) until the PNG lands;
  409 `AGREEMENT_SIGN_REPLACED` / `_VOIDED` / `_ALREADY_SIGNED` /
  `_NOT_OPEN_RENTAL` otherwise.
- `POST …/unable` — `{ signingId, originalSha256, clientId, reason, note? }`.
- `POST …/send` — email signed copy (reuses `sendMail`, rate limit, header
  hygiene from `sendCopy.ts`; new short composer).
- Page images and signed PDF served only through these scoped routes.
- `delivered` route: after the idempotent early returns and before
  `guardDelivery`, an awaiting signing on an Open Rental **or Open-Close** leg
  → 409 `AGREEMENT_SIGN_REQUIRED`.

Offline queue: new kinds queued with `conflictOn409: true`; set-aside messages
for the new codes in both `src/lib/offline/conflict409.ts` and
`public/sw-replay.js`; agreement wording for stalled signatures; labels in
`queueDescribe.ts`. Job card query gains the awaiting flag via one
`OUTER APPLY`/`EXISTS` behind the schema probe.

## After handover

- After Void (or a late upload) once the leg is delivered, the phone sign
  screen stays reachable while the CCR's Open Rental pair is not completed.
  After that the dashboard shows "Awaiting signature — no open visit".
- Failed Job leaves the signing awaiting; tile shows "Job failed — not signed".

## Out of scope (v1)

- Native Android app — web `/m` only.
- Text/vector PDFs for signing (D10); Unicode fonts for non-Latin names.
- Certificate-based digital signatures (PAdES).
- Pre-open flows (UAT only).

## Rollout

- Ship behind the flag. DB script runs on UAT (GBWH03V) only with the user's
  sign-off; PROD (CRMDB01V) separately later.

## Verification (end to end)

- Office: drag the sample PDF onto Add attachments, tick, Confirm box →
  Awaiting. A text PDF shows the "scanned only" message. Remove hidden.
- CCR (phone-size browser): Delivered disabled with reason; sign; Delivered
  works. Go offline after opening the job, sign, reconnect, press Delivered →
  queue pushes first, then delivers.
- Signed PDF rendered to PNG: signature on the Hirer line without a white
  block, name, designation, `XXXXX123A`, witness, date; witness NRIC blank
  (expected); record page hashes match.
- Escape hatch → red tile. Replace while awaiting → phone gets the new doc; a
  queued sign of the old doc is set aside with `AGREEMENT_SIGN_REPLACED`.
  Void → re-sign.
- Voucher draft PDF not made stale by the uploads.
- Screenshots/recordings kept as proof.

## Confirmed after builder check

- D11: customer signs both the voucher hirer slot and the agreement.
- D12: no NRIC/FIN → CCR ticks "No NRIC/FIN", enters passport last 4 or a note;
  stamped `Passport XXXX1234` or `N/A`. zod: either `^[0-9]{3}[A-Z]$` or the
  no-NRIC branch with 1–40 chars.
- D13: Delivered gate covers Open Rental and Open-Close legs.
