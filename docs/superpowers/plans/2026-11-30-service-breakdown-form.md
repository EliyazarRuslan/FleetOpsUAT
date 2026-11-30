# Service Breakdown Form Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recovery jobs that end Fixed on site or Outsourced (Tyre / Battery / Towing) get a signed Service Breakdown Form PDF instead of the Vehicle Exchange Form.

**Architecture:** One new voucher template `service-breakdown` (category `BREAKDOWN`, no condition sections, one signing section with a staff and a customer slot) in the existing registry, so the editor, sign/issue, PDF and email paths render it from data. A third job form kind `'breakdown'` makes "Open voucher" pick it from the vehicle outcome the SRT has chosen; switching kinds voids an unsigned draft of the other kind and is refused when the other kind is signed. The Outsourced sub-type rides in the outcome's `detail` text (`"Towing · <vendor>"`), so no schema change.

**Tech Stack:** Next.js 16 App Router, React 19, TanStack Query, zod 4, mssql, pdf-lib, vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-service-breakdown-form-design.md`

## Global Constraints

- Template id `service-breakdown` (≤ 40 chars — `voucher_type NVARCHAR(40)`, zod cap 40). No migration.
- Category label `Service breakdown`; template title `Service Breakdown Form`; shortTitle `Service breakdown`.
- Outsource types exactly `Tyre`, `Battery`, `Towing` (codes `TYRE`, `BATTERY`, `TOWING`).
- Nature options exactly: `Tyre punctured`, `Tyre damaged`, `Accident`, `AdBlue`, `Wiper`, `Towing (outsource)`, `Tyre / battery (outsource)`, `Others` (detail "Please state", shown on `Others`).
- Action taken options exactly: `Fixed on site`, `Swap vehicle`, `Towed to workshop`, `Others`.
- Not offered in the manual voucher picker — job-only.
- Must not import or depend on pre-open (Phase 2E) code; it is UAT-only.
- react-doctor stays 100; tokens only, no hex in components; no route file exports other than route fields.
- Server stays lenient for old/offline clients: an OUTSOURCED report without a type is accepted (type unknown).

**Deviations from the spec (tell Eliyazar):** nature of breakdown is one pick + "please state" (the engine has no multi-select kind); the response/on-site/total durations are not printed (times only). Both can follow later.

## Review Focus

1. Offline-queued report from an old bundle (OUTSOURCED, no `outsourceType`) must still file — Task 1 test.
2. Outcome changed after an exchange draft was created at Start (unsigned) must void it and open the breakdown form, never leave two live drafts — Task 3 test.
3. Signed exchange form on the job, SRT picks Fixed on site → refused with the form named, Submit blocked until resolved — Tasks 3 and 5 tests.
4. Old outcome rows (`detail` = bare vendor, no type prefix) still read "Outsourced · <vendor>" everywhere — Task 1 test.
5. A recovery job with no outcome picked yet keeps today's exchange behaviour — Task 5 test.

---

### Task 1: Outsourced type — shared rules, storage, read-back

**Files:**
- Modify: `src/lib/recoveries/vehicleOutcome.ts` (+ test `src/lib/recoveries/vehicleOutcome.test.ts`)
- Modify: `src/app/api/mobile/detailing-reports/route.ts:128-134,181-187,427-446,873-884` (+ `route.test.ts`)
- Modify: `src/server/recoveries/vehicleOutcomeHistory.ts:14-34`
- Modify: `src/server/recoveries/completedRecoveries.ts:81-143` (+ `completedRecoveries.test.ts`)

**Interfaces — Produces:**
- `export type OutsourceType = 'TYRE' | 'BATTERY' | 'TOWING'`
- `export const OUTSOURCE_TYPES: readonly OutsourceType[]`; `export const OUTSOURCE_LABEL: Record<OutsourceType, string>` (`Tyre`/`Battery`/`Towing`)
- `export function outsourcedDetail(type: OutsourceType | null, vendor: string | null): string | null` → `"Towing · ABC Towing"`, `"Towing"`, or vendor alone when type null
- `export function parseOutsourcedDetail(detail: string | null): { type: OutsourceType | null; vendor: string | null }`
- `ResolvedOutcome` gains `outsourceType: OutsourceType | null`

- [ ] **Step 1: Failing tests** in `vehicleOutcome.test.ts`:
  - `outsourcedDetail('TOWING', 'ABC Towing')` → `'Towing · ABC Towing'`; `outsourcedDetail('TYRE', null)` → `'Tyre'`; `outsourcedDetail(null, 'X')` → `'X'`; `(null, null)` → `null`.
  - `parseOutsourcedDetail('Battery · Jumpstart Co')` → `{ type: 'BATTERY', vendor: 'Jumpstart Co' }`; `parseOutsourcedDetail('ABC Towing')` → `{ type: null, vendor: 'ABC Towing' }` (old row); `parseOutsourcedDetail('Towing')` → `{ type: 'TOWING', vendor: null }`.
  - `outcomeSummary('OUTSOURCED', 'Towing · ABC')` → `'Outsourced · Towing · ABC'` (unchanged behaviour, pinned).
  - `resolveVehicleOutcome({ action: 'RECOVERY_OUTCOME_OUTSOURCED', destination: 'Tyre · Q', towVendor: null })` → `outsourceType: 'TYRE'`, `destination: 'Tyre · Q'`.
- [ ] **Step 2:** `npx vitest run src/lib/recoveries/vehicleOutcome.test.ts` → FAIL (not exported).
- [ ] **Step 3:** Implement in `vehicleOutcome.ts`. Prefix match is on `"<Label> · "` or the whole string equal to a label, case-sensitive.
- [ ] **Step 4:** Route tests in `detailing-reports/route.test.ts`:
  - `outsourceType: 'TOWING'` + `towVendor: 'ABC'` → `recordVehicleOutcome` called with detail `'Towing · ABC'`; `breakdown_cases.tow_vendor` still written as `'ABC'` (vendor only).
  - OUTSOURCED with no `outsourceType` → 200, detail `'ABC'` (Review Focus 1).
  - `outsourceType: 'JETPACK'` → 400.
- [ ] **Step 5:** zod gets `outsourceType: z.enum(['TYRE','BATTERY','TOWING']).optional()`; pass it through `recordOutcomeAfterCommit` → `recordVehicleOutcome(..., detail = outsourcedDetail(type, vendor))` for OUTSOURCED only.
- [ ] **Step 6:** `completedRecoveries.test.ts`: export row gains column `Outsource Type` = `Towing` for a typed row and `''` for an old row; `vehicleOutcomeOf` exposes `outsourceType`.
- [ ] **Step 7:** Run `npx vitest run src/lib/recoveries src/app/api/mobile/detailing-reports src/server/recoveries` → PASS; commit `feat(recovery): outsourced type (tyre/battery/towing) on the vehicle outcome`.

### Task 2: Phone — pick the Outsourced type

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/_components/types.ts:55-59,84` (`FormState.outsourceType: '' | OutsourceType`)
- Modify: `_lib/formDefaults.ts:41-43`, `_lib/draftHydration.ts:36-46` (whitelist the enum), `_lib/vehicleOutcome.ts:63-105`, `_lib/reportPayload.ts:140-142`
- Modify: `_components/VehicleOutcomeSection.tsx:34-53,129-146`
- Tests: `_lib/vehicleOutcome.test.ts`, `_lib/draftHydration.test.ts`, `_components/VehicleOutcomeSection.test.tsx` (create if absent), `_lib/reportPayload.test.ts`

