# Builder check: rental agreement e-signing design

Date: 2026-12-17 · Design: `research/2026-12-17-agreement-esign-design.md`
Repo checked: `fleetops-crm-polish` at `8768118e` (read only; no DB touched).
Paths below are relative to the repo root. D1–D8 are taken as settled; nothing
here argues against them.

## Summary

The core idea is sound: the server stamps with pdf-lib, the hashes mirror the
voucher M1 work, and there is one active row per job. Three parts would break
in the build as written:

1. **The offline Delivered story does not fit the code.** Delivered is a live
   call and is never queued. The phrase "the server re-checks on sync" has no
   state behind it.
2. **A queued sign would be silently dropped** on the new 409 codes, because
   the queue treats an unknown 409 as "already applied".
3. **The sign body does not name the document it signs.** After a Replace,
   the signature could be stamped onto a document the customer never saw.

The doc also gets the existing code wrong in a few places. The main one: there
is no photo gate on Delivered.

---

## 1. Where the doc is wrong about the existing code

| Doc says | Code says | Evidence |
|---|---|---|
| "`delivered/route.ts` already gates Open Rental legs on photos"; the agreement gate goes "after the photo rule" | Photos are **optional** on every leg. The header comment still says "MANDATORY", but the code says "Photos attach when present — optional on every leg". The gate was removed in commit `9ba9902c` ("…optional photos"). The client says the same. | `src/app/api/mobile/assignments/[id]/delivered/route.ts:56-57` (stale comment) vs `:138-141`; `src/app/m/(app)/assignments/detailing/_lib/useVisitMilestones.ts:59-61` |
| Works offline, "queued like voucher signatures; the Delivered gate accepts a *queued* signature" | Delivered is a **live** `mobileApi.post`, with no queue and no `submitOrQueue`. Offline, the CCR gets "Failed to mark the vehicle delivered". | `useVisitMilestones.ts:62-90` (post at `:73`); `src/lib/mobile/client.ts:276` |
| Name "prefilled from the agreement's Maximo 'User'" | Nothing in the repo reads a "User" from Maximo. The Maximo lookup returns only `agreementNo` and `status` (from `ASSET.gb_customeragreement` and `PLUSPAGREEMENT`). The closest field is the job's hand-typed `username`, which the access catalog labels "Customer Name". `agreementResponse.ts` only formats lookup replies. | `src/server/maximo/agreementLookup.ts:21-37,92-104`; `src/app/api/detailing/agreementResponse.ts:5-10`; `src/lib/accessCatalog/core.ts:16`; `src/server/mobile/detailingCard.ts:76` |
| "Reuse `UploadDropzone.tsx` where it fits" | It is built for spreadsheets: the copy reads "Drag & drop your spreadsheet here", `ACCEPT = '.xlsx,.xls'`, the input has no `multiple`, and the label is "Choose file". `onDragLeave` on the root also flickers as the pointer crosses child elements. It needs generalising (props for copy, accept and multiple, plus a dragenter counter), or a new component. | `src/components/data-load/UploadDropzone.tsx:84,95-103,60`; `src/components/data-load/uploadShared.ts` (`ACCEPT`) |
| "job detail → Attachments"; "the attachment tile shows a badge" | The add control is the Command Center expanded-card ATTACHMENT section: a `<label>` around a hidden input. Tiles come from the shared `CaseAttachments` (8 importers), which only accepts captions. There is no badge or action slot, and `PdfTile` is a plain new-tab link. | `src/app/(dashboard)/command-center/_components/JobAttachments.tsx:152-178,182-192`; `src/components/ui/case/CaseAttachments.tsx:12-23,40-42` |
| `original_photo_id`, `signed_photo_id` (types unstated); "transactions with row locks" | `Photo.id` is a cuid stored as `NVARCHAR(100)`. Photo rows are written through Prisma (`db.photo.create`) and the new table would use the mssql pool, so **one transaction cannot span both**. The attachments POST is already non-transactional: store bytes, create the Photo, then merge `photo_urls`. | `prisma/schema.prisma:336-347`; `src/app/api/detailing/[id]/attachments/route.ts:195-241` |
| "Feature flag `agreementSigning`" | No mechanism by that name exists. The repo uses an env pair per feature plus a schema-readiness probe (see §4). | `src/lib/jobMarking/flag.ts`, `src/server/vehicleCondition/schema.ts:115-134` |
| Mobile: "caller must own the assignment" (no helper named) | The existing helpers are `callerJobAccess(pool, jobId, who)` (any CCR assigned to the job) and the pair-level `isMine` rule in delivered (email first, then name). | `src/server/mobile/jobAssignment.ts:18-25`; `delivered/route.ts:102-113` |
| "Signing record … app version" | The web `/m` has no app version. Only the native device-register route takes `appVersion`. | `src/app/api/mobile/devices/register/route.ts:10` |

