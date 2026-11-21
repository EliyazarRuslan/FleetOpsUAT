# Job Marking — Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A CCR records a vehicle's readings and damage marks from the detailing job form, and the job's voucher already holds them when it is opened.

**Architecture:** The job form opens the *voucher's own* condition record — no copy. On the CCR's first tap the server finds or creates the job's draft voucher (serialised per job with an application lock); from then on the job form renders the existing voucher condition card against that voucher id, so every save, photo, offline queue item and lock rule is the code that already runs in Voucher Forms.

**Tech Stack:** Next.js 16 App Router (read `node_modules/next/dist/docs/` before touching routes), React 19, TanStack Query, mssql, zod, vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-20-job-marking-design.md`

**One deliberate narrowing of the spec (§7):** the spec proposes job-scoped condition writes so the very first save can happen offline. This plan instead creates the voucher on the first tap and reuses the voucher-scoped writes. Consequence: **the first tap on a job needs a connection; everything after it works offline as vouchers do today.** The saving is that no second write path, queue kind or replay rule is introduced. Eliyazar must be told this in the hand-over; if he wants first-tap-offline it is a follow-up task, not a hidden gap.

## Global Constraints

- Work only in the worktree `MX Project/FleetOps/fleetops-job-marking`, branch `feat/job-marking`. Never commit in the main checkout. Commit with explicit pathspecs. Never put `git commit` and a `-n` flag (`sed -n`, `grep -n`) in one shell call.
- No schema change, no migration, no change to how marks are stored.
- Marking is never mandatory: it must not block Save, Submit, Collected, Delivered, Return or completing the job, and must not make the Vehicle section `needs-input`.
- Everything is behind `JOB_MARKING_ENABLED` / `NEXT_PUBLIC_JOB_MARKING_ENABLED` (default off) **and** `conditionEnabled()`. Flag off = today's behaviour, no new network calls.
- Validate every route input with zod; parameterise every SQL value. Reads on `getReadPool()`, writes on `getPool()`.
- Access: the caller must be on the job (`callerJobAccess(...) === 'OK'`); anything else answers 404.
- A signed stage is read-only from the job exactly as from the voucher.
- Design tokens only (no hex); `.card`, `.interactive`, `StatusBadge`; 44 px touch targets; copy in plain words, sentence case.
- react-doctor must stay 100 with no suppress comments added. Gates before hand-over: `npm run lint`, `npx tsc --noEmit` (with `NODE_OPTIONS=--max-old-space-size=6144`), `npm test`.
- Do not commit `next.config.ts` local tweaks or `AGENTS.md` churn unless Next rewrote it in this work.

## Review Focus

1. **First tap with no connection** — the block must say so in plain words and offer Retry; it must not spin, throw, or lose the tap silently. (Task 4)
2. **Two taps / two CCRs at once on one job** — exactly one voucher results; both see the same record. (Task 2)
3. **The job already has a voucher the CCR made by hand** — it is reused, not duplicated; a VOID or SIGNED one is not written to. (Task 2)
4. **Vehicle type gives no Passenger / Commercial answer** — the block asks once instead of guessing a diagram. (Task 5)
5. **The job form is read-only ("Your visit is done") but the stage is unsigned** — marking still opens and saves; a viewer not on the job gets read-only. (Task 5)

---

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/jobMarking/flag.ts` | The feature flag, server and browser. |
| `src/lib/jobMarking/jobVoucher.ts` | Pure rules: which voucher form a job takes, which stages it shows, which stage is "now". |
| `src/server/jobMarking/ensureJobVoucher.ts` | Find or create the job's draft voucher under an application lock. |
| `src/app/api/mobile/assignments/[id]/voucher/route.ts` | `GET` (the job's voucher, or none) and `POST` (find or create). |
| `src/app/m/(app)/assignments/detailing/_lib/useJobVoucher.ts` | Client query + "start" mutation for the job's voucher. |
| `src/app/m/(app)/assignments/detailing/_components/condition/JobConditionBlock.tsx` | The block in the Vehicle section: summary, stage chips, buttons. |
| `…/condition/JobConditionSheet.tsx` | Full-screen sheet hosting the existing `SectionCondition` for one stage. |
| `…/condition/jobConditionSummary.ts` | Pure: the one-line state of a stage ("3 marks · 1 new"). |

Existing files touched: `VehicleSection.tsx`, `DetailingFormBody.tsx`, `page.tsx` (detailing), `.env.example`, `docs/ops/vehicle-condition-rollout.md`.

---

### Task 1: Flag and job → voucher rules

**Files:**
- Create: `src/lib/jobMarking/flag.ts`, `src/lib/jobMarking/jobVoucher.ts`
- Test: `src/lib/jobMarking/flag.test.ts`, `src/lib/jobMarking/jobVoucher.test.ts`
- Modify: `.env.example` (two lines under the `VEHICLE_CONDITION_ENABLED` block)

**Interfaces — Produces:**

```ts
// flag.ts — mirrors src/lib/vehicleCondition/flag.ts (literal process.env reads)
export function jobMarkingEnabled(): boolean; // JOB_MARKING_ENABLED (server) / NEXT_PUBLIC_JOB_MARKING_ENABLED (browser), AND conditionEnabled()

// jobVoucher.ts
import type { RentalFamilyId } from '@/lib/vehicleVouchers/families';
import type { VoucherTypeId, VehicleClass } from '@/lib/vehicleVouchers/types';

/** The fields of a DetailingCard these rules read. */
export interface JobFacts {
  isOpenRental: boolean;
  vehicleType?: string | null;
  replacementVehicle: string | null;
  replacementDecision: string | null;
  status: string | null;
  /** The caller's current visit, from workshopPairs (mine && !completed && !unsuccessful), or null. */
  visit: { collected: boolean; delivered: boolean; returned: boolean } | null;
}

/** The job's voucher as the phone needs it. Shared by the server route and the client hook. */
export interface JobVoucherRef { id: number; voucherNo: string; voucherType: string; status: string }

/** Which kind of form a job takes. A rental job must still be asked short- or long-term. */
export type JobFormKind = 'exchange' | 'rental';
export function jobFormKind(job: JobFacts): JobFormKind;             // isOpenRental → 'rental', else 'exchange'
export function formKindOf(voucherType: string): JobFormKind | null; // from the registry template's category (EXCHANGE / RENTAL); null for anything else (pre-open, retired)
export function jobHasReplacement(job: JobFacts): boolean;           // replacementVehicle non-blank AND replacementDecision !== 'NONE'
export function jobVoucherType(family: RentalFamilyId, job: JobFacts, asked?: VehicleClass): VoucherTypeId | null; // null = ask Passenger/Commercial

export interface JobStage { sectionKey: string; label: string; moment: 'collection' | 'return' }
export function jobStages(kind: JobFormKind, job: JobFacts): JobStage[];
export function currentStageKey(stages: readonly JobStage[], job: JobFacts): string | null;
```

Rules the tests pin:
- Exchange stages, in order: `cust-in` "Customer car · In" (collection), `repl-out` "Replacement · Out" (collection), `cust-out` "Customer car · Out" (return), `repl-in` "Replacement · In" (return). Without a replacement only `cust-in` and `cust-out`.
- Rental stages: `open` "Open rental" (collection), `close` "Close rental" (return).
- `currentStageKey`: the return moment when `job.status === 'READY_RETURN'` or `visit.returned`; else the collection moment; within the moment, the first stage. `null` for an empty list.
- `jobVoucherType` uses `vehicleClassOf(job.vehicleType)` then `voucherTypeFor`; the `asked` class wins when given.
- `formKindOf('exchange-passenger')` is `'exchange'`, `formKindOf('rental-lt-commercial')` is `'rental'`, `formKindOf('pre-open-check')` and an unknown id are `null`.

- [ ] **Step 1: Write the failing tests** — one `it` per rule above, plus: flag false when either env var is unset; true only when both the job-marking and vehicle-condition flags are on.
- [ ] **Step 2: Run** `npx vitest run src/lib/jobMarking` — expected FAIL (modules missing).
- [ ] **Step 3: Implement both files.** Section keys and labels are constants at the top of `jobVoucher.ts`; a test asserts every key exists in the matching registry template (`getVoucherTemplate`), so a renamed template section fails here.
- [ ] **Step 4: Run** the same command — expected PASS.
- [ ] **Step 5: Commit** `feat(job-marking): flag and the rules that pick a job's voucher form and stage`

---

### Task 2: Find or create the job's voucher

**Files:**
- Create: `src/server/jobMarking/ensureJobVoucher.ts`
- Test: `src/server/jobMarking/ensureJobVoucher.test.ts`

**Interfaces:**
- Consumes: `createVoucherForm`, `findTemplate` (`@/server/vehicleVoucherForms/store`), `withJobFacts` (`…/jobFill`), `getPool`, `sql` (`@/lib/db`).
- Produces:

```ts
export interface EnsureJobVoucherInput {
  jobId: string;
  voucherType: VoucherTypeId;
  vehicleNumber: string | null;
  company: string | null;
  formData: VoucherFormData;            // used only when a voucher is created
  createdBy: { id: string; name: string | null };
}
// JobVoucherRef comes from '@/lib/jobMarking/jobVoucher' (Task 1).
export class JobVoucherBusyError extends Error {}   // the per-job lock could not be taken in time

/** The job's newest usable voucher of any form: DRAFT first, else the newest SIGNED. VOID is never returned. */
export async function findJobVoucher(jobId: string): Promise<JobVoucherRef | null>;

/** Returns the job's DRAFT voucher of this form, creating it if there is none. */
export async function ensureJobVoucher(input: EnsureJobVoucherInput): Promise<{ voucher: VehicleVoucherForm; created: boolean }>;
```

Algorithm for `ensureJobVoucher` (the part tests cannot fully determine):
1. Open a transaction on the write pool; `EXEC sp_getapplock @Resource = 'job-voucher:' + jobId, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 5000`. A negative return → throw `JobVoucherBusyError` (the route answers 503 `BUSY`). The same pattern is in `src/app/api/mobile/detailing-reports/route.ts` — follow its call shape.
2. Still holding the lock, select the newest row `WHERE job_id = @jobId AND voucher_type = @type AND status = 'DRAFT'`. Found → commit, return `{ created: false }`.
3. Else run `withJobFacts` on `formData`, call `createVoucherForm`, commit, return `{ created: true }`.
4. Any throw → rollback, rethrow.

- [ ] **Step 1: Write the failing tests** with the pool mocked the way `src/server/vehicleVoucherForms/store.test.ts` does:
  - `returns the existing DRAFT of the same form and inserts nothing`
  - `creates when the job has none, with the job's facts filled in`
  - `a DRAFT of a different form on the job is left alone and a new one is created`
  - `a VOID or SIGNED voucher of the same form is not reused`
  - `takes the application lock before reading` (assert call order: applock → select → insert)
  - `lock timeout surfaces as busy, nothing inserted`
  - `findJobVoucher prefers DRAFT over a newer SIGNED and never returns VOID`
- [ ] **Step 2: Run** `npx vitest run src/server/jobMarking` — expected FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — expected PASS.
- [ ] **Step 5: Commit** `feat(job-marking): find or create a job's draft voucher under a per-job lock`

---

### Task 3: Job voucher route

**Files:**
- Create: `src/app/api/mobile/assignments/[id]/voucher/route.ts`
- Test: `src/app/api/mobile/assignments/[id]/voucher/route.test.ts`

**Interfaces:**
- Consumes: Task 2; `jobMarkingEnabled`; `getMobileUserFromRequest`; `callerJobAccess`; `createVoucherSchema`, `MAX_FORM_DATA_JSON` (`@/server/vehicleVoucherForms/schemas`); `hasVehicleConditionSchema`.
- Produces (envelope `{ success, data | error, code? }`, as the voucher routes):
  - `GET  /api/mobile/assignments/[id]/voucher` → `data: { voucher: JobVoucherRef | null }`
  - `POST /api/mobile/assignments/[id]/voucher` body `{ voucherType, vehicleNumber?, company?, formData }` (the create schema minus `jobId`) → `201` when created, `200` when found; `data: { voucher: VehicleVoucherForm, created: boolean }`

Status rules: flag off → 404. No user → 401. `callerJobAccess !== 'OK'` → 404 `Job not found`. Unknown `voucherType`, or `pre-open-check` → 400 (pre-open is never started from a job here). Form data over `MAX_FORM_DATA_JSON` → 400. Condition schema missing → the existing `conditionRequiredResponse()` (409). Busy lock → 503 `BUSY`. POST is rate-limited with the existing `checkRateLimit` (`mobile-job-voucher:<userId>`, 30 per 15 min).

- [ ] **Step 1: Write the failing tests** — one per status rule, plus: `POST twice returns the same voucher id, 201 then 200`; `GET returns null when the job has no voucher`; `the job id in the URL is the only job id used` (a `jobId` in the body is ignored).
- [ ] **Step 2: Run** `npx vitest run "src/app/api/mobile/assignments/[id]/voucher"` — expected FAIL.
- [ ] **Step 3: Implement.** Keep each handler under 50 lines; share the auth + access preamble in one local function.
- [ ] **Step 4: Run** — expected PASS.
- [ ] **Step 5: Commit** `feat(job-marking): job voucher route — read the job's voucher, find or create it`

---

### Task 4: Client hook for the job's voucher

**Files:**
- Create: `src/app/m/(app)/assignments/detailing/_lib/useJobVoucher.ts`
- Test: `src/app/m/(app)/assignments/detailing/_lib/useJobVoucher.test.tsx`

**Interfaces:**
- Consumes: Task 3 routes; `buildInitialFormData`, `findVoucherTemplate` (`@/app/m/(app)/voucher-forms/_components/formHelpers`); `mobileApi`, `MobileApiError`.
- Produces:

```ts
export type JobVoucherState =
  | { kind: 'off' }                       // flag off — render nothing
  | { kind: 'loading' }
  | { kind: 'none' }                      // no voucher yet
  | { kind: 'ready'; voucher: JobVoucherRef }
  | { kind: 'unreachable' };              // GET failed and nothing cached

export interface UseJobVoucher {
  state: JobVoucherState;
  /** Find or create. Resolves with the voucher, or rejects with a message fit to show. */
  start: (voucherType: VoucherTypeId) => Promise<JobVoucherRef>;
  starting: boolean;
  /** Plain-words reason the last start failed, or ''. */
  startError: string;
}
export function useJobVoucher(card: DetailingCard | null, ccrName: string): UseJobVoucher;
export const jobVoucherQueryKey: (jobId: string) => readonly unknown[];
```

Behaviour the tests pin:
- Query key `['mobile-job-voucher', jobId]`; enabled only when `jobMarkingEnabled()` and a card is present; a 404 reads as `none`.
- `start` posts `buildInitialFormData(template, card, ccrName)` with the card's `vehicleNumber` and `company`, then writes the result into the query cache so the block flips to `ready` without a refetch.
- Offline / network error on `start` → `startError` = `Connect to start marking for this job. After that it works offline.`; the promise rejects; no retry loop.
- 503 `BUSY` → `startError` = `Someone else is starting this just now. Try again.`

- [ ] **Step 1: Write the failing tests** (jsdom, `QueryClientProvider`, `mobileApi` mocked as in `voucher-forms/detail/autofill.test.tsx`).
- [ ] **Step 2: Run** `npx vitest run "src/app/m/(app)/assignments/detailing/_lib/useJobVoucher.test.tsx"` — expected FAIL.
- [ ] **Step 3: Implement.** The query result is persisted by the existing query persistence, so a job whose voucher was found once shows its block offline; no `QUERY_CACHE_BUSTER` bump (no existing payload changes shape).
- [ ] **Step 4: Run** — expected PASS.
- [ ] **Step 5: Commit** `feat(job-marking): load and start a job's voucher from the detailing form`

---

### Task 5: The Vehicle condition block and its sheet

**Files:**
- Create: `…/detailing/_components/condition/JobConditionBlock.tsx`, `JobConditionSheet.tsx`, `jobConditionSummary.ts`
- Test: `…/condition/jobConditionSummary.test.ts`, `…/condition/JobConditionBlock.test.tsx`
- Modify: `…/_components/VehicleSection.tsx` (new optional prop `condition?: ReactNode`, rendered last inside the `flex-col gap-4` div), `…/_components/DetailingFormBody.tsx` (thread it through `DetailingFormBodyProps.vehicle`), `…/detailing/page.tsx` (build the block)

**Interfaces:**
- Consumes: Tasks 1 and 4; from Voucher Forms: `SectionCondition`, `useVoucherConditions`, `findVoucherTemplate`, `VehicleClassQuestion`; `DetailingCard`.
- Produces:

```ts
// jobConditionSummary.ts
export type StageState = 'none' | 'recorded' | 'signed';
export interface StageSummary { state: StageState; line: string }
/** "Not recorded" · "No new damage" · "3 marks · 1 new" · "Signed · 3 marks" */
export function stageSummary(section: ConditionsSection | null): StageSummary;

// JobConditionBlock.tsx
interface JobConditionBlockProps {
  card: DetailingCard;
  ccrName: string;
  /** The caller is only viewing this job (not on it) — everything read-only. */
  viewerOnly: boolean;
}
export default function JobConditionBlock(props: JobConditionBlockProps): ReactNode;
```

`stageSummary` rules: no condition row → `none` / `Not recorded`. Locked → `signed`. Otherwise `recorded`; the line counts marks whose status is not `RESOLVED`, and those with status `NEW` as "new"; zero marks → `No new damage`.

Block behaviour:
- Flag off, or `useJobVoucher().state.kind === 'off'` → renders nothing. `loading` → one quiet line.
- Heading "Vehicle condition", then one chip per `jobStages(...)` stage showing its label and `stageSummary` line; the `currentStageKey` chip is selected first.
- No voucher yet: one primary button **Mark damage**. For a rental job it first asks Short-term / Long-term (two buttons); when `jobVoucherType` is `null` it asks Passenger / Commercial with the existing `VehicleClassQuestion`. Then `start(...)`, then the sheet opens. `startError` shows under the button with **Try again**.
- Voucher exists: **Mark damage** opens the sheet on the selected stage; a text link **Open voucher** goes to `/m/voucher-forms/detail?id=<id>`.
- The block ignores the job form's `fieldsLocked`: it is editable whenever `viewerOnly` is false and the stage is not signed.
- It adds nothing to `deriveDetailingSections` — the Vehicle section's status and summary are unchanged.

Sheet: a full-height dialog built on the existing focus-trap pattern in `JobPickerSheet.tsx` (`useFocusTrap`, Escape closes, focus returns to the button that opened it). Header: stage label, plate, **Done**. Body: `<SectionCondition voucherId sectionKey spec data readOnly />` with `spec` from the template section. The **block** owns `data = useVoucherConditions(voucher ? String(voucher.id) : '', template)` (the hook is disabled for an empty id) — the chips read their summaries from it and the sheet receives it as a prop. Once a voucher exists, the stages shown come from `formKindOf(voucher.voucherType)`, not from the job. Closing the sheet calls `data.refresh()` so the chips update.

- [ ] **Step 1: Write the failing tests.**
  - `jobConditionSummary.test.ts`: the four lines above, exact strings.
  - `JobConditionBlock.test.tsx` (hooks mocked): `renders nothing with the flag off`; `a job without a replacement shows two stage chips, with one four`; `the stage for now is selected — collection before return, return at READY_RETURN`; `Mark damage with no voucher starts one and opens the sheet`; `a failed start shows the reason and Try again, and no sheet`; `a rental job asks short or long term first`; `an unknown vehicle type asks Passenger or Commercial`; `the block is editable while the job form is read-only`; `viewerOnly makes the sheet read-only`; `a signed stage's chip says Signed and its sheet is read-only`.
- [ ] **Step 2: Run** `npx vitest run "src/app/m/(app)/assignments/detailing/_components/condition"` — expected FAIL.
- [ ] **Step 3: Implement**, then thread the block through `VehicleSection` → `DetailingFormBody` → `page.tsx`. In `page.tsx` pass `viewerOnly` from the existing flags (`detailingFormFlags.ts`); do not add the block to any required-field or lock logic.
- [ ] **Step 4: Run** the task's tests, then `npx vitest run "src/app/m/(app)/assignments/detailing"` — expected PASS, no existing detailing test changed.
- [ ] **Step 5: Commit** `feat(job-marking): vehicle condition block and marking sheet in the detailing job form`

---

### Task 6: "No new damage" in one tap

**Files:**
- Modify: `…/condition/JobConditionBlock.tsx`
- Create: `…/condition/noNewDamage.ts`
- Test: `…/condition/noNewDamage.test.ts`, additions to `JobConditionBlock.test.tsx`

**Interfaces:**
- Consumes: `startState`, `buildPayload` (`voucher-forms/_components/condition/conditionApi`), `saveConditionOrQueue` (`@/lib/offline/vehicleCondition`), the readings-confirm store (`…/condition/readingsConfirm`), `genId`.
- Produces:

```ts
/** The payload that records "nothing new": the stage's readings as they stand and its carried marks unchanged; null when there is no odometer or no fuel / battery reading to confirm. */
export function noNewDamagePayload(args: {
  conditionId: string;
  section: ConditionsSection | null;
  prefill: PrefillSection | null;
  draft: LocalDraft | null;
  now: Date;
}): ConditionPayload | null;
```

Behaviour:
- The button **No new damage** sits beside **Mark damage** and shows only for an unsigned stage with no condition recorded yet.
- A payload → `saveConditionOrQueue`, store the readings confirm for that section, refresh the chips; the chip reads `No new damage`. Queued offline is success ("Saved on this phone").
- `null` (no reading to confirm) → open the sheet instead, with the readings card first; nothing is saved.
- It never touches a stage that already has marks or is signed.

- [ ] **Step 1: Write the failing tests** — `payload carries the job's reading and the baseline marks as PRE_EXISTING`; `null without an odometer`; `null without fuel or battery`; block: `one tap saves and the chip says No new damage`; `with no reading the sheet opens and nothing is saved`; `the button is absent once the stage has marks`.
- [ ] **Step 2: Run** — expected FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — expected PASS.
- [ ] **Step 5: Commit** `feat(job-marking): record "No new damage" for a stage in one tap`

---

### Task 7: Rollout notes and gates

**Files:**
- Modify: `docs/ops/vehicle-condition-rollout.md` (new section "Job marking"), `.env.example` if Task 1 left anything out

- [ ] **Step 1: Write the rollout section** — the two env vars and that the `NEXT_PUBLIC_` one must be set **before** `npm run build`; needs both vehicle-condition flags; no migration; off = no behaviour change; the first-tap-online limit in one sentence; rollback = unset the flags and rebuild (vouchers already created stay ordinary vouchers).
- [ ] **Step 2: Run the gates** from the worktree:
  `npm run lint` → 0 errors · `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit` → no output · `TZ=Asia/Singapore npm test` → all pass · react-doctor → 100.
- [ ] **Step 3: Phone-width check** on the UAT dev DB with both flags on (PM2 dev server on a spare port from this worktree, minted mobile JWT — recipe in memory `voucher-forms.md`): start marking from a job, add a mark, close, open the voucher and see it; repeat with the network off after the first tap. Screenshot at 375 px.
- [ ] **Step 4: Commit** `docs(job-marking): rollout notes for marking in the detailing job`

---

## Not in Phase 1 (spec §6)

Customer sign screen, one signature per moment, the "Before handing over" step and the exchange voucher that completes without its replacement stages are Phase 2. Until then a job without a replacement still creates an exchange voucher whose Replacement stages stay unsigned — same as a voucher started by hand today. Wider carry-over and photo-first marking are Phase 3.