**Interfaces — Consumes:** Task 1 `OutsourceType`, `OUTSOURCE_TYPES`, `OUTSOURCE_LABEL`. **Produces:** `deriveVehicleOutcome(...)` result gains `askOutsourceType: boolean` and `outsourceTypeMissing: boolean`; payload gains `outsourceType` when OUTSOURCED.

- [ ] **Step 1: Failing tests:**
  - `deriveVehicleOutcome` with picked OUTSOURCED and `outsourceType: ''` → `askOutsourceType: true`, `outsourceTypeMissing: true`; with `'TOWING'` → missing false and payload `{ vehicleOutcome: 'OUTSOURCED', outsourceType: 'TOWING', towVendor }`; picked RETURNED → `askOutsourceType: false`, no `outsourceType` in payload.
  - `hydrateDraft({ outsourceType: 'BATTERY' })` → `'BATTERY'`; `{ outsourceType: 'x' }` → absent.
  - Section: choosing Outsourced shows a radiogroup named "Outsourced to fix" with Tyre / Battery / Towing; picking Battery calls `onChange('outsourceType','BATTERY')`.
- [ ] **Step 2:** Run those files → FAIL.
- [ ] **Step 3:** Implement; the type radios sit above the vendor input, same radio styling as the outcome cards (tokens only). Submit validation (`validate()` in `page.tsx`) blocks with `Pick what was outsourced: Tyre, Battery or Towing.` when `outsourceTypeMissing`.
- [ ] **Step 4:** Run → PASS; `npx eslint` on touched files clean; commit `feat(mobile): choose tyre, battery or towing when outsourced`.