Checked and correct: `MAX_ATTACHMENT_BYTES` is 10 MB and
`MAX_ATTACHMENTS_PER_REQUEST` is 10 (`src/lib/detailingAttachments.ts:15,18`).
The upload types match (`:25-33`). The voucher sign contract matches:
`signatureClientPhotoId`, 409 `SIGNATURE_PENDING`, replay by client id, and the
recorded SHA-256 (`src/app/api/mobile/voucher-forms/[id]/sign/route.ts:15-60`).
The send route behaves as described: 1–3 addresses, 10 sends per hour, 503 when
the mailer is unconfigured, 413 over 10 MB (`.../send/route.ts:29-73`). The
sample PDF matches the doc: Apeos C5571, 2 pages, A4 595.44 × 842.4, no
`/Rotate`, CropBox = MediaBox at (0,0), not encrypted, no AcroForm or `/Sig`.
Each page is a single full-page DCTDecode JPEG, 1654×2340 RGB (≈200 dpi), drawn
by `q 595.44 0 0 842.40 0 0 cm /ImN Do Q`.

---

## 2. Findings, ranked

### Critical

**C1. The offline Delivered plan has nothing to rest on.**
Delivered never goes through the queue (`useVisitMilestones.ts:73`), so it only
happens online, against the server. If the sign is still queued, for example
because the PNG has not uploaded on weak signal, the server's new check answers
409 `AGREEMENT_UNSIGNED`. The CCR is stuck, which is what flow §5 wanted to
avoid. If the client skipped the gate instead, the server would refuse anyway.
And "re-checks on sync" names no stored state to re-check: no
"delivered while the sign was pending" marker, and no alarm if that sign is
later lost. A queued sign is set aside after 24 h of `SIGNATURE_PENDING`
(`src/lib/offline/conflict409.ts:150-166`), and nobody would be told.

*Fix, recommended for v1:* drop "Delivered accepts a queued signature". When
the CCR presses Delivered, the handler first pushes that agreement's queued
items: the PNG through the photo queue, then sign or unable via
`submitOrQueue`. Then it posts Delivered. The phone is online at that moment
anyway, because Delivered needs the network. If the server still answers
`AGREEMENT_UNSIGNED` or `SIGNATURE_PENDING`, show "Signature still uploading —
Retry", with **Can't get signature** (D6) as the way out.

*Fix, only if the user wants delivery to go through with the sign still
pending:* Delivered sends
`agreement: { agreementId, clientSignId, outcome: 'signed'|'unable' }`. The
server accepts only if `agreementId` is the active awaiting row. Under the row
lock it records `pending_client_sign_id`, `pending_outcome` and
`delivered_pending_at` on the agreement, but does **not** mark it signed. The
dashboard shows amber "Signed on phone — not received yet". After N hours
without the matching sign, a derived red state reads "Signature not received",
and the sign route clears the pending fields when the matching
`clientSignId` lands. Without this state, "server re-checks on sync" cannot be
built.

**C2. A queued sign or unable is dropped as "sent" on the new 409 codes.**
`classify409` returns `drop` for any 409 on an item that is not
`conflictOn409`, a detailing report, or a voucher-generate. `flushQueue` then
deletes it as a server-side dedupe (`conflict409.ts:138-148`,
`src/lib/offline/queue.ts:1243-1265`). The service-worker replayer has a
hand-copied mirror of the same rule (`public/sw-replay.js:289,360-369`). So
`AGREEMENT_REPLACED`, `AGREEMENT_VOIDED`, `ALREADY_SIGNED` and
`NOT_OPEN_RENTAL` on a queued sign would vanish without a trace.

*Fix:*
- Queue the sign and unable items with `conflictOn409: true`. Use new kinds
  (`agreement-sign`, `agreement-unable`) and `waitsFor` the PNG's queue id, as
  `voucherOfflineSign.ts` does.
- Keep `SIGNATURE_PENDING` as the only retryable code (it already is).
- Add set-aside messages for the new codes in **both** `conflict409.ts` and
  `sw-replay.js`.
