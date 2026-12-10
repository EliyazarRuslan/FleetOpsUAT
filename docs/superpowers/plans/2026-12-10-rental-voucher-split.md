# Rental Voucher Split + Executive Look (Part 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each rental leg (Open, Close) gets its own voucher that is final once its leg is signed; a Close is refused while the car's Open voucher is unsigned; rental vouchers print in the approved "Executive" look.

**Architecture:** Eight new one-leg rental templates sit beside the four two-section ones (kept for in-flight drafts and old cached phones). The phone and server keep one stage map keyed `open` / `close`, but each key may now live on a different voucher; the server resolves a Close voucher's Open link by plate (`openLink.ts`) at creation, copies Open's checklist answers, and finalises an old two-section draft it closes. The PDF renderer gains an Executive frame module used for the new rental types only (Part 2 extends it to the other forms).

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, mssql, pdf-lib (standard Helvetica), zod, TanStack Query, vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-rental-voucher-split-design.md` (approved 2026-12-10). Mockup: https://claude.ai/artifact/PS8HNAwvTVFxRyBwNJwnME (artboard "A · Executive").

## Global Constraints

- Worktree `/Users/eliyazar/Documents/MX Project/FleetOps/fleetops-rental-split`, branch `feat/rental-voucher-split`. Never touch the main checkout.
- Gates per task: `npx tsc --noEmit` 0 errors; `npm run lint` 0 errors (12-warning baseline); `npx vitest run <files>`. End: full `npx vitest run`, `npx -y react-doctor@latest .` full scan = 100.
- No DB migration. Voucher type ids are strings in the existing `voucher_type` NVARCHAR(40) column.
- Web code: tokens only, no hex, no inline styles (CSP). PDF code: `rgb()` mirrors in the PDF module (existing pattern). Do NOT restyle `src/server/pdf/houseStyle.ts` in place (shared with other PDFs).
- Every SQL value parameterised; identifiers from constants only.
- Restyle only: every block printed today stays (details, checklist, remarks, acknowledgement, signature cards, full condition block, job photo sheet up to 18, labelled dashboard photos, footnotes, continuation headers).
- Existing golden PDF snapshots for exchange, breakdown, pre-open and the four two-section rental types stay byte-identical.
- New type ids exactly: `rental-st-open-passenger`, `rental-st-open-commercial`, `rental-st-close-passenger`, `rental-st-close-commercial`, `rental-lt-open-passenger`, `rental-lt-open-commercial`, `rental-lt-close-passenger`, `rental-lt-close-commercial`.
- Titles exactly: `Short-Term Rental Voucher (Open) — Passenger Vehicle` (pattern: `{Short|Long}-Term Rental Voucher ({Open|Close}) — {Passenger|Commercial} Vehicle`); shortTitle `ST Open · Passenger` (pattern `{ST|LT} {Open|Close} · {Passenger|Commercial}`).
- Copy: refusal `Open voucher {VF-no} for {PLATE} isn't signed yet. Ask the office to void it if it was abandoned.` (code `OPEN_VOUCHER_UNSIGNED`, 409); PDF link line `Follows open voucher {VF-no}` / `No open voucher on record`; old-voucher close line `Closed on {VF-no}`.
- Commits: conventional, explicit paths, end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never `git commit` in the same Bash call as `grep -n`/`sed -n`. No push.

## Review Focus

1. An old cached phone bundle POSTs a two-section type (`rental-st-passenger`) on a job → still created/returned exactly as today (Task 4 test).
2. Plate typed with spaces/lowercase (`spc 9289u`) → matches `SPC9289U` in the Open lookup (Task 3 test).
3. Offline-queued Close create answered 409 `OPEN_VOUCHER_UNSIGNED` → the sync screen shows the message, not an endless retry (Task 4 test on `conflict409`).
4. Reopened job: the Open voucher (SIGNED) is on the same job → the Close visit must create a NEW Close voucher, never return the Open one (Task 4 test).
5. Close voucher with no linked Open → editor must not show "copied from Open" note (Task 7 test).

