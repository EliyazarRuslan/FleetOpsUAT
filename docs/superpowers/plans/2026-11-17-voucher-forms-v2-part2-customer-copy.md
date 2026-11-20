# Voucher Forms v2 — Part 2: PDF per signed stage, preview, Email / WhatsApp — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After every customer signature the CCR gets a PDF of the voucher so far and can email it or share it to WhatsApp; before a signature the CCR can show the customer a watermarked draft PDF.

**Architecture:** The existing generate endpoint learns to issue while the voucher is still a draft: signed stages print in full, unsigned stages print as a one-line "Pending" block, the file name is derived from the set of signatures so a replay produces the same file, and the voucher stays `DRAFT` until the last required signature, when it finalises as today. A new read-only preview endpoint renders the current draft with a watermark and stores nothing. On the phone, a signed stage issues its PDF automatically and opens the existing customer-copy step with two actions, Email and WhatsApp (the phone's share sheet).

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, pdf-lib (`src/server/vehicleVoucherForms/pdf.ts`), zod, vitest + Testing Library, Playwright harness (`e2e/playwright.condition.config.ts`).

**Spec:** `docs/superpowers/specs/2026-11-16-voucher-forms-v2-design.md` §10 (approved 2026-11-16; preview added the same day). §11 (second CCR) is Part 3 — not here.

## Global Constraints

- Read `node_modules/next/dist/docs/` for any Next API you touch (AGENTS.md: "This is NOT the Next.js you know").
- **No DB migration.** Use the existing columns (`status`, `pdf_url`, `signed_at`, `sent_at`, `sent_to`, `customer_email`, `section_locks`). No row is deleted.
- A voucher stays `DRAFT` until every required signature is in; only then `SIGNED` (existing `finalizeVoucher`). Signed stages stay locked exactly as today.
- Stored PDF url shape is unchanged: `/uploads/voucher-forms/<id>/<36 chars of [0-9a-f-]>.pdf`; stored file URLs must match `^/uploads/`.
- An issued PDF file is never overwritten with different content. The same set of signatures always yields the same file name.
- A preview is never stored, never becomes `pdf_url`, never changes status, and cannot be emailed by the server.
- Legal paragraphs and footnotes print character for character; the short on-screen wording never prints.
- Unsigned stages on an issued PDF print as exactly one line under their section bar: `Pending — not yet completed`. No fields, no acknowledgement, no signature card, no condition block for that stage.
- Preview watermark text exactly `DRAFT — NOT SIGNED`, on every page.
- WhatsApp = the phone's share sheet with the PDF file attached (`customerCopy/sharePdf.ts`). No WhatsApp Business API, no public link, no server send. The record line reads `Shared from this phone at HH:mm`; nothing may say it was sent or received.
- Email keeps today's server rules: 1–3 recipients, note ≤ 500 chars, 10 sends per mobile user per hour, mailer status, 10 MB cap, audit `VOUCHER_SENT` (recipients only).
- Owner-only access is unchanged (another mobile user gets 404).
- Offline: replay idempotency (`clientSignatureId`) unchanged; the page queue (`src/lib/offline/queue.ts`) and `public/sw-replay.js` stay in step; every other queue user behaves as before.
- Tokens only — no hex. `StatusBadge`, `.card`, `.interactive`. Nothing overflows at 320 px.
- Immutability; no `console.log`; no `any` in application code; explicit types on exported functions; parameterised SQL; reads via `getReadPool()`, mutations via `getPool()` (follow the surrounding code).
- react-doctor must stay at 100 (`npx -y react-doctor@latest . --score`), with no suppression comments: keep page / card functions thin, extract sub-components and hooks.
- Commit per task on `feat/voucher-forms-v2` (Eliyazar asked for Part 1 to be committed and Part 2 started on 2026-11-17). Conventional commit messages, no attribution lines. Never push. Leave the uncommitted `next.config.ts` dev tweak out of every commit (`git add` named paths only, never `git add -A` / `git add .`).
- A dev server runs from this worktree under PM2 on port 4014 for Eliyazar's manual testing — do not stop or restart it, and do not run `npm run build` while it runs (Task 5 says when a build is allowed).

## Review Focus

1. Offline replay of the same issue (sign queued, generate queued, both replayed twice) → one PDF file for that set of signatures, `pdf_url` points at it, no second document, no error. Test in Task 2.
2. A generate queued behind a sign that has not reached the server yet → answers "pending" and is retried, never issues a PDF that lacks the stage the CCR just signed. Test in Task 2.
3. Email asked for while the voucher is still `DRAFT` with one signed stage → sends the interim PDF; asked with no signed stage → 409; the email subject/body does not claim the voucher is complete. Test in Task 2.
4. Preview of a voucher with unsaved edits on the phone → the phone saves first, then previews; a preview request for someone else's voucher is 404; preview output is never cached or stored. Test in Tasks 3 and 4.
5. Customer copy step when the phone cannot share files (desktop browser, old WebView) → the PDF downloads and the screen says so; when offline → the step says a connection is needed and nothing is queued for email. Test in Task 4.

---

## File Structure

| File | Change | Responsibility |
|------|--------|----------------|
| `src/server/vehicleVoucherForms/pdf.ts` | modify | `pendingSections` and `watermark` render options |
| `src/server/vehicleVoucherForms/pdfWatermark.ts` | create | draw the diagonal watermark on a page (keeps `pdf.ts` from growing) |
| `src/server/vehicleVoucherForms/issue.ts` | create | `issueFileName`, `signedStageKeys`, `issueVoucher()` — the one place that decides interim vs final |
| `src/server/vehicleVoucherForms/store.ts` (or `store.write.ts`) | modify | `setInterimPdf(id, pdfUrl)` |
| `src/server/vehicleVoucherForms/attach.ts` | modify | job attachment shows only the latest PDF of a voucher |
| `src/server/vehicleVoucherForms/schemas.ts` | modify | `generateVoucherSchema` gains `expectSlots` |
| `src/app/api/mobile/voucher-forms/[id]/generate/route.ts` | modify | thin wrapper over `issueVoucher` |
| `src/app/api/mobile/voucher-forms/[id]/pdf/route.ts`, `send/route.ts` | modify | accept a draft that has an issued PDF |
| `src/app/api/mobile/voucher-forms/[id]/preview/route.ts` | create | watermarked draft PDF, not stored |
| `src/server/vehicleVoucherForms/sendCopy.ts` | modify | wording for an interim copy |
| `src/app/m/(app)/voucher-forms/_components/voucherOfflineSign.ts`, `useVoucherSync.ts` | modify | issue after each signed stage, `expectSlots` |
| `src/app/m/(app)/voucher-forms/_components/customerCopy/*` | modify | Email + WhatsApp actions, "Shared from this phone" line, offline state |
| `src/app/m/(app)/voucher-forms/_components/StageIssuedSheet.tsx`, `PreviewPdfButton.tsx`, `previewPdf.ts` | create | after-sign step; preview action |
| `src/app/m/(app)/voucher-forms/detail/page.tsx`, `VoucherEditorFooter.tsx` | modify | wire the above; "View PDF" when one exists |
| `e2e/condition.spec.ts`, `docs/ops/vehicle-condition-rollout.md` | modify | journeys and rollout note |

---

### Task 1: PDF — pending stages and watermark

**Files:**
- Modify: `src/server/vehicleVoucherForms/pdf.ts`
- Create: `src/server/vehicleVoucherForms/pdfWatermark.ts`
- Test: `src/server/vehicleVoucherForms/pdf.vouchers.test.ts`, `pdf.golden.test.ts`

**Interfaces:**
- Produces: `renderVoucherPdf(form, template, loader, jobPhotoUrls, conditions, options?)` gains a last optional argument `options?: { pendingSections?: ReadonlySet<string>; watermark?: string }`. With `options` absent or empty the output is byte-identical to today (existing golden hashes unchanged).
- Produces: `PENDING_STAGE_TEXT = 'Pending — not yet completed'` and `DRAFT_WATERMARK = 'DRAFT — NOT SIGNED'` exported from `pdf.ts`.

- [ ] **Step 1: Write the failing tests** (use the file's existing fixtures and `__fixtures__/pdfText.ts` helpers)

- Rental with `open` signed and `pendingSections: new Set(['close'])`: text contains the Open stage's rows, `OPEN_ACK` once and one signature card; contains "Close rental" followed by `Pending — not yet completed` (apply `safeLine` to the expected text as the other tests do); does **not** contain `CLOSE_ACK`, any Close row label after the Close bar (e.g. no second "Remote / key set"), or a second signature card.
- Exchange with only `repl-out` signed and the other three stages pending: both group headings print once; three `Pending — not yet completed` lines; `SWOP_ACK` once.
- `details` is never pending: passing `details` in `pendingSections` is ignored (it prints in full).
- The condition block of a pending stage is not rendered even when conditions for it are supplied.
- `watermark: DRAFT_WATERMARK` → every page's extracted text contains `DRAFT - NOT SIGNED` / the `safeLine` form of the constant (assert per page, on a voucher long enough for ≥ 3 pages); no watermark text when the option is absent.
- With a watermark and nothing pending, all stages print in full (a preview shows the customer everything they are about to sign).
- Existing goldens: unchanged hashes. Add one golden for the rental-with-pending case.

- [ ] **Step 2: Run to verify failure** — `npx vitest run src/server/vehicleVoucherForms/pdf` → new tests FAIL, existing pass.

- [ ] **Step 3: Implement**

- In the section loop, a section whose key is in `pendingSections` and that has at least one signature slot renders its bar (with group heading and subtitle as usual) and one line of `PENDING_STAGE_TEXT` in the secondary text style, then continues to the next section.
- Watermark: after all pages are laid out, draw the text on every page — large, diagonal (about 35°), centred, in the faint ink already used for unchosen options at low opacity, behind nothing important being unreadable (it is drawn last, so keep opacity ≤ 0.12). Put the drawing in `pdfWatermark.ts` (`drawWatermark(page, font, text): void`).
- Do not change line heights, `ensureSpace` amounts or anything on the no-options path.

- [ ] **Step 4: Run to verify pass** — `npx vitest run src/server/vehicleVoucherForms` → PASS; `npx tsc --noEmit` clean. Render one sample of each (pending, watermark) to the session scratchpad and look at it.

- [ ] **Step 5: Commit**

```bash
git add src/server/vehicleVoucherForms/pdf.ts src/server/vehicleVoucherForms/pdfWatermark.ts src/server/vehicleVoucherForms/pdf.vouchers.test.ts src/server/vehicleVoucherForms/pdf.golden.test.ts src/server/vehicleVoucherForms/__fixtures__
git commit -m "feat(vouchers): PDF can print unsigned stages as pending and carry a draft watermark"
```

---

### Task 2: Issue a PDF while the voucher is still a draft

**Files:**
- Create: `src/server/vehicleVoucherForms/issue.ts`
- Modify: `store` module (add `setInterimPdf`), `attach.ts`, `schemas.ts`, `sendCopy.ts`, `generate/route.ts`, `pdf/route.ts`, `send/route.ts`
- Test: `src/server/vehicleVoucherForms/issue.test.ts`; extend `generate/route.test.ts`, `pdf/route.test.ts`, `send/route.test.ts`, `sendCopy.test.ts`, `attach` test, the store test

**Interfaces:**
- Consumes: `renderVoucherPdf(..., options)` (Task 1); `completedSignatureSections` (`src/lib/vehicleVouchers/sectionLocks.ts`); `stagesMissingReadings`, `verifyingSignatureLoader`, `loadVoucherPdfConditions`, `putUpload`, `finalizeVoucher` (existing).
- Produces (`issue.ts`):
  - `signedStageKeys(template: VoucherTemplate, signatures: readonly VoucherSignature[]): string[]` — sections with a required slot, all required slots signed (template order).
  - `pendingStageKeys(template, signatures): string[]` — sections with a required slot not in the above.
  - `issueFileName(voucherId: number, signatures: readonly VoucherSignature[]): string` — deterministic, 36 characters of `[0-9a-f-]` in UUID layout (8-4-4-4-12) + `.pdf`, derived from SHA-256 of `voucherId` and, for every signature sorted by `slotKey`: `slotKey`, `signedAt`, `sha256 ?? url`. Same inputs → same name; any added or changed signature → different name.
  - `type IssueOutcome = { kind: 'issued'; pdfUrl: string; final: boolean; voucher: VehicleVoucherForm } | { kind: 'refused'; status: number; error: string; code?: string; slots?: string[] }`
  - `issueVoucher(args: { form: VehicleVoucherForm; template: VoucherTemplate; mobileUserId: string; awaitSignatures: boolean; expectSlots: readonly string[] }): Promise<IssueOutcome>`
- Produces (store): `setInterimPdf(id: number, pdfUrl: string): Promise<VehicleVoucherForm | null>` — `UPDATE … SET pdf_url = @pdf_url, updated_at = GETDATE() WHERE id = @id AND status = 'DRAFT'`; validates the `/uploads/` shape like `finalizeVoucher`; null when the row is no longer a draft.
- Changed (`schemas.ts`): `generateVoucherSchema` = strict object `{ awaitSignatures?: boolean; expectSlots?: string[] (max 8, each ≤ 60 chars) }`.
- Changed (`attach.ts`): `attachVoucherPdfToJob(form: VehicleVoucherForm, previousPdfUrl?: string | null): Promise<void>` — the job's attachments end up holding the voucher's current PDF and not `previousPdfUrl`.
- Response of `POST …/generate` on success: `{ success: true, data: { pdfUrl, voucher, final: boolean } }`.

- [ ] **Step 1: Write the failing tests**

`issue.test.ts` (pure parts):
```ts
it('names the file from the signatures, deterministically', () => {
  const a = issueFileName(7, [sig('open-hirer', '2026-11-17T09:00:00', 'aa')]);
  expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/);
  expect(issueFileName(7, [sig('open-hirer', '2026-11-17T09:00:00', 'aa')])).toBe(a);
  expect(issueFileName(8, [sig('open-hirer', '2026-11-17T09:00:00', 'aa')])).not.toBe(a);
  expect(issueFileName(7, [sig('open-hirer', '2026-11-17T09:00:00', 'aa'), sig('close-hirer', '2026-11-18T09:00:00', 'bb')])).not.toBe(a);
  // order of the array does not matter
  const two = [sig('close-hirer', '2026-11-18T09:00:00', 'bb'), sig('open-hirer', '2026-11-17T09:00:00', 'aa')];
  expect(issueFileName(7, two)).toBe(issueFileName(7, [...two].reverse()));
});
it('lists signed and pending stages in template order', () => {
  const t = getVoucherTemplate('exchange-passenger');
  expect(signedStageKeys(t, [sig('repl-out-customer')])).toEqual(['repl-out']);
  expect(pendingStageKeys(t, [sig('repl-out-customer')])).toEqual(['cust-in', 'cust-out', 'repl-in']);
  expect(pendingStageKeys(t, [])).toEqual(['cust-in', 'cust-out', 'repl-out', 'repl-in']);
});
```

`issueVoucher` / generate route (follow the route test's existing mocks for store, upload, pdf and conditions):
- No signed stage → refused 400 `SIGNATURE_REQUIRED` ("Sign a stage first"); with `awaitSignatures: true` → 409 `SIGNATURE_PENDING`.
- `expectSlots: ['open-hirer']` and that slot is not on the stored voucher → 409 `SIGNATURE_PENDING` even though another stage is signed (Review Focus 2). With the slot present → proceeds.
- Rental, `open` signed, `close` not: renders with `pendingSections` = `{'close'}`; uploads under `voucher-forms/<id>/<issueFileName>`; calls `setInterimPdf`; does **not** call `finalizeVoucher`; responds `final: false`; voucher status still `DRAFT`.
- Same request again (replay): same relative key and same `pdfUrl`; if `form.pdfUrl` already equals that url the PDF is not rendered or uploaded again (assert the render mock is not called) and the response is the same.
- All required slots signed → `finalizeVoucher` is called, `final: true`, status `SIGNED`; a later call returns the stored PDF as today.
- A signed stage without readings → 409 `STAGE_INCOMPLETE` (existing rule), nothing uploaded.
- Signature image mismatch → 409 `SIGNATURE_MISMATCH` (existing rule), `pdf_url` unchanged.
- Old-form draft → `FORM_RETIRED` (existing).
- Job attachment: after a second issue the job's attachment list holds the new url and not the previous one; the first issue adds one.

`pdf/route.test.ts`: a `DRAFT` voucher with a valid `pdfUrl` serves the PDF; a `DRAFT` without one → 404; another user's → 404.

`send/route.test.ts` + `sendCopy.test.ts` (Review Focus 3): `DRAFT` with an issued PDF → sends; `DRAFT` without → 409 `NOT_SIGNED`; subject and body for an interim copy say what is signed so far and that the voucher is not complete, e.g. subject "… — Open rental signed (voucher in progress)"; for a final copy unchanged from today. No prices, no customer data beyond plate and voucher number (existing rule).

- [ ] **Step 2: Run to verify failure** — `npx vitest run src/server/vehicleVoucherForms src/app/api/mobile/voucher-forms` → new tests FAIL.

- [ ] **Step 3: Implement**

- `issueVoucher` holds the whole decision; `generate/route.ts` keeps auth, id parsing, body parsing, owner check and maps `IssueOutcome` to a response. Order inside `issueVoucher`: already `SIGNED` with a PDF → return it (`final: true`); not `DRAFT` → 409 `VOUCHER_LOCKED`; `expectSlots` not all present → 409 `SIGNATURE_PENDING`; no signed stage → 400 / 409 as tested; readings check on signed stages; compute file name → if `form.pdfUrl` already ends with it and the voucher is not about to finalise, return it; render (pending = `pendingStageKeys`), verify signatures, upload, then `finalizeVoucher` when nothing is pending, else `setInterimPdf`; attach to the job.
- `attach.ts`: read `src/server/detailingPhotos` for the existing merge helper and whether a remove / replace helper exists. If one exists use it; if not, add the smallest helper beside `mergeDetailingJobPhotoUrls` that removes one url and adds one in a single parameterised update, with a test. Never throw from attach (existing contract).
- `sendCopy.ts`: `recordKindFor` and the composed subject/body take the signed and pending stage lists into account; keep the existing wording for a fully signed voucher byte-for-byte.
- Relax the `status !== 'SIGNED'` checks in the PDF and send routes to "has a valid issued `pdfUrl` for this voucher id".

- [ ] **Step 4: Run to verify pass** — same command → PASS; `npx tsc --noEmit`; full `npm test`.

- [ ] **Step 5: Commit**

```bash
git add src/server/vehicleVoucherForms src/server/detailingPhotos* "src/app/api/mobile/voucher-forms/[id]"
git commit -m "feat(vouchers): issue the PDF after each signed stage while the voucher stays a draft"
```

---

### Task 3: Preview endpoint

**Files:**
- Create: `src/app/api/mobile/voucher-forms/[id]/preview/route.ts`, `…/preview/route.test.ts`

**Interfaces:**
- Consumes: `renderVoucherPdf(..., { watermark: DRAFT_WATERMARK })` (Task 1); `getVoucherFormWithOwner`, `findTemplate`, `loadVoucherPdfConditions`, `verifyingSignatureLoader`, `checkRateLimit`.
- Produces: `GET /api/mobile/voucher-forms/[id]/preview` → `200 application/pdf`, `Content-Disposition: inline; filename="<voucherNo>-draft.pdf"`, `Cache-Control: no-store`. Errors: 401 unauthenticated; 400 bad id; 404 not found or not the caller's; 409 `FORM_RETIRED` for an old-form voucher; 409 `VOUCHER_LOCKED` when the voucher is `SIGNED` or `VOID` (a finished voucher has a real PDF); 429 after 30 previews per mobile user per hour (`voucher-preview:<userId>`).

- [ ] **Step 1: Write the failing tests** (follow `pdf/route.test.ts` mocks)

- Owner, `DRAFT`, nothing signed → 200, `Content-Type: application/pdf`, `Cache-Control: no-store`, render called with `watermark: 'DRAFT — NOT SIGNED'` and no `pendingSections`.
- Owner, `DRAFT`, `open` signed → 200, render called with the watermark and no `pendingSections` (everything prints so the customer reads Close before signing it).
- No upload and no store write of any kind: assert `putUpload`, `setInterimPdf`, `finalizeVoucher` and the job attach are never called.
- Other user → 404. `SIGNED` → 409 `VOUCHER_LOCKED`. Old form → 409 `FORM_RETIRED`. 31st call in the hour → 429.
- A condition load failure → 500 with a plain message (no stack), nothing stored.

- [ ] **Step 2: Run to verify failure** — `npx vitest run "src/app/api/mobile/voucher-forms/[id]/preview"` → FAIL.

- [ ] **Step 3: Implement** — a small handler; share the "job photos for the contact sheet" helper with the generate path by moving it into `issue.ts` (export) rather than copying it.

- [ ] **Step 4: Run to verify pass** — same command → PASS; `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add "src/app/api/mobile/voucher-forms/[id]/preview" src/server/vehicleVoucherForms/issue.ts "src/app/api/mobile/voucher-forms/[id]/generate/route.ts"
git commit -m "feat(vouchers): watermarked draft PDF preview that is never stored"
```

---

### Task 4: Phone — issue after each signature, Email / WhatsApp, preview

**Files:**
- Modify: `_components/voucherOfflineSign.ts`, `useVoucherSync.ts`, `customerCopy/CustomerCopyStep.tsx`, `customerCopy/useCustomerCopy.ts`, `customerCopy/customerCopyModel.ts`, `VoucherEditorFooter.tsx`, `GeneratedScreen.tsx`, `detail/page.tsx`
- Create: `_components/StageIssuedSheet.tsx`, `_components/PreviewPdfButton.tsx`, `_components/previewPdf.ts`
- Test: beside each file (`*.test.tsx` / `*.test.ts`); extend `voucherOfflineSign.test.tsx`, `customerCopy/CustomerCopyStep.test.tsx`

**Interfaces:**
- Consumes: `POST …/generate` with `{ awaitSignatures, expectSlots }` → `{ pdfUrl, voucher, final }` (Task 2); `GET …/preview` (Task 3); `draft.flushNow()` (Part 1); `fetchVoucherPdf`, `shareOrDownload`, `canShareFile` (`customerCopy/sharePdf.ts`); `stageLabel` (`src/lib/vehicleVouchers/stages.ts`).
- Produces:
  - `sync.issueAfterSign(slotKeys: string[]): Promise<{ status: 'generated' | 'queued'; final: boolean }>` in `useVoucherSync` — online: calls generate with `expectSlots`; offline or after a queued sign: queues the generate behind the sign with `awaitSignatures: true, expectSlots` (existing queue mechanism, `conflictOn409` kept).
  - `fetchPreviewPdf(voucherId: number, voucherNo: string): Promise<File>` in `previewPdf.ts`.
  - `StageIssuedSheet` props: `{ voucherId: number; voucherNo: string; stageLabel: string; final: boolean; queued: boolean; onContinue: () => void; onDone: () => void }`.
  - `PreviewPdfButton` props: `{ voucherId: number; voucherNo: string; beforeFetch: () => Promise<void>; disabled?: boolean }`.
  - `customerCopyModel.ts`: `sharedLine(at: string | null): string` → `''` or `Shared from this phone at HH:mm`.

- [ ] **Step 1: Write the failing tests**

Signing flow (`detail/page` level or a focused hook test, following existing test style):
- Online: confirming a signature on rental `open` calls sign, then generate with `expectSlots: ['open-hirer']`, then shows `StageIssuedSheet` titled "Open rental signed" with "View PDF", the customer-copy step, and "Continue"; the voucher editor is still reachable (status `DRAFT`) and `close` is now the active stage.
- Online, last stage: the sheet says the voucher is complete (existing "Voucher generated" wording), `final: true`, "Done" returns to the list.
- Offline sign: the sign is queued, a generate is queued behind it carrying `awaitSignatures: true` and `expectSlots`; the sheet says "Signed — will sync" and that the copy can be sent once it has synced; no Email or WhatsApp buttons are shown.
- A generate refusal (`STAGE_INCOMPLETE`, `SIGNATURE_MISMATCH`) shows the server's message; the signature itself is not lost.

Customer copy step:
- Two primary actions labelled **Email** and **WhatsApp** (the old "Share PDF" label is gone); "Why not send it?" skip reasons unchanged.
- WhatsApp: calls `fetchVoucherPdf` then `shareOrDownload`; on `'shared'` shows `Shared from this phone at 14:05` (use fake timers / injected clock); on `'cancelled'` shows nothing; on `'downloaded'` shows "PDF downloaded — attach it in WhatsApp." (Review Focus 5). The text never contains "sent".
- Email on a `DRAFT` voucher with an issued PDF works as on a signed one; the 409 message is "Sign a stage first."
- Offline (`navigator.onLine === false` as the component already detects connectivity — read how `CustomerCopyStep` / the mobile shell does it and follow that): both actions are disabled and the step says "Connect to send the customer copy."
- Reopening a `DRAFT` voucher that has `pdfUrl` shows the customer-copy card under the signed stage (`SignedCopy` no longer requires `SIGNED`).

Preview:
- `PreviewPdfButton` shows on a stage that is not signed; tapping it awaits `beforeFetch` (the page passes `draft.flushNow`) **before** requesting the preview (assert call order — Review Focus 4), then opens the PDF the way `openPdf.ts` opens the issued one; while loading the button is disabled and reads "Preparing…"; a 429 shows "Too many previews — try again later."; offline shows "Connect to preview the PDF."
- No preview button on a signed stage, on `details`, or on a `SIGNED` voucher.

Footer: when `form.pdfUrl` exists the footer offers "View PDF" (opens the latest issued PDF); the old all-or-nothing "Generate" button is gone for templates with stages (issuing is automatic after each signature); if signatures exist on the server but no PDF was issued (e.g. the earlier generate failed), the footer offers "Issue PDF" which calls generate once.

- [ ] **Step 2: Run to verify failure** — `npx vitest run "src/app/m/(app)/voucher-forms"` → new tests FAIL.

- [ ] **Step 3: Implement**

- Keep `detail/page.tsx` thin: the after-sign orchestration goes in a hook (`useStageIssue`) in `_components/`; `StageIssuedSheet`, `PreviewPdfButton` are their own files.
- `StageIssuedSheet` reuses `CustomerCopyStep`; do not duplicate its logic.
- Sheet and buttons: tokens only; the sheet is a `.card` on the existing overlay pattern used by other mobile sheets in this folder (`JobPickerSheet`, `MarkSheet`) — follow one of them for focus handling and the close affordance.
- Do not change how signatures are captured or queued; only add the issue call after a successful or queued sign.

- [ ] **Step 4: Run to verify pass** — same command → PASS; `npx tsc --noEmit`; scoped eslint on `src/app/m`; full `npm test`; `npx -y react-doctor@latest . --score` → 100.

- [ ] **Step 5: Commit**

```bash
git add "src/app/m/(app)/voucher-forms"
git commit -m "feat(mobile): customer copy after every signed stage — Email or WhatsApp — and a draft PDF preview"
```

---

### Task 5: Verification, E2E and rollout note

**Files:**
- Modify: `e2e/condition.spec.ts` (and fixtures if needed), `docs/ops/vehicle-condition-rollout.md`

- [ ] **Step 1: Static gates** — `npx tsc --noEmit` (exit 0); `npm test` (record totals); `npm run lint` (0 errors; long timeout); `npx -y react-doctor@latest . --score` (100). `npm run build`: only if the PM2 dev server on 4014 is stopped by Eliyazar or he says to stop it — otherwise skip and say so (a build while dev runs corrupts `.next`).

- [ ] **Step 2: E2E (approved on 2026-11-16 for this work against the dev DB GBWH03V through the harness only)**

First confirm `grep -E "^(DB_SERVER|PLATFORM_SERVER)=" .env.local` shows GBWH03V; stop if not. Extend the journeys:
- Rental: after signing Open → the "Open rental signed" sheet appears, "View PDF" opens a PDF whose text has `Pending — not yet completed` for Close; the customer-copy step shows Email and WhatsApp (the harness has the mailer off: Email shows the existing "Email isn't set up" message — assert that, and that WhatsApp falls back to a download in the headless browser); Continue → Close is active; before signing Close tap "Preview PDF" → a PDF response with `Cache-Control: no-store`; after signing Close → final sheet, voucher `SIGNED`, PDF has no pending line.
- Exchange: sign `repl-out` → sheet titled with "Form 2 · Replacement vehicle · Check-out"; PDF shows three pending stages.
- Offline close journey: the sheet says it will sync; after going online the voucher has a PDF.
At most 5 runs. Do not weaken the harness's `DB_SERVER` guard or purge prefix; do not turn the damage-billing flag on. Afterwards confirm purge counts are zero and nothing listens on 4021.

- [ ] **Step 3: Screens** — through the harness, screenshots at 320 / 375 / 768 of the after-sign sheet (interim and final), the customer-copy step with a "Shared from this phone" line, and a stage with the Preview button; save under the session scratchpad `screens-part2/`; check no horizontal overflow (record `scrollWidth` vs `clientWidth`) and look at each. Save one interim PDF and one preview PDF from a real run to the scratchpad.

- [ ] **Step 4: Rollout note** — in `docs/ops/vehicle-condition-rollout.md` §11 add: a PDF is now issued after every signed stage and the voucher stays a draft until the last one; the job's attachments show only the latest PDF of a voucher; preview PDFs are not stored; Email needs the mailer configured (else the CCR sees "Email isn't set up" and can still use WhatsApp); WhatsApp is the phone's share sheet — FleetOps does not know whether it was sent; no migration; phones pick up the new service worker as before; what was and was not verified.

- [ ] **Step 5: Commit**

```bash
git add e2e docs/ops/vehicle-condition-rollout.md
git commit -m "test(vouchers): per-stage PDF, preview and customer copy journeys; rollout note"
```
