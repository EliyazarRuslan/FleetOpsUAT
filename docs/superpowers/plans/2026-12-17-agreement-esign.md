# Rental Agreement E-Signing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Office uploads a scanned rental agreement on a job; the CCR's phone collects the customer's signature at Open Rental / Open-Close handover; the server stamps it into the PDF with a signing-record page.

**Architecture:** New raw table `fc_job_agreement_signings` (+ events) behind an env flag and schema probe. Server module `src/server/agreementSigning/` owns scan detection, page-image extraction (pdf-lib + sharp), stamping (pdf-lib) and the state machine. Dashboard and mobile routes are thin; the phone reuses the voucher offline-sign pattern (PNG then sign, `waitsFor`, `conflictOn409`). Delivered is gated server-side.

**Tech Stack:** Next 16 App Router, React 19, TypeScript, mssql (`getPool`/`sql`), Prisma (`db.photo`), pdf-lib 1.17, sharp, zod, TanStack Query, vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-agreement-esign-design.md` (copied in Task 0 from `research/2026-12-17-agreement-esign-design.md`), with evidence in `research/2026-12-17-agreement-esign-buildercheck.md` (cited "BC").

## Global Constraints

- Repo: `fleetops-agreement-esign` worktree, branch `feat/agreement-esign` off `uat/main` (8768118e).
- Names: table `fc_job_agreement_signings`, events `fc_job_agreement_signing_events`, module `src/server/agreementSigning/`, client lib `src/lib/agreementSigning/`, error codes prefixed `AGREEMENT_SIGN_`. Never bare "agreement" for new identifiers (Maximo agreement already uses it).
- Flag: `AGREEMENT_SIGNING_ENABLED` (server) / `NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED` (browser). Every new route, gate, badge and tickbox no-ops (404 for new routes, pass-through for gates) when the flag is off **or** `hasAgreementSigningSchema()` is false.
- Statuses: `placing`, `awaiting`, `signed`, `unable`, `voided`, `replaced`. Stamp status: `pending`, `done`, `failed`. One row per job where status in (`placing`,`awaiting`,`signed`,`unable`).
- Scanned-only (D10): signing offered only when every page is one image XObject covering the CropBox (DCTDecode, or Flate RGB/Gray). Message: `Only scanned PDFs can be signed on the phone for now.`
- Limits: original for signing ≤ 9 MB (`9 * 1024 * 1024`), ≤ 30 pages; attachments otherwise unchanged (10 MB, 10 per request).
- NRIC: `^[0-9]{3}[A-Z]$` stamped `XXXXX` + value; or no-NRIC branch `{ noNric: true, idNote: 1–40 chars }` stamped `Passport <idNote>` when `idNote` matches `^[A-Z0-9]{1,12}$` (uppercased), else `N/A`.
- Name 1–100, designation 0–100, both printable Latin-1 only (`/^[\x20-\x7E\xA0-\xFF]*$/`); error: `Use English letters for the name (other scripts can't be printed on the PDF yet).`
- Unable reasons: `customer_refused`, `signatory_absent`, `other` (note 1–300 required for `other`).
- Void reason 3–300 chars. Device `signedAt` accepted within [received − 7 days, received + 5 min], else `received_at` used.
- Default box (A4 points, CropBox origin, from BC I10): signature x 318, y 570, w 166, h 110; value baselines relative to box bottom (y 570): name dy −15 at x 352; designation dy −27 at x 374; NRIC dy −39 at x 364; witness name dy −83 at x 356; date/time dy −107 at x 356. Scale x by `cropW/595.44`, y by `cropH/842.4`.
- Gate copy on phone: `Customer must sign the rental agreement.` Badge: `1 document to sign`. Dashboard badges: `Awaiting signature`, `Signed by <name>`, `Agreement unsigned — <reason label>`, `Voided`, `Replaced`, `Awaiting signature — no open visit`, `Job failed — not signed`, `Signed — stamping failed (Retry)`.
- Storage (D9): original and signed copy via `putStorageFile` + `db.photo.create` like `attachments/route.ts:195-232`; page images and signed PDF served to phones only through the scoped mobile routes.
- No real customer PDF in the repo. Tests build synthetic scans (Task 2 fixture).
- CSP: no `style={{}}` from server render; drag box positions set via CSSOM custom properties (pattern `src/lib/tableViews/widthVars.ts`).
- Mobile audit: `logAudit({ userId: 0, userEmail: 'mobile:<id>', … })` fire-and-forget; events table is the real record.
- Never swallow errors: every catch `console.error`s with `[agreement-signing]` prefix.
- Children never commit, push, or run the DDL against any DB. Local commits per task only if the lead says so.

## Review Focus

1. **Replace while a sign is queued offline** → replayed sign must be set aside with `AGREEMENT_SIGN_REPLACED`, never stamped on the new document (Task 4 store test, Task 12 queue test).
2. **Replay after success** (same `clientSignId` arrives twice, or after a later void) → 200 with current state, not a conflict (Task 4, Task 10).
3. **Stamping or SharePoint failure** after the row is `signed` → `stamp_status='failed'`, Delivered still allowed, dashboard shows Retry, retry produces the copy (Task 10).
4. **Second CCR / non-assigned CCR** → 404 on GET, 409 `AGREEMENT_SIGN_ALREADY_SIGNED` on a late sign (Task 10).
5. **Uploading any PDF on a voucher job** → draft voucher PDF not marked stale (Task 5).

---

### Task 0: Workspace and spec in repo (lead)

- [ ] `git -C fleetops-crm-polish fetch uat && git worktree add ../fleetops-agreement-esign -b feat/agreement-esign uat/main`; symlink `node_modules` from `../fleetops-ui-flat/node_modules`.
- [ ] Copy design doc to `docs/superpowers/specs/2026-12-17-agreement-esign-design.md`, builder check to `docs/superpowers/specs/2026-12-17-agreement-esign-buildercheck.md`, this plan to `docs/superpowers/plans/2026-12-17-agreement-esign.md`.
- [ ] Baseline: `npx tsc --noEmit` → 0 errors; `npx vitest run src/app/api/detailing src/lib/offline` → pass.
- [ ] Commit `docs: agreement e-signing spec and plan` (if authorized).

---

## Phase 1 — Server foundation

### Task 1: Flag, DDL, schema probe, script

**Files:**
- Create: `src/lib/agreementSigning/flag.ts`, `src/server/agreementSigning/schema.ts`, `scripts/add-agreement-signing.ts`
- Test: `src/lib/agreementSigning/flag.test.ts`, `src/server/agreementSigning/schema.test.ts`

**Interfaces:**
- Produces: `agreementSigningEnabled(): boolean`, `agreementSigningEnabledInBrowserBundle(): boolean`; `AGREEMENT_SIGNING_DDL: readonly string[]`; `hasAgreementSigningSchema(executor): Promise<boolean>`; `resetAgreementSigningSchemaCache(): void`; `agreementSigningReady(executor): Promise<boolean>` (= flag && schema).

- [ ] **Step 1: tests**
  - `flag.test.ts`: `'true','1','yes','on'` → true; unset/`'0'` → false; browser variant reads only `NEXT_PUBLIC_…`.
  - `schema.test.ts`: every DDL statement starts with `IF NOT EXISTS` or `IF OBJECT_ID(...) IS NULL`; DDL contains `CREATE UNIQUE INDEX UX_jas_job_active ON fc_job_agreement_signings (job_id) WHERE status IN ('placing','awaiting','signed','unable')`; probe returns false then logs once `[agreement-signing] schema missing — run npx tsx scripts/add-agreement-signing.ts`; caches true.
- [ ] **Step 2:** run `npx vitest run src/lib/agreementSigning src/server/agreementSigning/schema.test.ts` → FAIL (module missing).
- [ ] **Step 3:** implement. Flag copies `src/lib/jobMarking/flag.ts` shape (no dependency on other flags). DDL columns exactly as spec "Data" table; ids `NVARCHAR(100)`; times `DATETIME2`; `detail NVARCHAR(MAX)` on events; index `IX_jase_signing` on events. Probe copies `hasVehicleConditionSchema` (readiness = last index exists). Script copies `scripts/add-vehicle-condition.ts` including `--print-tsql`.
- [ ] **Step 4:** tests pass.
- [ ] **Step 5:** commit `feat(agreement-signing): flag, schema and DDL script`.

### Task 2: PDF scan detection and page images

**Files:**
- Create: `src/server/agreementSigning/scan.ts`, `tests/fixtures/agreementSigning/makeScanPdf.ts`
- Test: `src/server/agreementSigning/scan.test.ts`

**Interfaces:**
- Produces:
  - `makeScanPdf(opts?: { pages?: number; size?: [number, number]; rotate?: 0|90|180|270; cropOffset?: [number, number]; vector?: boolean; encrypted?: boolean }): Promise<Uint8Array>` (test helper; builds pages each drawing one sharp-generated JPEG; `vector: true` draws text instead).
  - `inspectPdf(bytes: Uint8Array): Promise<PdfInspection>` where `PdfInspection = { ok: true; pageCount: number; scanned: boolean; pages: { width: number; height: number; cropX: number; cropY: number; rotate: number }[] } | { ok: false; code: 'NOT_PDF' | 'ENCRYPTED' | 'HAS_SIGNATURES' | 'TOO_MANY_PAGES' | 'UNREADABLE'; message: string }`.
  - `extractPageImages(bytes: Uint8Array, maxWidth = 800): Promise<Buffer[]>` (JPEG per page; throws if not scanned).

- [ ] **Step 1: tests** — 2-page A4 scan → `{ok:true, pageCount:2, scanned:true}`; vector PDF → `scanned:false`; bytes `'hello'` → `NOT_PDF`; encrypted → `ENCRYPTED`; 31 pages → `TOO_MANY_PAGES`; `extractPageImages` returns 2 buffers, each JPEG (`ff d8`) with width ≤ 800 (sharp metadata); rotate 90 reported in `pages[0].rotate`; cropOffset reported in `cropX/cropY`.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** implement with pdf-lib low-level (`page.node.Resources()`, XObject dict, stream `/Filter`), `%PDF-` magic check, `EncryptedPDFError` → `ENCRYPTED`, AcroForm `/FT /Sig` → `HAS_SIGNATURES`. DCT streams passed to sharp as JPEG; Flate RGB/Gray decoded with `pako`-free path: use `sharp(raw, { raw: { width, height, channels } })` after `PDFRawStream` decode via pdf-lib `decodePDFRawStream`.
- [ ] **Step 4:** pass. **Step 5:** commit `feat(agreement-signing): scanned-PDF detection and page images`.

### Task 3: Default box and stamping

**Files:**
- Create: `src/server/agreementSigning/defaultBox.ts`, `src/server/agreementSigning/stamp.ts`, `src/server/agreementSigning/format.ts`
- Test: `defaultBox.test.ts`, `stamp.test.ts`, `format.test.ts` (same dir)

**Interfaces:**
- Produces:
  - `type Box = { x: number; y: number; w: number; h: number }` (points, CropBox-relative, unrotated page space).
  - `defaultBox(page: { width: number; height: number }): Box`; `clampBox(box: Box, page): Box` (min w 60, min h 24); `isNearDefault(box, page): boolean` (all edges within 40 pt).
  - `maskNric(input: NricInput): string` where `NricInput = { last4: string } | { noNric: true; idNote: string }`.
  - `stampAgreement(input: StampInput): Promise<Uint8Array>` with `StampInput = { original: Uint8Array; signPage: number; box: Box; signaturePng: Uint8Array; signer: { name: string; designation: string; nric: NricInput }; witnessName: string; signedAt: Date; receivedAt: Date; record: { jobId: string; plate: string; filename: string; originalSha256: string; signatureSha256: string } }`.

- [ ] **Step 1: tests**
  - `defaultBox` A4 → `{x:318,y:570,w:166,h:110}`; Letter (612×792) scales both axes; `clampBox` keeps inside page.
  - `maskNric({last4:'123A'})` → `XXXXX123A`; `{noNric:true,idNote:'e1234567'}` → `Passport E1234567`; `{noNric:true,idNote:'no id shown'}` → `N/A`.
  - `stampAgreement` on fixture: output loads; page count = original + 1; last page text (via pdf-lib content stream string search) contains `Signing record`, both SHA-256 hex values, `XXXXX123A`; sign page has one more image XObject than before; drawImage call uses Multiply (assert `/BM /Multiply` in an ExtGState of sign page); with `rotate: 90` fixture the signature XObject `cm` matrix includes rotation; with `cropOffset [20,30]` the signature `cm` translate equals `box.x+20, box.y+30`; non-default box → values block drawn below box (assert name text y < box.y).
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** implement. Font: `StandardFonts.Helvetica` via existing `safeLine` from `src/server/pdf/houseStyle.ts`. Dates `Asia/Singapore`, format `dd MMM yyyy HH:mm` via `Intl.DateTimeFormat('en-SG')`. Record page A4, house style header.
- [ ] **Step 4:** pass. Also render the stamped fixture last page to PNG in a throwaway script and look at it (lead checks image). **Step 5:** commit `feat(agreement-signing): default Hirer box and PDF stamping`.

### Task 4: Store and state machine

**Files:**
- Create: `src/server/agreementSigning/store.ts`, `src/server/agreementSigning/types.ts`, `src/server/agreementSigning/schemas.ts`
- Test: `src/server/agreementSigning/store.test.ts`, `schemas.test.ts`

**Interfaces:**
- Produces (`types.ts`): `SigningStatus`, `StampStatus`, `SigningRow` (camelCase of all columns), `SigningError` class `{ code: 'AGREEMENT_SIGN_REPLACED' | 'AGREEMENT_SIGN_VOIDED' | 'AGREEMENT_SIGN_ALREADY_SIGNED' | 'AGREEMENT_SIGN_NOT_OPEN_RENTAL' | 'AGREEMENT_SIGN_ACTIVE_EXISTS' | 'AGREEMENT_SIGN_BAD_STATE'; status: 409 }`.
- `schemas.ts`: `signBodySchema`, `unableBodySchema`, `confirmBodySchema`, `voidBodySchema` (zod, values from Global Constraints).
- `store.ts` (all take `pool` first; each state change writes an events row in the same transaction; `UPDLOCK, ROWLOCK` on reads that precede writes):
  - `createPlacing(pool, { jobId, originalPhotoId, originalUrl, originalSha256, filename, pageCount, createdBy }): Promise<SigningRow>` → `AGREEMENT_SIGN_ACTIVE_EXISTS` on unique violation (error 2601/2627).
  - `confirmPlacement(pool, id, { signPage, box }, actor)` placing → awaiting.
  - `cancelPlacing(pool, id, actor)` placing → deleted row (events row kept with `cancelled`).
  - `replaceSigning(pool, id, newPlacing, actor)` awaiting → replaced, inserts new placing, sets `replaced_by_id`.
  - `voidSigning(pool, id, reason, actor)` signed|unable → voided.
  - `recordSign(pool, { signingId, originalSha256, clientSignId, signer, signatureUrl, signatureSha256, witness, signedAtDevice })`: looks up `client_sign_id` first → returns `{ replay: true, row }`; else row must be the active awaiting row with matching hash → signed + `stamp_status='pending'`; else `REPLACED` (row replaced or hash differs), `VOIDED`, `ALREADY_SIGNED`.
  - `recordUnable(pool, { signingId, originalSha256, clientId, reason, note, witness })` same lookup order → unable.
  - `setStampResult(pool, id, { ok: true, signedPhotoId, signedUrl, signedSha256 } | { ok: false })`.
  - `getActiveForJob(pool, jobId)`, `getHistoryForJob(pool, jobId)`, `getById(pool, id)`.
  - `clampSignedAt(device: Date | null, received: Date): Date`.

- [ ] **Step 1: tests** (mock pool recording SQL + inputs, as `attachments/route.test.ts` does): each transition from allowed state succeeds and inserts an events row; each from disallowed state throws `AGREEMENT_SIGN_BAD_STATE`; `recordSign` replay with same `clientSignId` on a now-voided row → `{replay:true}`; stale `signingId` of a replaced row → `AGREEMENT_SIGN_REPLACED`; hash mismatch → `REPLACED`; second sign different clientSignId → `ALREADY_SIGNED`; `clampSignedAt` boundaries (−7 d −1 s → received; +5 min +1 s → received; inside → device). Schemas: NRIC accept `123A`, reject `12A3`, `1234`; noNric branch; Latin-1 rejects `林`; `other` reason needs note.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** pass. **Step 5:** commit `feat(agreement-signing): signing store and state machine`.

### Task 5: Integrity guard and voucher photo exclusion

**Files:**
- Modify: `src/server/vehicleVoucherForms/signatureIntegrity.ts:73-86`, `src/server/vehicleVoucherForms/jobPhotos.ts:8-14,63-67`
- Test: existing `signatureIntegrity.test.ts`, `jobPhotos.test.ts` (extend)

**Interfaces:** Consumes Photo `mimeType` (Prisma). No new exports.

- [ ] **Step 1: tests** — `REFERENCED_BY` includes a guarded query on `fc_job_agreement_signings WHERE signature_url = @url`, wrapped in `IF OBJECT_ID('fc_job_agreement_signings') IS NOT NULL`; `voucherPhotosFor` / `labelVoucherJobPhotos` drop `/api/uploads/<id>` entries whose Photo `mimeType` is not `image/*`; `voucherPhotoKey` unchanged when a PDF upload is added to `photo_urls`.
- [ ] **Step 2:** FAIL. **Step 3:** implement (one `db.photo.findMany({ where: { id: { in } }, select: { id, mimeType } })` per call). **Step 4:** pass + `npx vitest run src/server/vehicleVoucherForms` green. **Step 5:** commit `fix(vouchers): ignore non-image uploads in voucher photo set; guard agreement signatures`.

---

## Phase 2 — Dashboard

### Task 6: Attachments route — signing flag, delete guard, tile state

**Files:**
- Modify: `src/app/api/detailing/[id]/attachments/route.ts`
- Create: `src/server/agreementSigning/upload.ts`
- Test: `src/app/api/detailing/[id]/attachments/route.test.ts` (extend), `src/server/agreementSigning/upload.test.ts`

**Interfaces:**
- Consumes: Task 1 `agreementSigningReady`, Task 2 `inspectPdf`, Task 4 `createPlacing`, `getActiveForJob`.
- Produces: multipart field `signFlags` = JSON `number[]` (indexes into `files`); POST response adds `signing?: { id: string; status: 'placing' } | { error: { code: string; message: string } }`; GET response adds `signings: { photoId: string; role: 'original' | 'signed'; signingId: string; status: SigningStatus; stampStatus: StampStatus | null; signerName: string | null; unableReason: string | null; noOpenVisit: boolean; jobFailed: boolean }[]`; POST adds `warning?: 'LEG_ALREADY_DELIVERED'` when the Open Rental leg is already delivered (UI: `The car is already handed over — the CCR can still sign while the visit is open.`).
- `startSigningForUpload(pool, { jobId, photoId, url, bytes, filename, actor }): Promise<{ id: string } | { error: { code; message } }>` in `upload.ts`. Checks: job is Open Rental or Open-Close (`isOpenRentalJob`/`isOpenCloseRentalScopePair` from `src/lib/openRental.ts`), no active signing, ≤ 9 MB, `inspectPdf` ok and scanned.

- [ ] **Step 1: tests** — flag off: `signFlags` ignored, response unchanged; flagged scanned PDF on Open Rental job → `signing.status='placing'`; vector PDF → `signing.error.code='AGREEMENT_SIGN_NOT_SCANNED'` with the exact message, file still attached; non-Open-Rental job → `AGREEMENT_SIGN_NOT_OPEN_RENTAL`; active exists → checked before `putStorageFile` is called for that file; DELETE of a URL tied to a non-voided signing → 409 `AGREEMENT_SIGN_LINKED`; GET includes `signings` with `noOpenVisit` true when no open undelivered/uncompleted pair and `jobFailed` true on failed jobs; POST on delivered leg returns the warning.
- [ ] **Step 2–4:** FAIL → implement → pass. **Step 5:** commit `feat(agreement-signing): start signing from job attachments upload`.

### Task 7: Dashboard signing routes and permission

**Files:**
- Create: `src/app/api/detailing/[id]/agreement-signing/route.ts` (GET), `…/confirm/route.ts`, `…/cancel/route.ts`, `…/replace/route.ts`, `…/void/route.ts`, `…/retry-stamp/route.ts`, `…/pages/[page]/route.ts`
- Create: `src/server/agreementSigning/pageImages.ts`, `src/server/agreementSigning/finishStamp.ts`
- Modify: `src/lib/accessCatalog/core.ts:27-41`
- Test: one `route.test.ts` per route dir; `pageImages.test.ts`, `finishStamp.test.ts`

**Interfaces:**
- `getPageImage(signingId: string, page: number): Promise<Buffer>` — extracts from stored original, caches in-memory LRU (max 50 entries).
- `finishStamp(pool, signingId): Promise<{ ok: boolean }>` — loads row (must be `signed`, `stamp_status` pending|failed), verifies original and PNG hashes, `stampAgreement`, `putStorageFile` (sub path same plate folder as attachments, filename `<original-base>-signed.pdf`), `db.photo.create` (`category: 'detailing'`, `mimeType: 'application/pdf'`), `mapExtraAppUrl`, `setStampResult`, `mergeDetailingJobPhotoUrls`; on any throw → `setStampResult({ok:false})`, `console.error`, returns `{ok:false}`. Never holds a DB lock while stamping.
- Access: add `{ key: 'void-agreement', label: 'Void Signed Agreements', sensitive: true }` to detailing actions; upload/confirm/cancel/replace/retry use `upload-attachment`; GET/pages use `requireModuleView('detailing')`.
- Route bodies: confirm `{ signPage, box }`; replace multipart `file` (+ runs Task 6 checks); void `{ reason }`.

- [ ] **Step 1: tests** — each route: 404 when flag/schema off; 403 path via mocked `requireModuleAction`; happy path calls the store function with parsed body; zod failure → 400 with message; `SigningError` → 409 with `code`. `finishStamp`: hash mismatch → `ok:false`, row `failed`, no storage write; storage throws → `failed`; success → photo created, `photo_urls` merged, `done`.
- [ ] **Step 2–4.** **Step 5:** commit `feat(agreement-signing): dashboard signing routes`.

### Task 8: Drop panel on Add attachments

**Files:**
- Create: `src/components/ui/FileDropPanel.tsx`, `src/components/ui/FileDropPanel.test.tsx`
- Modify: `src/app/(dashboard)/command-center/_components/JobAttachments.tsx:152-192`

**Interfaces:**
- `FileDropPanel({ accept: string; multiple?: boolean; maxFiles?: number; title: string; hint?: string; disabled?: boolean; onFiles: (files: File[]) => void })` — drop area + Browse button; dragenter/dragleave counter; whole panel `data-drag="true"` while dragging; keyboard: Browse is a real `<button>`; announces count via `aria-live`.
- JobAttachments: "+ Add attachments" toggles the panel; selected files list with remove (×) and, for PDFs when `agreementSigningEnabledInBrowserBundle()` and job is Open Rental/Open-Close and no active signing, a checkbox `Customer signs this on the CCR phone` (only one PDF may be ticked); Upload sends `signFlags`.

- [ ] **Step 1: tests** — drop of 2 files calls `onFiles` with both; nested dragenter/leave keeps `data-drag` true until counter 0; Browse opens input (`click` spy); `multiple` reflected on input; JobAttachments (existing test file or new `JobAttachments.test.tsx`): ticking a second PDF unticks the first; flag off hides checkbox; upload FormData contains `signFlags` `[i]`.
- [ ] **Step 2–4.** Existing `UploadDropzone` untouched (spreadsheet flows keep working). **Step 5:** commit `feat(attachments): drag-and-drop panel with customer-signs option`.

### Task 9: Placement view, tile badges and actions

**Files:**
- Create: `src/app/(dashboard)/command-center/_components/agreementSigning/PlacementDialog.tsx`, `SigningBadge.tsx`, `SigningActions.tsx`, `useJobSigning.ts`, `boxVars.ts`
- Modify: `src/components/ui/case/CaseAttachments.tsx` (optional `renderTileExtra?: (url: string) => ReactNode` and `hideRemove?: (url: string) => boolean`; other 7 importers unchanged), `JobAttachments.tsx`
- Test: `PlacementDialog.test.tsx`, `SigningBadge.test.tsx`, `boxVars.test.ts`, `CaseAttachments.test.tsx` (extend)

**Interfaces:**
- `useJobSigning(jobId)` — TanStack Query on `GET …/agreement-signing`; mutations confirm/cancel/replace/void/retry invalidating it and the attachments query.
- `PlacementDialog({ jobId, signing, onClose })` — page thumbnails (`…/pages/[n]`), last page selected, box draggable + 4 corner handles (pointer events, keyboard arrows move 2 pt, Shift = 10 pt); box kept in page points, converted for display; positions via `setBoxVars(el, box, scale)` writing `--box-x/-y/-w/-h` with `el.style.setProperty`. Buttons `Confirm`, `Reset to default`, `Cancel signing`.
- `SigningBadge({ state })` — exact copy from Global Constraints; tones: amber `--status-warning-*`, green `--status-success-*`, red `--status-danger-*`, grey neutral tokens.
- `SigningActions` — Replace (awaiting), Void (signed|unable; dialog with reason textarea, min 3), Retry (stamp failed), Download original / signed.

- [ ] **Step 1: tests** — `boxVars`: points→px at scale 1.5; dialog: Confirm posts current box; arrow key moves box 2 pt; box can't leave page (clamped); `Reset to default` restores `{318,570,166,110}` on A4; badge copy per state; Remove hidden for signing files; Void requires reason.
- [ ] **Step 2–4.** **Step 5:** commit `feat(agreement-signing): placement dialog, badges and actions`.

---

## Phase 3 — Phone

### Task 10: Mobile signing API

**Files:**
- Create: `src/app/api/mobile/assignments/[id]/agreement-signing/route.ts` (GET), `…/sign/route.ts`, `…/unable/route.ts`, `…/send/route.ts`, `…/pages/[page]/route.ts`, `…/signed/route.ts` (signed PDF)
- Create: `src/server/agreementSigning/mobileAccess.ts`, `src/server/agreementSigning/sendCopy.ts`
- Test: `route.test.ts` per dir, `mobileAccess.test.ts`, `sendCopy.test.ts`

**Interfaces:**
- Consumes: Task 4 store, Task 7 `finishStamp`, `getPageImage`; `callerJobAccess` (`src/server/mobile/jobAssignment.ts:18-25`); voucher `signatureUrlFor`, `storedSignatureBytes`, `sha256Hex`.
- `mobileSigningAccess(pool, assignmentId, mobileUser): Promise<{ jobId: string; canSign: boolean } | null>` — null → 404; `canSign` = caller holds an open, undelivered Open Rental or Open-Close pair (same `isMine` rule as `delivered/route.ts:102-113`).
- GET → `{ signingId, originalSha256, status, stampStatus, signPage, pageCount, box, pageWidth, pageHeight, prefill: { name: string; emails: string[] }, signedUrl: string | null, canSign }` or `{ signing: null }`. Prefill name = job `username`; emails = job `user_email` then plate's active `fc_customers.email` (reuse `prefillQueries.ts:18-29,84-100`).
- sign POST body = `signBodySchema`; flow: access (`canSign` else 409 `AGREEMENT_SIGN_NOT_OPEN_RENTAL`) → resolve PNG (`SIGNATURE_PENDING` 409 retryable until bytes readable) → `recordSign` → respond `{ signing }` immediately → `finishStamp` via `after()` (next/server) so the phone isn't held; replay → 200 current state.
- unable POST body = `unableBodySchema`.
- send POST `{ to: string[] }` (1–3 emails) → `sendSigningCopy` reusing `sendMail`, `checkRateLimit` (10/hr per mobile user), header hygiene from `vehicleVoucherForms/sendCopy.ts:20-31`; 409 `AGREEMENT_SIGN_NOT_STAMPED` if no signed copy; 503 when mailer unconfigured; records `customer_email`, `sent_to`, `sent_at`.

- [ ] **Step 1: tests** — Review Focus 2, 3, 4: replay 200; stamp failure leaves response 200 and row `failed`; non-assigned CCR GET 404; assigned but pair delivered → `canSign:false`, sign → 409; PNG missing → 409 `SIGNATURE_PENDING`; send without stamped copy → 409; send rate limit 11th → 429.
- [ ] **Step 2–4.** **Step 5:** commit `feat(agreement-signing): mobile signing API`.

### Task 11: Delivered gate and job card flag

**Files:**
- Modify: `src/app/api/mobile/assignments/[id]/delivered/route.ts` (after early returns `:114-129`, before `guardDelivery` `:133`; also fix stale "MANDATORY" comment `:56-57`), `src/server/mobile/detailingCard.ts:240-250`
- Create: `src/server/agreementSigning/deliveredGate.ts`
- Test: `delivered/route.test.ts` (extend), `deliveredGate.test.ts`, `detailingCard.test.ts` (extend)

**Interfaces:**
- `signingBlocksDelivery(pool, jobId, target): Promise<boolean>` — true when flag+schema on, target is Open Rental or Open-Close open leg, and active signing status is `awaiting` (placing/signed/unable never block).
- Card DTO gains `agreementToSign: boolean` (single `OUTER APPLY`/`EXISTS` behind schema probe; false when flag off).
- Delivered 409 body: `{ success:false, error:'Customer must sign the rental agreement.', code:'AGREEMENT_SIGN_REQUIRED' }`.

- [ ] **Step 1: tests** — awaiting on Open Rental → 409 code; on Open-Close → 409; signed/unable → proceeds; re-tap after already delivered → idempotent 200 even if a new signing is awaiting; blocked press does not call `guardDelivery`; flag off → proceeds; card flag true only for awaiting.
- [ ] **Step 2–4.** **Step 5:** commit `feat(agreement-signing): gate Delivered on unsigned agreement`.

### Task 12: Offline queue support

**Files:**
- Create: `src/app/m/(app)/assignments/detailing/_lib/agreementOfflineSign.ts`
- Modify: `src/lib/offline/conflict409.ts`, `public/sw-replay.js:289,360-369`, `src/lib/offline/queueDescribe.ts:75-120`
- Test: `agreementOfflineSign.test.ts`, `src/lib/offline/queue.agreementSign.test.ts`, `src/lib/offline/swReplay.agreement.test.ts`, `queueDescribe.test.ts` (extend)

**Interfaces:**
- Kinds: `AGREEMENT_SIGN_KIND = 'agreement-sign'`, `AGREEMENT_UNABLE_KIND = 'agreement-unable'`.
- `signAgreementOffline({ assignmentId, signingId, originalSha256, png: Blob, fields }): Promise<{ status: 'signed'; signing } | { status: 'queued'; queueId: string }>` — mints `clientPhotoId` and `clientSignId`, places PNG (pattern `voucherOfflineSign.ts` `placeSignaturePng`), then `submitOrQueue({ kind: AGREEMENT_SIGN_KIND, conflictOn409: true, waitsFor: pngQueueId? })`.
- `markUnableOffline({ assignmentId, signingId, originalSha256, reason, note })`.
- `flushSigningFor(assignmentId): Promise<'clear' | 'pending'>` — pushes queued items of both kinds (and their PNG) for that assignment now; used by the Delivered press.
- `pendingSigningFor(assignmentId): Promise<'sign' | 'unable' | null>` — what is queued (to hide the other option).
- Set-aside messages for `AGREEMENT_SIGN_REPLACED`: `The office replaced the agreement after it was signed. Ask the customer to sign the new one.`; `_VOIDED`: `The office voided this agreement.`; `_ALREADY_SIGNED`: `This agreement was already signed on another phone.`; `_NOT_OPEN_RENTAL`: `This visit can no longer take the agreement signature.`; stalled PNG: `The signature image never uploaded. Open the agreement and sign again.` Same strings in `sw-replay.js`.

- [ ] **Step 1: tests** — Review Focus 1: queued sign replayed against 409 `AGREEMENT_SIGN_REPLACED` → set aside with message (both `flushQueue` and sw-replay); `SIGNATURE_PENDING` → retry; sign waits for PNG; `pendingSigningFor` reports queued kind; `queueDescribe` labels `Agreement signature` / `Agreement — can't sign`.
- [ ] **Step 2–4.** **Step 5:** commit `feat(agreement-signing): offline queue for agreement signs`.

### Task 13: Phone sign screen and offline prefetch

**Files:**
- Create: `src/app/m/(app)/assignments/detailing/agreement/page.tsx`, `_components/AgreementPages.tsx`, `_components/AgreementSignForm.tsx`, `_components/UnableSheet.tsx`, `_components/SendCopySheet.tsx`, `_lib/useAgreementSigning.ts`, `_lib/prefetchSigning.ts`
- Test: `AgreementSignForm.test.tsx`, `UnableSheet.test.tsx`, `useAgreementSigning.test.ts`, `prefetchSigning.test.ts`

**Interfaces:**
- Route: `/m/assignments/detailing/agreement?assignment=<id>`.
- `useAgreementSigning(assignmentId)` — query persisted (existing `queryPersistence.ts`); returns GET payload + `pending` from `pendingSigningFor`.
- `prefetchSigning(assignmentId)` — fetches GET payload and every page image into Cache Storage key `agreement-pages-v1` (or IndexedDB via `idbStorage.ts`) when the card has `agreementToSign`; called from the job page on load.
- `AgreementSignForm` — reuses `src/components/mobile/SignaturePad.tsx`; fields Name (prefilled, hint `Check the name matches the customer's ID`), Designation, NRIC `XXXXX[____]` with toggle `No NRIC/FIN` → `Passport no. or note`; witness line `Witness: <CCR> (you) · <now>`; checkbox `I have read and agree to the terms of this agreement`; `Sign agreement` disabled until pad non-empty, name valid, NRIC valid, box ticked. After sign: last page image with signature PNG overlaid at box (CSS vars), then real PDF link when `signedUrl` arrives.
- `UnableSheet` — 3 reasons, note required for Other, `Confirm`.
- `SendCopySheet` — prefilled emails, add up to 3, `Send copy`.

- [ ] **Step 1: tests** — button disabled states; NRIC toggle swaps validation; Latin-1 error copy; offline (mock `submitOrQueue` → queued) shows `Saved on this phone — will upload when online`; unable hidden while a sign is queued and vice versa; prefetch stores all pages.
- [ ] **Step 2–4.** **Step 5:** commit `feat(agreement-signing): phone sign screen`.

### Task 14: Action bar gate and Delivered press

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/_lib/nextAction.ts:270-326` (+ `PrimaryPlan` `openAgreement?: true`), `_lib/useVisitMilestones.ts:59-90`, `_components/DetailingActionBar.tsx`, assignments list card (`src/app/m/(app)/assignments/_components/*` card) for the badge
- Test: `nextAction.test.ts`, `useVisitMilestones.test.ts` (extend/create), card test

**Interfaces:**
- `NextActionInput` gains `agreementToSign: boolean` and `agreementPending: 'sign' | 'unable' | null`.
- When `agreementToSign && !agreementPending` on a delivered-eligible Open Rental/Open-Close leg: Delivered disabled, reason `Customer must sign the rental agreement.`, `openAgreement: true` (action bar renders `Get agreement signed` link to the sign screen).
- When `agreementPending`: Delivered enabled; press calls `flushSigningFor` first; `'pending'` or server 409 `AGREEMENT_SIGN_REQUIRED`/`SIGNATURE_PENDING` → inline `Signature still uploading — Retry` + `Can't get signature` link.
- Card badge `1 document to sign` when `agreementToSign`.

- [ ] **Step 1: tests** — gate reason and link; pending → enabled; Delivered press order (flush before post, asserted by call order); 409 shows retry copy; badge shown/hidden.
- [ ] **Step 2–4.** **Step 5:** commit `feat(agreement-signing): Delivered gate on the phone`.

---

## Phase 4 — Proof (lead)

### Task 15: Gates and end-to-end verification

- [ ] Gates: `npx tsc --noEmit` 0; `npx vitest run` all pass; `npx eslint .` 0 errors; `npm run build` OK.
- [ ] **Needs user OK:** `npx tsx scripts/add-agreement-signing.ts` on UAT (GBWH03V) only.
- [ ] Dev server with flags on; drive as a user (Playwright, desktop 1440 + phone 390):
  1. Office drags synthetic scan + a vector PDF → vector shows scanned-only message; tick scan → placement dialog → Confirm → `Awaiting signature`; Remove hidden.
  2. Phone: card badge; Delivered disabled with reason; open sign screen; go offline (context.setOffline) after prefetch; sign; reconnect; press Delivered → flush then delivered.
  3. Download signed PDF; render last two pages to PNG; check signature on Hirer line without white block, name, designation, `XXXXX123A`, witness, date; record page hashes equal recomputed SHA-256.
  4. Unable path → red tile. Replace while a sign is queued → set aside with replaced message. Void → re-sign.
  5. Voucher draft PDF still sendable after uploads.
- [ ] Keep screenshots, recording, hash check output under `proof/agreement-esign/`. Report proven vs not proven (real phones, real SharePoint on UAT server, PROD).