---

### Task 1: One-leg rental templates and ids

**Files:**
- Create: `src/lib/vehicleVouchers/rentalLegs.ts`, `src/lib/vehicleVouchers/rentalLegs.test.ts`
- Modify: `src/lib/vehicleVouchers/types.ts` (VoucherTypeId union, `VOUCHER_TYPE_IDS`), `src/lib/vehicleVouchers/registry.ts` (`rentalTemplate`, `VOUCHER_TEMPLATES`), `src/lib/vehicleVouchers/families.ts`
- Test: `src/lib/vehicleVouchers/registry.test.ts`, `src/lib/vehicleVouchers/families.test.ts`

**Interfaces:**
- Produces (`rentalLegs.ts`, client-safe):
  - `type RentalLeg = 'open' | 'close'`; `type RentalTerm = 'st' | 'lt'`
  - `rentalLegTypeId(term: RentalTerm, leg: RentalLeg, vehicleClass: VehicleClass): VoucherTypeId`
  - `rentalLegOf(voucherType: string): RentalLeg | null` (null for two-section and non-rental)
  - `rentalTermOf(voucherType: string): RentalTerm | null` (works for new AND two-section ids)
  - `isTwoSectionRentalType(voucherType: string): boolean`
  - `RENTAL_LEG_TYPE_IDS: readonly VoucherTypeId[]` (the 8)
  - `OPEN_VOUCHER_FIELD_KEY = 'openVoucherNo'` (details field on Close templates)
- Produces (`families.ts`): `templateIdFor(family: VoucherFamilyId, vehicleClass: VehicleClass | null, leg?: RentalLeg): VoucherTypeId | null` — rental family + leg → leg id; rental family without leg → throws `Error('A rental form needs its leg (open or close)')`; `voucherTypeFor` same third param.