- Add an agreement wording for the stalled message. `SIGNATURE_LOST_MESSAGE`
  says "open the voucher" (`conflict409.ts:153`).
- Add labels in `src/lib/offline/queueDescribe.ts` (it switches on kind,
  `:75-120`).
- Server: look up `client_sign_id` **before** any status check, and answer 200
  with the current state when it matches. A sign that did land, followed by a
  void, must not come back as a conflict and be set aside wrongly.

**C3. The sign body does not say which document was signed.**
The sign body `{ clientSignId, signatureClientPhotoId, name, designation,
nricLast4, agreed, signedAt }` carries no agreement id and no hash of the
original. Replace is allowed while the row is awaiting (D7), and the phone may
be offline. The server therefore cannot tell that the customer signed the old
document, so it cannot raise `AGREEMENT_REPLACED`. It would stamp the
signature onto the replacement.

*Fix:*
- The mobile GET returns `agreementId` and `originalSha256`.
- The sign **and** unable bodies carry both.
- The server, under `UPDLOCK` on the agreement row, answers 409
  `AGREEMENT_REPLACED` when the id is no longer the active row, or when its
  hash differs from the stored `original_sha256`.
- Replace marks the old row `replaced` and inserts a new row. Do not overwrite
  in place: that keeps history (D7) and lets a stale id be detected.

### Important

**I1. Where the Delivered gate goes, and which legs it covers.**
Put the check after the idempotent early returns (`delivered/route.ts:114-129`),
so a re-tap after delivery still succeeds. Put it before `guardDelivery`
(`:133`), so a blocked press has no pre-open side effects. Follow the existing
coded-409 pattern: `PREOPEN_REQUIRED` on the server, mapped on the phone
through `error.code` (`src/lib/preopen/holdClient.ts:35-38`).

Decide Open-Close legs explicitly. `isOpenCloseRentalScopePair` also hands a
car over (`src/lib/openRental.ts:29-40`), and the route tests Open-Close first
(`delivered/route.ts:43`). I recommend gating both kinds of leg, because both
hand over the car.

The route's write is a read-modify-write of `workshop_scopes` with no lock
(`:86-174`). Read the agreement state in the same request, just before the
UPDATE. A Replace cannot slip past, because an awaiting row blocks Delivered
either way.

**I2. Show the phone gate through the existing sign-gate pipeline, not a new "next step".**
The action bar already turns gates into a disabled Delivered with a reason
(`src/app/m/(app)/assignments/detailing/_lib/nextAction.ts:270-326`;
`GateAction` in `src/lib/jobMarking/signGates.ts:9`). Add an agreement
`GateResult` for `delivered`. `PrimaryPlan.openVoucherStage` is
voucher-specific (`nextAction.ts:70-71,298`), so add an `openAgreement` link
target instead.

Also confirm with the user that on a rental the customer may now sign **twice**:
the voucher's open-hirer slot (a sign gate on Delivered) and the agreement.

**I3. The PNG overwrite guard does not cover the new table.**
`signatureOverwriteVerdict` only protects keys referenced by
`fc_vehicle_voucher_forms` or `fc_accident_reports`
(`src/server/vehicleVoucherForms/signatureIntegrity.ts:73-86`). The phone
uploads the agreement PNG through the same `/api/mobile/photos` key
(`signatureFile.ts:16-20`).

*Fix:* add
`IF OBJECT_ID('fc_job_agreements') IS NOT NULL SELECT TOP 1 1 AS hit FROM fc_job_agreements WHERE signature_url = @url`
to `REFERENCED_BY`. Then a re-stamp, or a check against `signature_sha256`,
never meets swapped bytes.

**I4. Putting the signed copy in `photo_urls` has side effects.**
- **Voucher PDFs go out of date.** `labelVoucherJobPhotos` drops non-images
  only by a `.pdf` suffix (`src/server/vehicleVoucherForms/jobPhotos.ts:8-14`).
  Web uploads are `/api/uploads/<cuid>` with no suffix, so the original and
  the signed copy count as "photos" in `voucherPhotoKey` (`jobPhotos.ts:63-67`).
  `draftPdfIsStale` compares that key (`issue.ts:135-140`), so every agreement
  upload or signed copy makes the job's DRAFT voucher PDF stale, and voucher
  Send answers 409 `PDF_OUT_OF_DATE` (`send/route.ts:63`). This already
  happens for any web PDF upload today; the agreement flow makes it routine on
  exactly the Open Rental jobs that carry vouchers.
  *Fix:* exclude Photo rows whose `mimeType` is not an image, or ids linked to
  an agreement, in `voucherPhotosFor` and `labelVoucherJobPhotos`.