### Task 3: Template, job form kind, server create + switch

**Files:**
- Modify: `src/lib/vehicleVouchers/types.ts:18-36,56,89-101` — add `'service-breakdown'` to `VoucherTypeId` and `VOUCHER_TYPE_IDS`; `VoucherCategory` adds `'BREAKDOWN'`; `PrefillKey` adds `'dispatchDate' | 'dispatchTime' | 'arrivedTime' | 'currentMileage' | 'replacementVehicle' | 'replacementModel' | 'actionTaken' | 'actionDetails'`; export `JOB_ONLY_VOUCHER_TYPES: readonly VoucherTypeId[] = ['service-breakdown']`.
- Create: `src/lib/vehicleVouchers/breakdownTemplate.ts` (the template; registry imports it into `VOUCHER_TEMPLATES`)
- Modify: `src/lib/vehicleVouchers/registry.ts:287-318`
- Modify: `src/app/m/(app)/voucher-forms/_components/VoucherMasthead.tsx:21-25` (`BREAKDOWN: 'Service breakdown'`)
- Modify: `src/server/vehicleVoucherForms/sendCopy.ts:17,39-45` (`RecordKind` adds `'service breakdown'`)
- Modify: `src/lib/jobMarking/jobVoucher.ts:50-68` + stage helpers (`jobStages`/`returnStageKeys` → `[]` for breakdown)
- Modify: `src/app/api/mobile/assignments/[id]/voucher/route.ts:26,67,86-92`, `src/app/api/mobile/voucher-forms/route.ts:71-73`
- Modify: `src/server/jobMarking/ensureJobVoucher.ts:41-57,118-138`
- Tests: `registry.test.ts:17-23`, `preopenTemplate.test.ts:123`, `families.test.ts:14-23`, `jobVoucher.test.ts:34-50`, new `breakdownTemplate.test.ts`, `ensureJobVoucher.test.ts`, `[id]/voucher/route.test.ts`, `sendCopy.test.ts`

**Template (exact):** id `service-breakdown`, title `Service Breakdown Form`, shortTitle `Service breakdown`, category `BREAKDOWN`, `vehicleClass: null`, `legs: 'sequential'`, footnotes `[]`. Sections (keys fixed):
1. `breakdown` "Breakdown", no slots: `activationDate` date (prefill `dispatchDate`, required, half), `activationTime` time (`dispatchTime`, required, half), `nature` selectDetail (options above, detailLabel `Please state`, flagged `['Others']`, detailOn `'flagged'`, required), `details` textarea, `location` text (prefill `address`, required).
2. `vehicle` "Customer & vehicle", no slots: `vehicleNo` (`vehicleNumber`, required), `model` (`vehicleModel`), `mileage` number (`currentMileage`, half), `customerName` (`userName`, required), `contact` (`contactNumber`, half).
3. `response` "Response", no slots: `arrivedTime` time (`arrivedTime`, required, half), `completedTime` time (`timeNow`, required, half), `actionTaken` select (options above, prefill `actionTaken`, required), `actionDetails` text (prefill `actionDetails`), `replacementNo` text (`replacementVehicle`), `replacementModel` text (`replacementModel`).
4. `signoff` "Sign-off", fields `staffName` text (`ccrName`, required); signatures `{ key: 'breakdown-staff', label: 'Done by', signer: 'STAFF', required: true }`, `{ key: 'breakdown-customer', label: 'Acknowledged by', signer: 'CUSTOMER', required: true }`.

**Job kind (Produces):**
- `JOB_FORM_KINDS = ['exchange', 'rental', 'breakdown']`
- `JobFacts` gains `isRecovery?: boolean` and `vehicleOutcome?: VehicleOutcomeCode | null`
- `jobFormKind(job)`: rental → `'rental'`; `isRecovery && (vehicleOutcome === 'RETURNED' || vehicleOutcome === 'OUTSOURCED')` → `'breakdown'`; else `'exchange'`
- `formKindOf`: `BREAKDOWN` → `'breakdown'`
- `jobVoucherTypeForKind(kind: 'breakdown'): 'service-breakdown'` (no class question)
- `ensureJobVoucher(jobId, kind, voucherType, …)` result union adds `{ conflict: { signedKind: JobFormKind; title: string } }`; route maps it to `409 { code: 'OTHER_FORM_SIGNED', error: 'A signed <title> is already on this job.', signedKind }`