- [ ] **Step 1: Write failing tests** in `rentalLegs.test.ts`:
  - `rentalLegTypeId('st','open','PASSENGER') === 'rental-st-open-passenger'`; `('lt','close','COMMERCIAL') === 'rental-lt-close-commercial'`.
  - `rentalLegOf('rental-lt-close-passenger') === 'close'`; `rentalLegOf('rental-st-passenger') === null`; `rentalLegOf('exchange-passenger') === null`.
  - `rentalTermOf('rental-st-passenger') === 'st'`; `rentalTermOf('rental-lt-open-commercial') === 'lt'`; `rentalTermOf('service-breakdown') === null`.
  - `isTwoSectionRentalType('rental-lt-commercial') === true`; `('rental-lt-open-commercial') === false`.
  In `registry.test.ts`: for each of the 8 ids, `getVoucherTemplate(id)` has category `RENTAL`, sections keys exactly `['details', leg]`, the leg section's fields/acknowledgement/signatures deep-equal the same section of the matching two-section template, title/shortTitle per Global Constraints; Close templates' `details` section contains field key `openVoucherNo` (label `Open voucher`, not required); Open templates' details do not. Close section keeps `condition: { role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' }`.
  In `families.test.ts`: `templateIdFor('rental-st','PASSENGER','close') === 'rental-st-close-passenger'`; `templateIdFor('rental-lt', null, 'open') === null`; `templateIdFor('rental-st','PASSENGER')` throws; exchange unchanged.
- [ ] **Step 2: Run** `npx vitest run src/lib/vehicleVouchers/` → FAIL (module/ids missing).
- [ ] **Step 3: Implement.** Add ids to the union and `VOUCHER_TYPE_IDS`; build leg templates by reusing `rentalTemplate`'s section builders (refactor into `rentalSections(spec)` returning `{ details, open, close }` so both shapes share one source). Close details adds a text field `openVoucherNo` via the existing `textField` builder; it is filled by the server (Task 4) — make it read-only on the phone using whatever read-only/prefill option `fieldBuilders.ts` offers; if none exists, add `readOnly?: true` to `VoucherField` and honour it in the editor's field renderer (one place). Keep the four two-section templates in `VOUCHER_TEMPLATES` unchanged.
- [ ] **Step 4: Run** `npx vitest run src/lib/vehicleVouchers/` → PASS; `npx tsc --noEmit` → 0 (fix every exhaustive `Record<VoucherTypeId, …>` the union change breaks).
- [ ] **Step 5: Commit** `feat(vouchers): one-leg rental templates for Open and Close`.

### Task 2: Job-marking rules per leg (pure)

**Files:**
- Modify: `src/lib/jobMarking/jobVoucher.ts`, `src/lib/jobMarking/signGates.ts`
- Test: `src/lib/jobMarking/jobVoucher.test.ts`, `src/lib/jobMarking/signGates.test.ts`

**Interfaces:**
- Consumes: Task 1 `RentalLeg`, `rentalLegTypeId`, `templateIdFor(family, class, leg)`.
- Produces:
  - `visitRentalLegs(job: JobFacts): RentalLeg[]` — openClose → `['open','close']`; `rentalLeg 'open'` → `['open']`; `'close'` → `['close']`; else `[]`.
  - `jobVoucherType(family: RentalFamilyId, job: JobFacts, asked?: VehicleClass, leg?: RentalLeg): VoucherTypeId | null` (leg required when family is rental; passes through to `templateIdFor`).
  - `stageVoucherLeg(sectionKey: string): RentalLeg | null` — `'open'`→open, `'close'`→close, else null.
  - `signGate` / `requiredStagesFor` unchanged signatures; behaviour change: `delivered` on an Open-Close trip requires only `open`; `submit` still requires both.

- [ ] **Step 1: Write failing tests:** `visitRentalLegs` four cases above; `jobVoucherType('rental-lt', facts(PASSENGER car), undefined, 'close') === 'rental-lt-close-passenger'`; signGates: Open-Close trip, `delivered` with stageState `{ open: 'signed', close: 'unsigned' }` → `missing: []`; `submit` same state → missing `[{ sectionKey: 'close', label: 'Close rental' }]`. Existing tests asserting "both at Delivered" are updated to the new rule (spec change — note it in the commit body).
- [ ] **Step 2: Run** `npx vitest run src/lib/jobMarking/` → FAIL.
- [ ] **Step 3: Implement** in `jobVoucher.ts` / `signGates.ts` (`rentalStages` for `delivered` ignores `openClose`).
- [ ] **Step 4: Run** → PASS; tsc 0 (callers of `jobVoucherType` with a rental family must pass a leg — fix `useMarkingStart`/`preparedVoucherType` call sites minimally with `'open'` for now; Task 6 finishes them).
- [ ] **Step 5: Commit** `feat(job-marking): rental legs per visit; Delivered needs only Open`.

### Task 3: Open-voucher lookup for a Close (server)

**Files:**
- Create: `src/server/rentalVouchers/openLink.ts`, `src/server/rentalVouchers/openLink.test.ts`

**Interfaces:**
- Consumes: Task 1 helpers; `completedSignatureSections`, `findVoucherTemplate`; `getReadPool`.
- Produces:
  - `type OpenLink = { kind: 'none' } | { kind: 'unsigned'; voucherId: number; voucherNo: string } | { kind: 'signed'; voucherId: number; voucherNo: string; term: RentalTerm; twoSection: boolean }`
  - `normalisePlate(raw: string): string` — trim, remove all whitespace, upper-case.
  - `findOpenForClose(plate: string, opts?: { excludeVoucherId?: number }): Promise<OpenLink>`

Rule (spec "Calls" 6): candidates = `fc_vehicle_voucher_forms` rows with `UPPER(REPLACE(vehicle_number,' ',''))` = normalised plate, `status IN ('DRAFT','SIGNED')`, `voucher_type` in the 4 Open leg ids or the 4 two-section ids; drop those already closed — an Open leg voucher whose voucher number appears as `openVoucherNo` in any live Close leg voucher's `form_data`, or a two-section voucher whose `close` section is signed/locked or carries `close.closedOn`; take the newest by `id`. Signed = Open leg voucher `SIGNED` or its `open` section completed; two-section: `open` in `completedSignatureSections` or `section_locks`.

- [ ] **Step 1: Write failing tests** (mock the pool the way `src/server/jobMarking/*.test.ts` do): none → `{kind:'none'}`; newest DRAFT Open unsigned → `unsigned` with its VF number; signed Open leg → `signed`, `term:'st'`, `twoSection:false`; two-section DRAFT with open signed, close pending → `signed`, `twoSection:true`; two-section with close signed → skipped (falls to older/none); Open leg already referenced by a Close → skipped; plate `' spc 9289u '` matches `SPC9289U` (Review Focus 2).
- [ ] **Step 2: Run** `npx vitest run src/server/rentalVouchers/` → FAIL.
- [ ] **Step 3: Implement** with one parameterised query + in-memory filtering of `form_data` JSON (bounded: `TOP 20` newest candidates).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(vouchers): find the Open voucher a Close follows`.

### Task 4: Creating Close vouchers (routes, ensure, carry-over, offline)

**Files:**
- Modify: `src/server/jobMarking/ensureJobVoucher.ts` (`findJobVoucher`, `ensureJobVoucher`), `src/app/api/mobile/assignments/[id]/voucher/route.ts`, `src/app/api/mobile/voucher-forms/route.ts`, `src/lib/offline/conflict409.ts`, `public/sw-replay.js` (mirror of the code→message map)
- Create: `src/server/rentalVouchers/closeCreation.ts`, `src/server/rentalVouchers/closeCreation.test.ts`
- Test: `src/app/api/mobile/assignments/[id]/voucher/route.test.ts`, `src/app/api/mobile/voucher-forms/route.test.ts`, `src/lib/offline/conflict409.test.ts`

**Interfaces:**
- Consumes: Task 3 `findOpenForClose`, `OpenLink`; Task 1 helpers.
- Produces:
  - `OPEN_VOUCHER_UNSIGNED_CODE = 'OPEN_VOUCHER_UNSIGNED'` (in `src/lib/vehicleVouchers/retired.ts` beside the other codes) and `openVoucherUnsignedMessage(voucherNo: string, plate: string): string` (exact copy in Global Constraints).
  - `prepareCloseCreation(plate: string, formData: VoucherFormData): Promise<{ ok: true; formData: VoucherFormData; link: OpenLink } | { ok: false; voucherNo: string }>` — unsigned → `ok:false`; signed → formData gains `details.openVoucherNo` = VF number plus Open's checklist answers copied onto blank `close.<row>` keys (same rule as `carryOverPatch` in `stageAutofill.ts`, reading the Open voucher's `open.<row>` values); none → `details.openVoucherNo` = `No open voucher on record`.
  - `findJobVoucher(jobId: string, kind: JobFormKind, leg?: RentalLeg): Promise<JobVoucherRef | null>` — for `rental` + leg: newest live voucher of that leg's 4 ids; if none, a live two-section voucher on the job (serves both legs). Without leg: unchanged.
  - GET `/api/mobile/assignments/[id]/voucher?kind=rental&leg=open|close[&plate=]` → `{ voucher, link? }` where `link` is the `OpenLink` (only for `leg=close` with a plate; plate defaults to the job's vehicle number).
  - POST on either route with a Close leg type: requires `vehicleNumber` (400 `Enter the car's plate first`), runs `prepareCloseCreation`, refuses 409 `OPEN_VOUCHER_UNSIGNED` with `{ error, code, openVoucherNo }`; signed two-section link → Task 5's `closeTwoSectionVoucher` after the Close is created.
  - Two-section ids still accepted on create (old cached bundles) — no new behaviour for them.

- [ ] **Step 1: Write failing tests:** `prepareCloseCreation` three link cases (copy only into blank close rows; `details.openVoucherNo` values exact); job route GET `leg=close` returns `link`; job route POST close with unsigned Open → 409 body `{ code:'OPEN_VOUCHER_UNSIGNED', openVoucherNo:'VF-000123' }`; reopened job with SIGNED Open leg voucher on the same job → POST close creates a second voucher (Review Focus 4); POST `rental-st-passenger` on a job → 201 as today (Review Focus 1); a Close leg voucher's CHECK_IN baseline (`baselineFor` in `src/server/vehicleCondition/api.ts`) resolves to the linked Open voucher's locked CHECK_OUT for the same plate (test in `src/server/vehicleCondition/api.test.ts` or its nearest baseline test); standalone POST close without `vehicleNumber` → 400; `conflict409` maps `OPEN_VOUCHER_UNSIGNED` to a final (non-retry) message (Review Focus 3).
- [ ] **Step 2: Run** the four test files → FAIL.
- [ ] **Step 3: Implement.** `findDraft` already filters by exact type — keep; ensure the per-job app lock still wraps link check + create.
- [ ] **Step 4: Run** → PASS; tsc 0.
- [ ] **Step 5: Commit** `feat(vouchers): Close vouchers follow the car's Open; refuse while Open is unsigned`.

### Task 5: Finalise an old two-section voucher closed on another voucher

**Files:**
- Create: `src/server/rentalVouchers/closeTwoSection.ts`, `src/server/rentalVouchers/closeTwoSection.test.ts`
- Modify: `src/server/vehicleVoucherForms/issue.ts` (final-PDF decision), `src/server/vehicleVoucherForms/pdf.ts` (`isPendingSection` / close section render)
- Test: `src/server/vehicleVoucherForms/issue.test.ts`, `src/server/vehicleVoucherForms/pdf.test.ts`

**Interfaces:**
- Consumes: Task 3 `OpenLink` (`twoSection: true`), Task 4 call site.
- Produces: `closeTwoSectionVoucher(voucherId: number, closedOnVoucherNo: string, by: { id: string; name: string | null }): Promise<void>` — writes `close.closedOn = <VF-no>` into its `form_data` and a `section_locks.close` entry (guarded UPDATE: only when status DRAFT and close not signed), audits `VOUCHER_CLOSED_ELSEWHERE`, then issues its final PDF through the existing issue path so status becomes `SIGNED`. Issue rule: a two-section voucher with `close.closedOn` set counts its `close` slots as satisfied; the PDF prints the close section as one line `Closed on {VF-no}` instead of "Pending".

- [ ] **Step 1: Write failing tests:** guarded update skips a voucher whose close is signed; issue treats `close.closedOn` as complete → `final: true`; PDF text contains `Closed on VF-000200` and not `Pending — not yet completed`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Failure to finalise after the Close is created is logged (`console.error`) and does not fail the Close create.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(vouchers): close an old two-section voucher when its car is closed on a new one`.

### Task 6: Server Submit check across two vouchers

**Files:**
- Modify: `src/server/jobMarking/signatureCheck.ts`
- Test: `src/server/jobMarking/signatureCheck.test.ts`

**Interfaces:**
- Consumes: Task 2 `visitRentalLegs`, Task 4 `findJobVoucher(jobId,'rental',leg)`.
- Produces: unchanged exports; for a rental job the stage map is the union of signed sections of the job's Open-leg voucher and Close-leg voucher (or the one two-section voucher), no voucher for a leg = that stage unsigned.

- [ ] **Step 1: Failing tests:** Open-Close visit, Open signed on voucher A, Close signed on voucher B → `{ ok: true }`; Close voucher missing → `ok:false`, `missing: ['close']`; two-section voucher path unchanged.
- [ ] **Step 2–4:** run → FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(job-marking): Submit check reads each rental leg's own voucher`.

### Task 7: Phone job page — one block per leg

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/_lib/useJobVoucher.ts`, `_lib/usePrepareJobVoucher.ts`, `_lib/preparedVoucherType.ts`, `_lib/useSignGates.ts`, `_components/condition/useMarkingStart.ts`, `_components/condition/JobConditionBlock.tsx`, `_components/condition/JobConditionParts.tsx`, `page.tsx` (render), `src/app/m/(app)/voucher-forms/_components/stageAutofill.ts` (`copyNoteStage`)
- Test: `_lib/useJobVoucher.test.tsx`, `_components/condition/JobConditionBlock.test.tsx`, `_lib/preparedVoucherType.test.ts`, `src/app/m/(app)/voucher-forms/_components/stageAutofill.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 2, 4 (GET `link`, 409 code).
- Produces: `useJobVoucher(card, ccrName, outcome, options: { locked?: boolean; leg?: RentalLeg; plate?: string })` → adds `link: OpenLink | null` to its result; query key gains leg + plate. `JobConditionBlock` gets prop `leg?: RentalLeg` and shows only that leg's stage; the page renders one block per `visitRentalLegs(facts)` (non-rental jobs: one block as today). Close block on an Open-Close trip shows a required plate input (label `Car coming back`) before Start; Close-only visit uses the job's vehicle number. Close block: `link.kind === 'unsigned'` → shows the refusal copy, no Start; `signed` → term from `link.term`, no ST/LT question; `none` → ST/LT question as today. Open block: ST/LT question as today. A job whose voucher is two-section keeps today's single block with both stages. Sign-gate stage state merges both blocks' vouchers by section key. `copyNoteStage` returns null on a Close leg template unless `details.openVoucherNo` starts with `VF-`.

- [ ] **Step 1: Failing tests:** Open-Close card renders two blocks with titles `Open rental` / `Close rental`; Close block with `link unsigned` shows the exact refusal copy and no Start button; Close with `link signed term 'lt'` starts `rental-lt-close-<class>` without asking; two-section voucher on the job → one block, two stages (unchanged); `copyNoteStage` null for Close leg with `No open voucher on record` (Review Focus 5).
- [ ] **Step 2–4:** run → FAIL → implement → PASS; `npx -y react-doctor@latest . --diff` clean for touched files.
- [ ] **Step 5: Commit** `feat(mobile): separate Open and Close voucher blocks on rental visits`.

### Task 8: Standalone Voucher Forms page asks Open or Close

**Files:**
- Modify: `src/app/m/(app)/voucher-forms/_components/TemplatePicker.tsx`, `src/app/m/(app)/voucher-forms/_components/useNewVoucher.ts` (or the hook that posts the create), `JobPickerSheet.tsx` if it carries the family
- Test: matching `*.test.tsx`

**Interfaces:**
- Consumes: Task 1 `templateIdFor(family, class, leg)`, Task 4 400/409 answers.
- Produces: picking Short-Term or Long-Term shows a two-choice question `Open rental` / `Close rental`; Close requires a plate before create (button disabled until entered); a 409 `OPEN_VOUCHER_UNSIGNED` shows the server message.

- [ ] **Step 1: Failing tests** for the three behaviours above.
- [ ] **Step 2–4:** run → FAIL → implement → PASS.
- [ ] **Step 5: Commit** `feat(mobile): Voucher Forms page picks Open or Close for rentals`.

### Task 9: Executive PDF frame for rental leg vouchers

**Files:**
- Create: `src/server/vehicleVoucherForms/pdfExecutive.ts` (palette + frame drawing), `src/server/vehicleVoucherForms/pdfExecutive.test.ts`
- Modify: `src/server/vehicleVoucherForms/pdf.ts` (branch at masthead / identity band / details strip / section bar / checklist field rows / signature card / footer when `useExecutive(template)`)
- Test: `src/server/vehicleVoucherForms/pdf.golden.test.ts` (+ new snapshots), `pdf.vouchers.test.ts`

**Interfaces:**
- Consumes: Task 1 ids; existing `Ctx`, `Fonts`, `renderConditionBlock`, `renderJobPhotos`, `renderSignatures`.
- Produces: `useExecutive(template: VoucherTemplate): boolean` (true for the 8 leg ids only in Part 1); `EXEC` palette constant: charcoal `rgb(0.110,0.110,0.118)` (#1C1C1E), gold `rgb(0.961,0.651,0.137)` (#F5A623, bars/hairlines only), goldText `rgb(0.541,0.353,0)` (#8A5A00), ink2 `#3A3A3C`, muted `#5F5F63`, faint `#6E6E73`, border `#E4DDD5`, rowRule `#ECE7E1`, panel `#FAF8F5`, success `#15803D` — each as `rgb()`; drawing functions with the same `(ctx, …)` shape as the ones they replace.

Layout (mockup A, A4 595×842 pt; mockup px × 0.75):
- Page 1 top: charcoal bar 4.5pt + gold hairline 1.5pt full width. Header: logo 34×43pt, `GOLDBELL CAR RENTAL` bold 11pt letter-spaced, address/phone/web 8pt muted; right-aligned eyebrow `SHORT-TERM RENTAL · OPEN` (goldText, 7.5pt bold, tracked), VF number bold 19.5pt, `Passenger vehicle · Issued {dd Mon yyyy, HH:mm}` 8pt muted.
- Summary strip (panel fill, border, 4.5pt radius, 4 cells): VEHICLE (plate 14pt bold), MAKE / MODEL, HIRER, HANDED OVER (Open) / RETURNED (Close) with date + time. Close vouchers add the link line under the strip: `Follows open voucher VF-…` or `No open voucher on record` (8pt muted).
- Stage heading: title 11pt bold, subtitle 8.5pt muted, right `{n} of {m} recorded` (success), 1.1pt charcoal rule below.
- Checklist rows in two columns: label left (ink2, 9.5pt), options right — chosen option in a charcoal rounded pill with white bold 8pt text, others faint 8pt; 0.75pt rowRule between rows. Non-checklist fields (date/time out, remarks) as labelled values, not boxed inputs.
- Readings + remarks row (spec call 1): ODOMETER and FUEL / EV from the visit's dashboard reading when the PDF inputs carry one (find the source the labelled dashboard photos come from; if no reading is reachable without a new query, ledger a ruling and print the box only when values exist); REMARKS beside it.
- Acknowledgement + signature: panel fill box; wording left 8pt ink2; signature card right (image, 0.75pt charcoal line, slot label bold, signed time, signer name).
- Then the existing condition block and job photo sheet unchanged in content, on following pages, with the continuation header in Executive style (thin charcoal bar, `GOLDBELL CAR RENTAL · VF-…` left, page right).
- Footer every page: 0.75pt border rule, `GOLDBELL CAR RENTAL PTE LTD · JOB {first 12 chars}…` left, `VF-… · Page n of m` right, 7pt faint.

- [ ] **Step 1: Failing tests:** `useExecutive` true for the 8, false for the other 7 (+ pre-open); rendered text of `rental-st-open-passenger` fixture contains `SHORT-TERM RENTAL · OPEN`, `12 of 12 recorded`, `Page 1 of`; Close fixture with link contains `Follows open voucher VF-000093`; a fixture with marks + 3 photos still renders the condition block and the photo sheet (content parity); existing golden snapshots for all other types unchanged.
- [ ] **Step 2: Run** `npx vitest run src/server/vehicleVoucherForms/` → FAIL.
- [ ] **Step 3: Implement.** Write the new golden snapshots only for the 8 leg types (`-u` scoped to the new cases); attach rendered page-1 PNGs of Open and Close to the final report for the user (render via the existing golden harness or `pdftoppm` if present).
- [ ] **Step 4: Run** → PASS; byte-identical old goldens.
- [ ] **Step 5: Commit** `feat(vouchers): Executive look for rental Open and Close vouchers`.

### Task 10: Whole-branch gates

- [ ] **Step 1:** `npx tsc --noEmit` → 0; `npm run lint` → 0 errors / 12 warnings; `npx vitest run > .superpowers/vitest-full.txt 2>&1; tail -20` → 0 failed; `npx -y react-doctor@latest .` → 100.
- [ ] **Step 2:** Record counts in the ledger; no commit unless a gate fix was needed (`fix: …`).