- **Detach leaves the agreement dangling.** DELETE on attachments removes any
  URL from `photo_urls` (`attachments/route.ts:278-321`).
  *Fix:* DELETE answers 409 `AGREEMENT_LINKED` for the original or the signed
  copy of a non-voided agreement, telling the user to Void instead. Hide Remove
  on those tiles.
- Captions come from `/attachments` GET (uploader and time). The signed copy
  has no dashboard `uploadedByUserId`, because the signer is a mobile user
  (`schema.prisma:346`). Add agreement state to that GET, or a sibling query,
  so tiles can show the badges.

**I5. Storage, access and failure handling for the signed copy.**
- **Order of writes, since Prisma and mssql share no transaction:**
  1. Lock the row (`awaiting`), check the hashes, and record the signer
     fields plus `status='signed'` and `stamp_status='pending'`. Commit.
  2. Stamp, then `putStorageFile` and `db.photo.create` (+ `mapExtraAppUrl`),
     as the attachments route does at `:195-232`.
  3. Set `signed_photo_id`, `signed_sha256` and `stamp_status='done'`, then
     merge `photo_urls` if that is kept.
  4. If stamping or SharePoint fails: `stamp_status='failed'`, a
     `console.error` (AGENTS.md: never swallow), and a retry on the next GET or
     from a dashboard "Retry". Do not hold the row lock across pdf-lib and
     SharePoint (seconds on a 10 MB file).