- [ ] **Step 1: Failing tests:**
  - `breakdownTemplate.test.ts`: section keys `['breakdown','vehicle','response','signoff']`; slot keys `['breakdown-staff','breakdown-customer']`; no section has `condition`; `nature.options` and `actionTaken.options` equal the Global Constraints lists.
  - `registry.test.ts`: ids are the six plus `service-breakdown`; `families.test.ts`: family × class equals `VOUCHER_TYPE_IDS` minus `JOB_ONLY_VOUCHER_TYPES`; `preopenTemplate.test.ts` length 7.
  - `jobVoucher.test.ts`: `voucherTypesOf('breakdown')` = `['service-breakdown']`; `jobFormKind` table — recovery+RETURNED → breakdown, recovery+OUTSOURCED → breakdown, recovery+WORKSHOP → exchange, recovery+null → exchange (Review Focus 5), non-recovery+RETURNED → exchange, open rental → rental.
  - `ensureJobVoucher.test.ts`: kind breakdown with an exchange DRAFT whose signatures are `[]` → `voidUnsignedDraft` called for it, new `service-breakdown` row created (Review Focus 2); with an exchange row SIGNED or a DRAFT with ≥1 signature → no void, no create, returns `conflict { signedKind: 'exchange' }` (Review Focus 3); the reverse (exchange kind over an unsigned breakdown draft) voids it too.
  - `[id]/voucher/route.test.ts`: POST `service-breakdown` with vehicle condition OFF → 200 (no CONDITION_REQUIRED for a template without condition sections); exchange with condition OFF → still 409; conflict → 409 `OTHER_FORM_SIGNED`.
  - `sendCopy.test.ts`: subject reads "vehicle service breakdown record".
- [ ] **Step 2:** Run the listed files → FAIL.
- [ ] **Step 3:** Implement. Condition gate becomes `template.sections.some((s) => s.condition) && !(conditionEnabled() && schemaReady)` in both create routes. Voiding happens inside the existing `job-voucher:{jobId}` app lock, using `voidUnsignedDraft` from `src/server/vehicleVoucherForms/store.ts:205`.
- [ ] **Step 4:** Run `npx vitest run src/lib/vehicleVouchers src/lib/jobMarking src/server/jobMarking src/server/vehicleVoucherForms "src/app/api/mobile/assignments" "src/app/api/mobile/voucher-forms"` → PASS; `npx tsc --noEmit` clean; commit `feat(vouchers): service breakdown form template and job form kind`.

### Task 4: Prefill from the job

**Files:**
- Modify: `src/lib/mobile/types.ts:179-206` (`MobileWorkshopPair.dispatchedAt?: string | null`), `src/server/mobile/detailingCard.ts:330-345` (map pair `dispatchedAt`)
- Modify: `src/app/m/(app)/voucher-forms/_components/formHelpers.ts:70-123`
- Tests: `formHelpers.test.ts`, `detailingCard.test.ts`

**Interfaces — Consumes:** Task 1 `outsourcedDetail`, `OUTSOURCE_LABEL`; Task 3 `PrefillKey`s. **Produces:** `buildInitialFormData(template, card, user, outcome?: { code: VehicleOutcomeCode; outsourceType: OutsourceType | null; vendor: string | null })` (outcome optional; existing callers unchanged).

- [ ] **Step 1: Failing tests** (`formHelpers.test.ts`, SG clock fixed):
  - the caller's own pair `dispatchedAt: '2026-11-30T01:15:13Z'`, `startedAt: '2026-11-30T01:40:00Z'` → `breakdown.activationDate` `'2026-11-30'`, `breakdown.activationTime` `'09:15'`, `response.arrivedTime` `'09:40'`.
  - `currentMileage: 175000` → `vehicle.mileage` `'175000'`; replacement `SMD6240J` / model → `response.replacementNo` / `replacementModel`; `replacementDecision: 'NONE'` → both blank.
  - outcome RETURNED → `response.actionTaken` `'Fixed on site'`, `actionDetails` `''`; OUTSOURCED TOWING vendor `ABC` → `actionTaken` `'Others'`, `actionDetails` `'Outsourced · Towing · ABC'`.
  - no pair / no times → those fields blank (never "Invalid Date").
  - `detailingCard.test.ts`: pair JSON with `dispatchedAt` maps through.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement with the existing SG date/time helpers in `src/lib/sgTime.ts`.
- [ ] **Step 4:** Run → PASS; commit `feat(vouchers): fill the service breakdown form from the job`.