- **Who can read it.** `/api/uploads/[id]` serves any Photo to any signed-in
  dashboard **or** mobile user, with no job check
  (`src/app/api/uploads/[id]/route.ts:18-22`). `/api/media/*`, where the
  signature PNG lives (`/uploads/breakdown-photos/unlinked/...`), has no auth
  check at all (`src/app/api/media/[...path]/route.ts:36-56`). The repo's
  pattern for signed documents with customer data is a private bucket, kept
  off SharePoint and served by checked routes
  (`src/lib/privateUploads.ts`, `PRIVATE_UPLOAD_BUCKETS = ['accident-reports',
  'damage-settlements', 'preopen-qc']`).
  **This is a decision for the user, not covered by D1–D8:** the signed copy
  in the SharePoint plate folder (the doc's choice, easy for office staff) or a
  private bucket (consistent with damage settlements). Either way, serve the
  previews and the phone's copy through the scoped agreement endpoints rather
  than raw `/api/uploads` ids.
- The mailer caps attachments at 10 MB (`src/lib/mailer.ts:44`). A 10 MB
  original plus a record page can go over. Cap agreement originals at 9 MB, or
  show the 413 clearly.

**I6. The upload flow depends on the preview choice.**
The doc shows the preview and Confirm *before* the upload (flow steps 3–4).
With server-side previews (recommended in §3), the order becomes: upload with
"Customer signs" ticked, a row is created in `placing`, the server builds the
page images and the default box, staff confirm, and the row moves to
`awaiting`.

*Fix:*
- Add `placing` and `replaced` to the status set.
- The filtered unique index covers `placing`, `awaiting`, `signed` and
  `unable`: `WHERE status IN (...)`, or `<> 'voided' AND <> 'replaced'`.
  Precedent for filtered unique indexes: `src/server/accidents/schema.ts:71,141`.
- A `placing` row is invisible to phones, does not gate Delivered, and can be
  cancelled.
- Multipart: tie each file's agreement metadata by index or by a client key.
  The route reads `formData.getAll('files')` in order (`attachments/route.ts:152`).
- Check for an active agreement *before* storing bytes; the index stays the
  final arbiter (409).

**I7. Offline sign screen: nothing caches the pages.**
The service worker never caches `/api/**` or `/uploads/**`
(`public/sw.js:17,286-287`). Unless page images and status are fetched into
IndexedDB (or the persisted query cache) when the CCR opens the job online,
the offline sign screen has no pages. Load them when the job card first loads
with an awaiting agreement. They are small server JPEG/WebP derivatives
(≈50–150 KB a page).

**I8. Who may sign on the phone, and two CCRs on one job.**
GET: `callerJobAccess(...) === 'OK'` (`jobAssignment.ts:18-25`), answering 404
otherwise, like vouchers (`src/server/vehicleVoucherForms/access.ts:1-5`).
Sign and unable: additionally, the caller holds an open, undelivered Open
Rental or Open-Close pair on the job, using the same `isMine` rule as delivered
(`delivered/route.ts:102-113`). A second CCR's sign on an already signed row
gets 409 `ALREADY_SIGNED`, set aside (C2). Unless the same `clientSignId`
replays, which is a 200. The phone must not offer "Can't get signature" while
a sign for that agreement is still queued, and the reverse; the server state
machine (`awaiting → signed | unable`, under `UPDLOCK`) is the backstop.

**I9. Re-signing after Void (D7) once the car is handed over.**
After Delivered, no gate exists. Submit Job then closes the visit
(`scope-completed/route.ts:121-123` only needs `deliveredAt`). Spell out where
a fresh awaiting agreement shows up:
- The sign screen is reachable while the CCR's Open Rental pair is not
  completed.
- After that, the dashboard tile reads "Awaiting signature — no open visit",
  and the badge on the phone card only appears for CCRs with an open pair.
- At upload, warn the office when the Open Rental leg is already delivered.

Failed Job (`useVisitMilestones.ts:123-139`) leaves the agreement `awaiting`.
Show it as "Job failed — not signed", or let the failed route mark it.

**I10. PDF stamping cases the doc does not cover.**
- **`/Rotate` (90/180/270).** Store the box in unrotated page space. Convert
  the preview's drag box into page space, and draw the signature and text with
  the matching rotation so they read upright. pdf-lib does not do this for you
  (`page.getRotation()`).
- **CropBox / MediaBox offsets.** The box is relative to the CropBox: stamp at
  `cropBox.x + box_x` and `cropBox.y + box_y`, and render the preview of the
  CropBox only. Clamp the box inside the CropBox.
- **Non-A4 or landscape last page.** Scale the default box by width and
  height separately. If the aspect ratio is far from A4, still pre-place the
  box, but warn "please check the box".
- **Encrypted files.** `PDFDocument.load` throws `EncryptedPDFError`; never use
  `ignoreEncryption: true`, because the output would be broken. Map the error
  to a clear 400.
- **Existing digital signatures** (`/Sig` fields). pdf-lib rewrites the whole
  file and breaks them. Refuse, or warn.
- **Not actually a PDF.** The route trusts `file.type`
  (`attachments/route.ts:165-177`). Check the `%PDF-` magic bytes and that
  pdf-lib can load the file. Cap the page count (e.g. ≤ 30).
- **White signature background.** The pad exports an opaque white PNG
  (`src/components/mobile/SignaturePad.tsx:19,55-56`). On the cream watermark
  of the sample it would print as a white rectangle, and it would hide the
  signature rule. Draw it with `blendMode: BlendMode.Multiply` (pdf-lib
  1.17), or turn white transparent with `sharp` first. Hash the PNG *as
  uploaded*. Fit it into the box keeping its proportions (the pad is about
  2.5:1).
- **Non-Latin names.** `safeLine` turns CJK and other non-Latin-1 text into
  `?` (`src/server/pdf/houseStyle.ts:63-80`). A Chinese name would print as
  `???`. Either check names against printable Latin-1 at the zod boundary,
  with a clear message, or embed a Unicode TTF (none is in the repo; that
  means adding `@pdf-lib/fontkit` and a font).
- **Where the stamped text goes.** The Hirer block already has labelled lines.
  Stamp the values *on* them rather than as a block under the box. Offsets
  measured on the sample, in A4 points from the bottom-left, ±3 pt; check them
  by rendering the stamped page:

  | Item | Position |
  |---|---|
  | Signature box | x 318, y 570, w 166, h 110 (the Hirer rule runs at y ≈ 567, x 318–484) |
  | Name value | x ≈ 352, baseline ≈ 555 |
  | Designation value | x ≈ 374, baseline ≈ 543 |
  | NRIC value | x ≈ 364, baseline ≈ 531 |
  | Witness name | x ≈ 356, baseline ≈ 487 |
  | Witness "NRIC No:" | ≈ 475; stays blank under D4 |
  | Date and time | under it, ≈ 463 |

  Keep these as offsets from the box in `defaultBox.ts`. When staff move the
  box far from the default, put a text block under the box instead.
- **Duplex scans** can make the last page blank. `sign_page` already exists:
  let staff pick the page in the preview, defaulting to the last. This keeps
  D1's default.

**I11. Permissions for Void.**
Actions are deny-by-default with policy v2. A non-sensitive action falls back
to module read (`src/server/accessControl.ts:112-130`). Add `void-agreement`,
`sensitive: true`, to the detailing actions in `src/lib/accessCatalog/core.ts:27-41`
(next to `delete-attachment`). Use `upload-attachment` for upload and Replace,
with legacy roles taken from `UPLOAD_ROLES` (`attachments/route.ts:36-38`).

### Minor

- **M1. Device time.** `signedAt` comes from the device clock. Accept it only
  within [received − 7 days, received + 5 min], otherwise use `received_at`.
  Stamp the device time on the page, and put both times on the record page.
- **M2. App version.** Drop it from the record page, or use the server's build
  id; the web `/m` has no app version (§1).
- **M3. Names that collide.** "Agreement" already means the Maximo rental
  agreement: `agreement_no` / `agreement_status`,
  `src/server/vehicleVoucherForms/jobAgreement.ts`,
  `/api/detailing/agreement-lookup`, `useLiveAgreement`. Prefer
  `fc_job_agreement_signings`, `src/server/agreementSigning/` and
  `AGREEMENT_SIGN_*` codes, so a "status" can't be mistaken for Maximo's.
- **M4. Audit.** The mobile audit convention is `logAudit({ userId: 0,
  userEmail: 'mobile:<id>' ... })`, fire-and-forget
  (`src/server/vehicleVoucherForms/sendCopy.ts:152-162`). Because the audit is
  best effort, the agreement rows (`replaced` and `voided` kept) plus an
  `fc_job_agreement_events` table written inside the state-change transaction
  are the actual record. Audit upload, confirm, replace, sign, unable, void,
  send and stamp failure.
- **M5. Email.** `sendVoucherCopy` and its wording are voucher-specific. Reuse
  `sendMail`, `checkRateLimit`, `escapeHtml` and the header hygiene in
  `sendCopy.ts:20-31`, with a new short composer. Record `customer_email`,
  `sent_at` and `sent_to` on the row.
- **M6. NRIC last 4.** `^[0-9]{3}[A-Z]$` fits NRIC and FIN, but not passport
  holders. Either confirm that is acceptable, or allow "N/A" with a reason.
- **M7. Badge on the job card.** "1 document to sign" needs the agreement
  status in the card query (`src/server/mobile/detailingCard.ts:240-250`).
  Use one `OUTER APPLY` or `EXISTS` behind the schema probe, not a query per
  card.
- **M8. Witness NRIC line.** It stays blank under D4. Say so in the
  verification checklist so it isn't reported as a bug.
- **M9. Whole-panel drop highlight.** Needs a dragenter/dragleave counter,
  because of the flicker noted in §1.

---

## 3. Recommendations on the open items

### 3.1 Page previews: server-side extraction, not `pdfjs-dist`

**Recommend:** build previews on the server at upload, from the PDF's own page
image, using **pdf-lib + sharp, both already dependencies** (`package.json:54,61`).

- I ran this on the sample in this check. pdf-lib read each page's single
  DCTDecode image XObject (1654×2340), and sharp resized it to an 800 px JPEG.
  Both pages came out in under a second with no new dependency, and the
  output matched the scan exactly.
- One code path serves both the dashboard Confirm view and the phone, and the
  images can be fetched ahead for offline use (I7).
- It fits the strict CSP without change: the images are same-origin, or
  `blob:` (already in `img-src`).
- Detect the case: a page whose content draws exactly one image XObject that
  covers the CropBox, with DCTDecode (or Flate RGB/Gray, which sharp can take
  as raw pixels). If any page fails the check, v1 refuses "Customer signs this
  on the phone" with "Only scanned PDFs can be signed on the phone". The file
  still uploads as a normal attachment. Stamping itself works on any PDF.
- General server rasterising (vector PDFs) is not available with current deps:
  the installed sharp has **no PDF input**
  (`sharp.format.pdf.input.buffer === false`, checked in this repo). It would
  need pdfium, mupdf or poppler: a native binary on the Windows server.

**Why not `pdfjs-dist` client-side:**
- It would be a new dependency of about 1 MB+ (core plus worker), on top of the
  300 kB app budget, and the mobile bundle needs it too.
- The production CSP has no `worker-src`, so workers fall back to `script-src
  'self' 'nonce-…'` (`src/proxy.ts:111-114`). The worker would have to be a
  same-origin static file (no `blob:` worker). pdf.js's WASM decoders
  (OpenJPEG, colour) need `'wasm-unsafe-eval'`, which the CSP lacks; they fall
  back to slower JS. `isEvalSupported` must be off.
- `style-src-attr 'none'` (`src/proxy.ts:128`) blocks style attributes that
  are in the server-rendered HTML. Styles set from JS through the CSSOM are not
  covered by it, so drawing a canvas is fine. The text and annotation layers
  would need care.
- It also solves vector PDFs, which this workflow does not have.

**Drag box under the CSP.** Position the box through the CSSOM
(`el.style.setProperty('--box-x', …)`), never with a server-rendered `style`
prop. The precedent is `src/lib/tableViews/widthVars.ts:49-80`, the column
drag preview, which notes "not governed by `style-src-attr`". Keep the box
state in page points, and convert to pixels only for display.

### 3.2 Maximo "User" for prefilling the Name

The repo has no Maximo "User" field (§1), so this prefill would mean a new
Maximo query. I advise against it as a prefill source:
- Maximo lookups have a 2.5 s timeout and pause after failures
  (`src/server/maximo/agreementLookup.ts:58-80`).
- They are unavailable offline at the customer's door.
- An agreement-level "user" is the vehicle user, not the company's authorised
  signatory.

**Recommend:** prefill Name from the job's `username`, labelled "Customer Name",
which the phone card already carries as `userName` and so is available
offline (`detailingCard.ts:76`). Make it editable, with a "check the name"
hint, and never submit it unattended. This matches how the voucher fills its
hirer: `card.company || card.userName`
(`src/app/m/(app)/voucher-forms/_components/formHelpers.ts:114-115`). Do not
prefill Designation or NRIC.

### 3.3 Where the customer email comes from

Reuse the voucher's existing chain (`src/server/vehicleCondition/prefill.ts:231-234`):
1. `fc_detailing_jobs.user_email` ("User Email" on the job;
   `detailingCard.ts:87-88`, `prefillQueries.ts:18,29`);
2. otherwise `fc_customers.email` on the latest ACTIVE `fc_agreements` row for
   the plate (`prefillQueries.ts:84-100`).

Prefill the first valid one. Let the CCR edit it or add up to 3 addresses (the
same zod rules as `send/route.ts:31-34`), and store `customer_email`,
`sent_to` and `sent_at` on the agreement row. Never send automatically.

---

## 4. Existing feature-flag mechanism

There is no central flag store. Each feature has an **env-var pair** in a small
`flag.ts`: the server reads `X_ENABLED`, and browser bundles read
`NEXT_PUBLIC_X_ENABLED` (inlined at build time).

Examples:
- `src/lib/jobMarking/flag.ts` (`JOB_MARKING_ENABLED` /
  `NEXT_PUBLIC_JOB_MARKING_ENABLED`, plus `jobMarkingEnabledInBrowserBundle()`)
- `src/lib/preopen/flag.ts` (`PREOPEN_QC_ENABLED`)
- `src/lib/vehicleCondition/flag.ts`
- `src/lib/preopen/walkaroundFlag.ts`

Each flag is paired with a **schema-readiness probe**, so code can ship before
the DDL runs:
- `hasVehicleConditionSchema()`, cached once it reports true
  (`src/server/vehicleCondition/schema.ts:115-134`)
- `agreementColumnsReady()`, which re-probes every 60 s
  (`src/server/detailing/agreementColumns.ts`)

**For this feature:**
- `src/lib/agreementSigning/flag.ts` with `AGREEMENT_SIGNING_ENABLED` and
  `NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED`, plus
  `agreementSigningEnabledInBrowserBundle()`.
- `hasAgreementSigningSchema()` in `src/server/agreementSigning/schema.ts`,
  next to an `AGREEMENT_SIGNING_DDL` array.
- `scripts/add-agreement-signing.ts`, modelled on
  `scripts/add-vehicle-condition.ts`: each DDL statement guarded, and a
  `--print-tsql` mode for running in SSMS on PROD.

`scripts/apply-migration.ts` is for Prisma migration folders, so it does not
fit a raw `fc_*` table. Delivered, the sign route and the dashboard checkbox
all no-op when the flag is off **or** the schema is missing.