### Task 5: Phone — Open voucher follows the outcome

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/page.tsx:931-936` (pass `vehicleOutcome={{ code, outsourceType, vendor }}` and `onFormConflict`)
- Modify: `_components/condition/JobConditionBlock.tsx`, `jobFacts.ts:21-34`, `jobConditionView.ts:56-60,133`, `JobConditionParts.tsx:37`, `useConditionPeekLine.ts:27-28`, `useMarkingStart.ts:44-53`
- Modify: `_lib/useJobVoucher.ts:37,69,86,95-113`, `_lib/preparedVoucherType.ts:13-17`, `_lib/usePrepareJobVoucher.ts:19-35`
- Modify: `src/app/m/(app)/voucher-forms/_components/returnStageLock.ts:29-30`
- Tests: `jobConditionView.test.ts`, `preparedVoucherType.test.ts`, `useJobVoucher.test.tsx`, `JobConditionBlock.test.tsx` (create if absent)

**Interfaces — Consumes:** Task 3 `jobFormKind`, `JobFormKind`, `jobVoucherTypeForKind`, 409 `OTHER_FORM_SIGNED`; Task 4 `buildInitialFormData(..., outcome)`. **Produces:** `JobConditionBlock` props `vehicleOutcome?: { code: VehicleOutcomeCode | null; outsourceType: OutsourceType | null; vendor: string | null }`, `onFormConflict?: (message: string | null) => void`.

- [ ] **Step 1: Failing tests:**
  - `preparedVoucherType`: recovery + visit started + outcome RETURNED → `'service-breakdown'`; outcome null → exchange type as today.
  - `jobConditionView`: kind breakdown with a voucher → no stage chips, Open voucher shown; no voucher yet → shows "Preparing form…" not the stage picker.
  - `useJobVoucher`: query key `['mobile-job-voucher', jobId, 'breakdown']`; POST body `voucherType: 'service-breakdown'` with `formData['response.actionTaken'] === 'Fixed on site'`; a 409 `OTHER_FORM_SIGNED` → `conflict` message `'A signed Vehicle Exchange Form is already on this job.'` and no retry loop.
  - `JobConditionBlock`: conflict renders that message plus `Keep "Sent to workshop", or ask the office to void it.` and calls `onFormConflict(message)`; `page.tsx` `validate()` blocks Submit while a conflict is set (Review Focus 3).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. The outcome is read from live form state (`deriveVehicleOutcome` value), not the saved draft. Changing the outcome re-keys the query, so the next Open voucher ensures the right kind (server voids the unsigned other one).
- [ ] **Step 4:** Run the detailing and voucher-forms suites → PASS; commit `feat(mobile): open the service breakdown form on fixed-on-site and outsourced recoveries`.

### Task 6: Render, sign and issue end-to-end on the server

**Files:**
- Test: `src/server/vehicleVoucherForms/pdf.vouchers.test.ts`, `src/app/api/mobile/voucher-forms/[id]/generate/route.test.ts`, `src/lib/vehicleVouchers/sectionLocks.test.ts`, `src/app/m/(app)/voucher-forms/_components/voucherWorkflow.test.ts`
- Modify only if a test exposes a gap.

- [ ] **Step 1: Tests:**
  - `voucherWorkflow`: steps for `service-breakdown` = Details → Sign-off → Issue.
  - `sectionLocks`: signing `breakdown-staff` alone locks nothing; both slots signed lock `signoff` and the three no-slot sections.
  - `pdf.vouchers`: rendering a filled `service-breakdown` form with both signatures returns a PDF whose text contains `Service Breakdown Form`, `Done by`, `Acknowledged by`, `Fixed on site`, and no `CONDITION` heading.
  - `generate` route: two signatures present → final PDF issued; only staff signed → `SIGNATURE_PENDING` (not issued as final).
- [ ] **Step 2:** Run → fix any gap the run shows, smallest change; re-run → PASS.
- [ ] **Step 3:** Commit `test(vouchers): service breakdown form signs and prints`.

### Task 7: Gates

- [ ] `npx tsc --noEmit` → 0 errors; `npm run lint` → 0; `npx -y react-doctor@latest .` → `Score: 100 / 100`; `npx vitest run` → all pass.
- [ ] Grep the diff: `git diff uat/main --stat` touches no `preopen`/`maximo` file; no hex colours added under `src/app` / `src/components`.
- [ ] Update the spec's "Left to the builder" with the choices made; commit `docs: service breakdown form decisions`.
