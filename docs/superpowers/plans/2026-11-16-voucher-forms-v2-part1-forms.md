# Voucher Forms v2 — Part 1: Six Forms Replace the Nine — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The six new rental / exchange voucher forms are the only forms on `/m/voucher-forms` — create, fill, sign each stage, issue the PDF — with damage billing reading them, the nine old templates deleted from the code, and old voucher rows still listed (signed ones with their stored PDF).

**Architecture:** Templates stay data in `src/lib/vehicleVouchers/registry.ts`, which is rewritten to hold exactly six. Each template says how its legs are signed (`legs`), each checklist row says which choices are problems (`flagged`), when its detail blank shows (`detailOn`) and what "All OK" fills (`ok`). The editor, lock rule, sign gate, PDF and damage billing read those facts; every `category === 'RENTAL'` / "first option" special case is removed rather than kept beside a new path. Readings and damage marks come from the existing Phase 2B condition engine; templates carry no mileage / fuel / EV fields. Rows in `fc_vehicle_voucher_forms` with a removed `voucher_type` are recognised as old forms and are read-only.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind tokens from `src/app/globals.css`, zod, vitest + Testing Library, pdf-lib (existing `pdf.ts`), SQL Server via `mssql`.

**Spec:** `docs/superpowers/specs/2026-11-16-voucher-forms-v2-design.md` — §1–§9 are this plan. §10 (PDF after each signed stage, Email / WhatsApp) and §11 (second CCR) are Parts 2 and 3, **not here**: in this part the PDF is still issued once, when every stage is signed.

## Global Constraints

- Read `node_modules/next/dist/docs/` for any Next API you touch (AGENTS.md: "This is NOT the Next.js you know").
- Template ids exactly: `rental-st-passenger`, `rental-st-commercial`, `rental-lt-passenger`, `rental-lt-commercial`, `exchange-passenger`, `exchange-commercial`.
- Removed ids exactly (the "old forms"): `ccr-st-rental-commercial`, `ccr-st-rental-passenger`, `ccr-lt-rental-commercial`, `ccr-lt-rental-passenger`, `swop-commercial`, `swop-passenger`, `spare-key-undertaking`, `cce-checklist-van`, `cce-checklist-passenger`.
- Rental section keys exactly `details`, `open`, `close`; exchange exactly `details`, `cust-in`, `cust-out`, `repl-out`, `repl-in`.
- Row labels, choices, flagged choices and detail prompts exactly as spec §2. Field keys as spec §2, except the seven billing-priced rows which keep these keys (spec §9): `remoteKeySet`, `digitalCard`, `spareTyre`, `carJackTools`, `breakdownSign`, `floorMats`, `cleanliness`.
- No mileage, fuel or EV fields in any template; those come from the condition readings card.
- The legal paragraphs and footnotes now in `registry.ts` (`OPEN_ACK`, `CLOSE_ACK`, `SWOP_ACK`, `FOOTNOTE_SURCHARGE`, `FOOTNOTE_PARKING`, `FOOTNOTE_FAIR_WEAR`) are kept **character for character** and printed on the PDF; the short wording in spec §5 is on-screen only.
- No row in `fc_vehicle_voucher_forms` is deleted or rewritten. No DB migration.
- The condition engine's own vocabulary (`CONDITION_ROLES` incl. `CHECKLIST`, diagrams, marks, photos, `/vehicle-checks`) is not changed; only the two rule changes in Task 5.
- Tokens only — no hex. Use `StatusBadge`, `.card`, `.interactive`, existing chip classes in `voucherFieldKinds.tsx`.
- Immutability: never mutate template objects, form data or props; builders return fresh objects.
- No `console.log`; fire-and-forget side effects still `console.error`.
- Do **not** commit unless Eliyazar asks (AGENTS.md). Commit steps are prepared commands only. Work in worktree `../FleetOps/fleetops-voucher-forms-v2` (branch `feat/voucher-forms-v2`); never check out in the main checkout.
- `npm run build` fails on this Mac for every tree (`_global-error useContext null`, an environment issue) — run it in Task 8, report the result, do not chase that error.

## Review Focus

1. An old voucher row (`voucher_type = 'swop-passenger'`, form data in the old shape) → list shows it as "Old form"; a signed one opens its stored PDF; a draft opens the notice; PATCH / sign / generate answer `FORM_RETIRED`; nothing throws on the unknown template (the registry's `getVoucherTemplate` must never be called with it). Test in Task 1.
2. Exchange stages signed out of printed order (`repl-out` before `cust-in`, `cust-out` last) → each stage locks alone, none is shown as upcoming / disabled, the voucher is issuable only when all four are signed. Test in Task 2.
3. A row answered with a flagged choice and the detail left blank (`carJackTools: No`, no "Missing pieces") → the stage can still be signed; the PDF prints the answer without an empty detail label. Test in Task 3 (gate) and Task 7.
4. `details` edited after Open is signed, from a stale offline draft → the server keeps the stored values and answers `SECTION_LOCKED` for changed keys; unchanged keys in the same PATCH still save. Test in Task 2.
5. Damage billing on a close: `remoteKeySet` `Qty 2` at open, `Qty 1` at close → one missing key billed; `Qty 1` → `Qty 1` none; `Qty 1` → `Qty 2` none; open unanswered → none; `Qty 2` → `Missing` → one line, not two. Test in Task 6.

---

## File Structure

| File | Change | Responsibility |
|------|--------|----------------|
| `src/lib/vehicleVouchers/types.ts` | modify | six ids; `RETIRED_VOUCHER_TYPES`; template `legs`, `screenFootnotes`; section `group`, `subtitle`, `screenAcknowledgement`; field `flagged`, `detailOn`, `ok`; categories `RENTAL` / `EXCHANGE` |
| `src/lib/vehicleVouchers/registry.ts` | rewrite | field builders, legal constants, row lists, the six templates, `findVoucherTemplate`, `isRetiredVoucherType` |
| `src/lib/vehicleVouchers/stages.ts` | create | `fieldIsFlagged`, `detailVisible`, `requiredBlanks`, `earlierAnswer` — pure, client-safe |
| `src/lib/vehicleVouchers/sectionLocks.ts` | modify | `lockedSectionsFor()` (details locks with the first signed stage) |
| `src/app/m/(app)/voucher-forms/_components/voucherLegs.ts`, `formHelpers.ts`, `voucherWorkflow.ts` | modify | stage logic from `template.legs`; progress on required fields; `okAnswer(field)` |
| `…/_components/voucherFieldKinds.tsx`, `VoucherFieldInput.tsx` | modify | flagged chip tone, detail on flagged, "At open" hint |
| `…/_components/VoucherSectionCard.tsx` | modify | "N to go", "Now", short acknowledgement, group heading |
| `…/_components/stageGate.ts`, `OldFormNotice.tsx` | create | client sign gate; old-form notice |
| `…/_components/TemplatePicker.tsx`, `VoucherFormRow.tsx`, `voucherList.ts`, `detail/page.tsx` | modify | six forms / "switch on vehicle condition" state; old-form row and notice |
| `…/_components/condition/StageDriven.tsx`, `drivenLine.ts` | create | "Driven during service" for `cust-out` |
| `src/app/api/mobile/voucher-forms/route.ts`, `[id]/**` handlers | modify | `FORM_RETIRED`, `CONDITION_REQUIRED`, `STAGE_INCOMPLETE`; `lockedSectionsFor` |
| `src/lib/damageBilling/walkaround.ts`, `cleanliness.ts`, `src/server/vehicleCondition/prefill.ts` | modify | walk-around only on `close`; cleanliness `Yes` / `No`; plate from `details` / sibling stage |
| `src/server/damageBilling/inputs.ts` | modify | flagged-aware present / missing, key-count drop, header from `details` |
| `src/server/vehicleVoucherForms/pdf.ts` | modify | group heading, subtitle, flagged answer bold, detail only when present |
| tests / fixtures naming an old id (~40 files, `grep -rnlE "'(ccr-|swop-|spare-key|cce-checklist)" src e2e`) | modify | ported to the new forms |

---

### Task 1: Replace the registry; recognise old vouchers

**Files:**
- Modify: `src/lib/vehicleVouchers/types.ts`; rewrite `src/lib/vehicleVouchers/registry.ts`, `registry.test.ts`
- Create: `src/app/m/(app)/voucher-forms/_components/OldFormNotice.tsx`
- Modify: `_components/formHelpers.ts` (`findVoucherTemplate`), `VoucherFormRow.tsx`, `voucherList.ts`, `detail/page.tsx`, `TemplatePicker.tsx`; `src/app/api/mobile/voucher-forms/route.ts` and the `[id]` PATCH / sign / generate / send / prefill / conditions handlers; `src/server/vehicleVoucherForms/voucherRows.ts`; `src/server/damageBilling/inputs.ts` (template lookup only)
- Modify: every test and fixture that names an old id
- Test: `registry.test.ts`, `_components/OldFormNotice.test.tsx`, `src/app/api/mobile/voucher-forms/route.test.ts`, the `[id]` route tests

**Interfaces:**
- Produces (`types.ts`):
  - `VoucherTypeId` = the six ids; `VOUCHER_TYPE_IDS` in the order of Global Constraints.
  - `RETIRED_VOUCHER_TYPES: readonly string[]` = the nine removed ids.
  - `VoucherCategory = 'RENTAL' | 'EXCHANGE'`.
  - `VoucherField` gains `flagged?: readonly string[]`, `detailOn?: 'flagged'`, `ok?: string | null`.
  - `VoucherSection` gains `group?: string`, `subtitle?: string`, `screenAcknowledgement?: { title: string; body: string }`.
  - `VoucherTemplate` gains `legs: 'sequential' | 'independent'` (required), `screenFootnotes: string[]` (required).
  - `VehicleVoucherForm.voucherType: string` (a stored row may hold a removed id).
- Produces (`registry.ts`): `VOUCHER_TEMPLATES` (six); `findVoucherTemplate(id: string): VoucherTemplate | null`; `getVoucherTemplate(id: string): VoucherTemplate` (throws on unknown — call only after `findVoucherTemplate`); `isRetiredVoucherType(id: string): boolean`; exported `OPEN_ACK`, `CLOSE_ACK`, `SWOP_ACK`, `RENTAL_FOOTNOTES`, `FOOTNOTE_FAIR_WEAR`; `withDamageBillingFields`, `voucherFieldValueKey`, `WARNING_LIGHTS_FIELD_KEY`, `WARNING_LIGHTS_ON` unchanged in behaviour.
- Produces: server error code `FORM_RETIRED` (HTTP 409, message "This voucher was started on an old form and can't be continued. Start a new one.") and `CONDITION_REQUIRED` (HTTP 409, message "Voucher forms need vehicle condition to be switched on.").

- [ ] **Step 1: Write the failing registry tests** (replace the old-template assertions in `registry.test.ts`)

```ts
import { describe, it, expect } from 'vitest';
import {
  CLOSE_ACK, FOOTNOTE_FAIR_WEAR, OPEN_ACK, RENTAL_FOOTNOTES, SWOP_ACK,
  VOUCHER_TEMPLATES, findVoucherTemplate, getVoucherTemplate, isRetiredVoucherType,
} from './registry';
import { RETIRED_VOUCHER_TYPES, VOUCHER_TYPE_IDS } from './types';

const keys = (id: string, section: string) =>
  getVoucherTemplate(id).sections.find((s) => s.key === section)!.fields.map((f) => f.key);

describe('registry', () => {
  it('holds exactly the six forms', () => {
    expect(VOUCHER_TEMPLATES.map((t) => t.id)).toEqual([
      'rental-st-passenger', 'rental-st-commercial', 'rental-lt-passenger',
      'rental-lt-commercial', 'exchange-passenger', 'exchange-commercial',
    ]);
    expect(VOUCHER_TYPE_IDS).toEqual(VOUCHER_TEMPLATES.map((t) => t.id));
  });

  it('knows the nine removed ids as old forms and never resolves them', () => {
    expect(RETIRED_VOUCHER_TYPES).toHaveLength(9);
    for (const id of RETIRED_VOUCHER_TYPES) {
      expect(isRetiredVoucherType(id)).toBe(true);
      expect(findVoucherTemplate(id)).toBeNull();
    }
    expect(isRetiredVoucherType('rental-st-passenger')).toBe(false);
    expect(findVoucherTemplate('nonsense')).toBeNull();
    expect(() => getVoucherTemplate('swop-passenger')).toThrow();
  });

  it('rental: details, open, close with the condition specs and one hirer signature per stage', () => {
    const t = getVoucherTemplate('rental-st-passenger');
    expect(t).toMatchObject({ legs: 'sequential', category: 'RENTAL', vehicleClass: 'PASSENGER',
      title: 'Short-Term Rental Voucher — Passenger Vehicle', shortTitle: 'ST Rental · Passenger' });
    expect(t.sections.map((s) => s.key)).toEqual(['details', 'open', 'close']);
    expect(keys('rental-st-passenger', 'details')).toEqual(['hirer', 'agreementNo', 'makeModel', 'vehicleRegNo']);
    expect(t.sections[1].condition).toEqual({ role: 'CHECK_OUT', vehicle: 'PRIMARY' });
    expect(t.sections[2].condition).toEqual({ role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' });
    expect(t.sections.map((s) => s.signatures.map((x) => [x.key, x.signer, x.required]))).toEqual([
      [], [['open-hirer', 'CUSTOMER', true]], [['close-hirer', 'CUSTOMER', true]],
    ]);
    expect([t.sections[1].subtitle, t.sections[2].subtitle]).toEqual(['Car handed to hirer', 'Car returned by hirer']);
  });

  it('short-term stage fields, in order; commercial has the same rows', () => {
    expect(keys('rental-st-passenger', 'open')).toEqual([
      'date', 'time',
      'remoteKeySet', 'digitalCard', 'spareTyre', 'carJackTools', 'breakdownSign', 'mirror',
      'floorMats', 'cleanliness', 'cam', 'sd', 'aircon', 'seat',
      'exteriorRemarks', 'interiorRemarks', 'ack', 'staff',
    ]);
    expect(keys('rental-st-commercial', 'close')).toEqual(keys('rental-st-passenger', 'open'));
  });

  it('long-term stage has 16 exterior and 18 interior rows', () => {
    const k = keys('rental-lt-commercial', 'open');
    expect(k.slice(2, 18)).toEqual([
      'remoteKeySet', 'lamps', 'wiper', 'spareTyre', 'carJackTools', 'breakdownSign', 'door', 'smell',
      'cleanliness', 'media', 'cam', 'mirror', 'wcap', 'mud', 'fsens', 'rsens',
    ]);
    expect(k.slice(18, 36)).toEqual([
      'floorMats', 'dash', 'gear', 'trim', 'visor', 'rvm', 'belt', 'rcam', 'board', 'aircon', 'lever',
      'glove', 'sd', 'seat', 'steer', 'corr', 'lpanel', 'rpanel',
    ]);
    expect(k.slice(36)).toEqual(['exteriorRemarks', 'interiorRemarks', 'ack', 'staff']);
    expect(keys('rental-lt-passenger', 'open')).toEqual(k);
  });

  it('rows carry their choices, flagged choices, detail prompt and All-OK answer', () => {
    const open = getVoucherTemplate('rental-lt-passenger').sections[1];
    const f = (key: string) => open.fields.find((x) => x.key === key)!;
    expect(f('remoteKeySet')).toMatchObject({ label: 'Remote / key set', kind: 'select', options: ['Qty 1', 'Qty 2', 'Missing'], flagged: ['Missing'], ok: null, required: true });
    expect(f('carJackTools')).toMatchObject({ label: 'Jack, wrench & tools', kind: 'selectDetail', options: ['Yes', 'No'], flagged: ['No'], detailLabel: 'Missing pieces', detailOn: 'flagged', ok: 'Yes' });
    expect(f('smell')).toMatchObject({ options: ['None', 'Yes'], flagged: ['Yes'], ok: 'None' });
    expect(f('fsens')).toMatchObject({ options: ['Yes', 'No', 'Faulty'], flagged: ['Faulty'], ok: null });
    expect(f('rcam')).toMatchObject({ options: ['OK', 'Broken', 'Missing', 'N/A'], flagged: ['Broken', 'Missing'], ok: 'OK' });
    expect(f('cam')).toMatchObject({ options: ['Front', 'Front & rear', 'None'], flagged: ['None'], ok: null });
    expect(f('cleanliness')).toMatchObject({ label: 'Clean', options: ['Yes', 'No'], flagged: ['No'] });
    expect(f('date')).toMatchObject({ label: 'Date out', kind: 'date', required: true });
    expect(f('date').prefill).toBeUndefined();
    expect(f('exteriorRemarks').required).toBeFalsy();
    expect(f('ack')).toMatchObject({ kind: 'checkbox', required: true, label: 'Vehicle examined and in good condition' });
    expect(f('staff')).toMatchObject({ label: 'Checked out by', prefill: 'ccrName', required: true });
    expect(getVoucherTemplate('rental-st-passenger').sections[1].fields.find((x) => x.key === 'mirror')!.label).toBe('Side mirror folding');
    expect(f('mirror').label).toBe('Side mirror condition');
  });

  it('no template carries a reading field', () => {
    for (const t of VOUCHER_TEMPLATES) for (const s of t.sections) {
      expect(s.fields.filter((x) => x.kind === 'fuel' || x.kind === 'ev' || /mileage/i.test(x.key))).toEqual([]);
    }
  });

  it('exchange: four independent signed stages in two groups', () => {
    const t = getVoucherTemplate('exchange-commercial');
    expect(t).toMatchObject({ legs: 'independent', category: 'EXCHANGE', vehicleClass: 'COMMERCIAL',
      title: 'Vehicle Exchange Form — Commercial Vehicle', shortTitle: 'Exchange · Commercial' });
    expect(t.sections.map((s) => [s.key, s.group ?? null, s.condition ?? null])).toEqual([
      ['details', null, null],
      ['cust-in', 'Form 1 · Customer vehicle', { role: 'CHECK_IN', vehicle: 'PRIMARY' }],
      ['cust-out', null, { role: 'CHECK_OUT', vehicle: 'PRIMARY' }],
      ['repl-out', 'Form 2 · Replacement vehicle', { role: 'CHECK_OUT', vehicle: 'REPLACEMENT' }],
      ['repl-in', null, { role: 'CHECK_IN', vehicle: 'REPLACEMENT', baselineFrom: 'repl-out' }],
    ]);
    expect(keys('exchange-commercial', 'details')).toEqual(['companyName', 'agreementNo', 'jobCard', 'driverContact', 'address']);
    expect(keys('exchange-commercial', 'cust-in')).toEqual(['model', 'regNo', 'date', 'time', 'cashcard', 'items', 'remarks', 'ack', 'staff']);
    expect(keys('exchange-commercial', 'cust-out')).toEqual(['date', 'time', 'items', 'remarks', 'ack', 'staff']);
    expect(keys('exchange-commercial', 'repl-out')).toEqual(keys('exchange-commercial', 'cust-in'));
    expect(keys('exchange-commercial', 'repl-in')).toEqual(keys('exchange-commercial', 'cust-out'));
    expect(t.sections.slice(1).map((s) => s.signatures.map((x) => x.key))).toEqual([
      ['cust-in-customer'], ['cust-out-customer'], ['repl-out-customer'], ['repl-in-customer'],
    ]);
    expect(t.sections.slice(1).map((s) => [s.title, s.subtitle])).toEqual([
      ['Check-in', 'Customer’s car arrives for service'], ['Check-out', 'Car returned to customer'],
      ['Check-out', 'Replacement handed to customer'], ['Check-in', 'Replacement returned'],
    ]);
  });

  it('prints the full legal text and shows the short wording on screen', () => {
    const rental = getVoucherTemplate('rental-st-passenger');
    expect([rental.sections[1].acknowledgement, rental.sections[2].acknowledgement]).toEqual([OPEN_ACK, CLOSE_ACK]);
    expect(rental.footnotes).toEqual(RENTAL_FOOTNOTES);
    expect(rental.sections[1].screenAcknowledgement).toEqual({
      title: 'Vehicle examined and in good condition',
      body: 'Accessories as listed above. Used with the rental agreement terms and conditions.',
    });
    expect(rental.sections[2].screenAcknowledgement).toEqual({
      title: 'Vehicle returned as recorded',
      body: 'A final inspection is done at our Service Centre. We will inform the hirer of any additional damage.',
    });
    expect(rental.screenFootnotes).toEqual([
      '$25 + GST surcharge, plus top-up cost, if fuel is lower than at open or EV is under 80%. Top up with premium fuel.',
      'Hirer pays any parking charges incurred.',
    ]);
    const exchange = getVoucherTemplate('exchange-passenger');
    expect(exchange.sections.slice(1).every((s) => s.acknowledgement === SWOP_ACK)).toBe(true);
    expect(exchange.footnotes).toEqual([...RENTAL_FOOTNOTES, FOOTNOTE_FAIR_WEAR]);
    expect(exchange.sections[1].screenAcknowledgement?.title).toBe('Condition checked, belongings removed');
    expect(exchange.screenFootnotes.at(-1)).toBe('No charge for fair wear and tear.');
  });
});
```

Before deleting anything, add one guard test that pins the legal text so the rewrite cannot alter it — run it against the **current** file first so the snapshot is written from the untouched strings:

```ts
it('legal paragraphs are unchanged', () => {
  expect({ OPEN_ACK, CLOSE_ACK, SWOP_ACK, RENTAL_FOOTNOTES, FOOTNOTE_FAIR_WEAR }).toMatchSnapshot();
});
```

(Export the five constants from the current `registry.ts` first, run only this test → PASS and snapshot written, then proceed.)

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/lib/vehicleVouchers/registry.test.ts` → the new tests FAIL (ids unknown); the legal snapshot PASSES.

- [ ] **Step 3: Rewrite `types.ts` and `registry.ts`**

Values the tests do not pin:
- `details` (rental): `hirer` "Hirer" (prefill `hirerName`, required), `agreementNo` "Agreement no." (prefill `agreementNo`), `makeModel` "Make / model" (prefill `vehicleModel`, required), `vehicleRegNo` "Vehicle reg no." (prefill `vehicleNumber`, required). `details` (exchange): `companyName` "Company" (prefill `company`, required), `agreementNo`, `jobCard` "Job card" (prefill `jobCard`), `driverContact` "Driver / contact" (prefill `contactNumber`), `address` (prefill `address`).
- `date` / `time`: "Date out" / "Time out" on check-out stages, "Date in" / "Time in" on check-in stages; `required`, `half`, no `prefill`.
- `staff`: "Checked out by" / "Checked in by" per stage. `ack` label = the stage's `screenAcknowledgement.title`.
- Hirer slot label "Hirer / On behalf of the Hirer"; exchange slot label "Customer signature".
- Exchange `cashcard`: `sel` `['Y', 'N']`, required, `ok: null`; `items` "Other belongings" on the first stage of each vehicle, "Belongings" on the second; `model` / `regNo` prefill `vehicleModel` / `vehicleNumber`, `regNo` required; `remarks` textarea.
- Every checklist row `required: true`; `ok` = first choice except `ok: null` on `remoteKeySet`, `cam`, `fsens`, `rsens`.
- Exchange `screenAcknowledgement.body`: "Fuel/EV used during maintenance is at the hirer’s expense. Goldbell is not liable for items left in the vehicle." (use `TENANT.tradingName` for "Goldbell" as `SWOP_ACK` does). Exchange `screenFootnotes` = the two rental lines + "No charge for fair wear and tear."
- Delete the old template builders, the `qty` / `fuel` / `ev` field builders if unused afterwards, and the old option-scale constants. Keep `withDamageBillingFields` (it appends the warning-lights question to `close`).
- If `registry.ts` would exceed ~400 lines, put the four row lists in `src/lib/vehicleVouchers/rows.ts`.

- [ ] **Step 4: Old vouchers — failing tests**

- `OldFormNotice.test.tsx`: draft → shows "This voucher was started on an old form and can't be continued. Start a new one." and a link to `/m/voucher-forms`; signed with `pdfUrl` → shows "Issued on an old form" and an "Open PDF" button, no notice about continuing.
- `voucherList` / `VoucherFormRow`: a row with `voucherType: 'swop-passenger'` renders the label "Old form" (a `StatusBadge`, neutral tone) and does not throw; title falls back to "Vehicle Exchange Form (old)" for `swop-*`, "Rental Voucher (old)" for `ccr-*`, "Voucher (old)" otherwise.
- `route.test.ts` (create): `voucherType: 'swop-passenger'` → 400 unknown type (as any unknown id); a valid new id with vehicle condition off → 409 `CONDITION_REQUIRED`, nothing inserted; on → created.
- `[id]` handlers, each with a stored row of type `ccr-st-rental-commercial`: PATCH, sign, generate → 409 `FORM_RETIRED`, no write; GET → 200 with the row; the PDF route for a signed old row → serves the stored file as today.
- Picker: with `conditionEnabled` mocked off → shows "Voucher forms need vehicle condition to be switched on." and no cards; on → six cards under two headings.

- [ ] **Step 5: Implement old-voucher handling and the switch-over**

- Every place that resolved a template from a stored row must use `findVoucherTemplate` and branch on `null` (`formHelpers.findVoucherTemplate` becomes a re-export). Find them: `grep -rn "getVoucherTemplate\|findVoucherTemplate\|findTemplate" src --include='*.ts' --include='*.tsx'`.
- `detail/page.tsx`: `template === null` → render `OldFormNotice` instead of the editor.
- Damage billing and the condition routes: a voucher whose template is `null` is not assessable / has no condition sections; no throw.
- `TemplatePicker`: `CATEGORY_ORDER` = `RENTAL`, `EXCHANGE`.

- [ ] **Step 6: Port the dependants until the tree is green**

Replace old ids in tests and fixtures: rental tests → `rental-lt-passenger` (or `rental-st-passenger` where the fixture is short-term); SWOP tests → `exchange-passenger`. Old field keys in fixtures map: `open.hirer` / `open.agreementNo` / `open.makeModel` / `open.vehicleRegNo` → `details.*`; `open.mileageOut`, `fuelLevelOut`, `evLevelOut` and the `close.*In` equivalents → delete (readings are condition data); `YES` / `NO` answers → the new choices; SWOP `header.*` → `details.*`, `customer-vehicle` → `cust-in`, `replacement-vehicle` → `repl-out`, slots `cust-veh-signature` → `cust-in-customer`, `repl-veh-signature` → `repl-out-customer`. A test that exercised the `CHECKLIST` condition role through a CCE template builds a small inline template for that purpose (the engine keeps the role). Tests that only asserted an old template's shape are deleted with it. Tests of behaviour changed by Tasks 2–7 (stage order for exchange, progress counting, All OK, billing answers, PDF text) are ported to today's behaviour **only as far as needed to pass**; those tasks rewrite them.

- [ ] **Step 7: Run to verify pass**

Run: `npx tsc --noEmit` → exit 0. `npm test` → all pass; legal-paragraph snapshot unchanged. `npm run lint` → clean.

- [ ] **Step 8: Commit (only when asked)**

```bash
git add -A src e2e
git commit -m "feat(vouchers)!: six new rental and exchange forms replace the nine old templates"
```

---

### Task 2: Stage model and locks

**Files:**
- Modify: `src/lib/vehicleVouchers/sectionLocks.ts`; `_components/voucherLegs.ts`, `formHelpers.ts`, `voucherWorkflow.ts`; every caller of `completedSignatureSections` that computes locks (`grep -rn completedSignatureSections src`)
- Test: extend `sectionLocks.test.ts`, `voucherLegs.test.ts`, `formHelpers.test.ts`, `voucherWorkflow.test.ts`, `src/server/vehicleVoucherForms/lockedWrites.test.ts`

**Interfaces:**
- Consumes: `VoucherTemplate.legs` (Task 1).
- Produces: `lockedSectionsFor(template: VoucherTemplate, signatures: readonly VoucherSignature[]): string[]` — `completedSignatureSections(...)` plus, when at least one section is completed, every section with no signature slots (`details`).
- Changed behaviour (signatures unchanged): `activeSectionKey`, `sectionStage`, `visibleSignatureSlots`, `voucherWorkflow`, `missingSignatures` read `template.legs`; all `category` checks in them are removed.

- [ ] **Step 1: Write the failing tests**

```ts
const sig = (slotKey: string) => ({ slotKey, name: 'x', url: '/uploads/x.png', signedAt: '2026-11-16T09:00:00' });

// sectionLocks.test.ts
it('details locks with the first signed stage', () => {
  const t = getVoucherTemplate('rental-st-passenger');
  expect(lockedSectionsFor(t, [])).toEqual([]);
  expect(lockedSectionsFor(t, [sig('open-hirer')]).sort()).toEqual(['details', 'open']);
});
it('exchange stages lock independently, in any order', () => {
  const t = getVoucherTemplate('exchange-passenger');
  expect(lockedSectionsFor(t, [sig('repl-out-customer')]).sort()).toEqual(['details', 'repl-out']);
  expect(lockedSectionsFor(t, [sig('repl-out-customer'), sig('cust-in-customer')]).sort()).toEqual(['cust-in', 'details', 'repl-out']);
});

// voucherLegs.test.ts
it('rental: details plain, open active, close upcoming, then close active', () => {
  const t = getVoucherTemplate('rental-lt-passenger');
  const stage = (key: string, s: VoucherSignature[]) => sectionStage(t.sections.find((x) => x.key === key)!, t, s);
  expect([stage('details', []), stage('open', []), stage('close', [])]).toEqual(['plain', 'active', 'upcoming']);
  expect([stage('open', [sig('open-hirer')]), stage('close', [sig('open-hirer')])]).toEqual(['done', 'active']);
  expect(activeSectionKey(t, [])).toBe('open');
});
it('exchange: no stage is ever upcoming', () => {
  const t = getVoucherTemplate('exchange-passenger');
  const stages = (s: VoucherSignature[]) => t.sections.map((x) => sectionStage(x, t, s));
  expect(stages([])).toEqual(['plain', 'active', 'active', 'active', 'active']);
  expect(stages([sig('repl-out-customer')])).toEqual(['plain', 'active', 'active', 'done', 'active']);
  expect(activeSectionKey(t, [])).toBeNull();
});

// formHelpers.test.ts
it('exchange shows the slot of every stage', () => {
  const t = getVoucherTemplate('exchange-passenger');
  expect(visibleSignatureSlots(t, [sig('cust-in-customer')]).map((e) => e.slot.key))
    .toEqual(['cust-in-customer', 'cust-out-customer', 'repl-out-customer', 'repl-in-customer']);
});
it('rental shows only the active stage slot until it is signed', () => {
  const t = getVoucherTemplate('rental-st-passenger');
  expect(visibleSignatureSlots(t, []).map((e) => e.slot.key)).toEqual(['open-hirer']);
  expect(visibleSignatureSlots(t, [sig('open-hirer')]).map((e) => e.slot.key)).toEqual(['open-hirer', 'close-hirer']);
});

// voucherWorkflow.test.ts
it('one sign step per stage', () => {
  const steps = (id: string) => voucherWorkflow(getVoucherTemplate(id), [], {}, false).steps.map((s) => s.id);
  expect(steps('exchange-passenger')).toEqual(['details', 'sign-cust-in', 'sign-cust-out', 'sign-repl-out', 'sign-repl-in', 'issue']);
  expect(steps('rental-st-passenger')).toEqual(['details', 'sign-open', 'sign-close', 'issue']);
});
it('names each missing signature with its stage', () => {
  expect(missingSignatures(getVoucherTemplate('exchange-passenger'), [sig('cust-in-customer')])).toHaveLength(3);
});
```

`lockedWrites.test.ts` (use the file's fixtures): on a `rental-st-passenger` voucher with `open-hirer` signed, a PATCH changing `details.hirer` is refused with `SECTION_LOCKED_CODE`; the same PATCH with `details.hirer` unchanged and `close.date` set succeeds and keeps `details.*`. On an `exchange-passenger` voucher with only `repl-out-customer` signed, a PATCH to `cust-in.items` succeeds and one to `repl-out.items` is refused.

- [ ] **Step 2: Run to verify failure** — `npx vitest run src/lib/vehicleVouchers "src/app/m/(app)/voucher-forms" src/server/vehicleVoucherForms` → new tests FAIL.

- [ ] **Step 3: Implement**

- `sectionStage`: `'plain'` for a section with no signature slots; `'done'` when all its slots are signed; `independent` otherwise `'active'`; `sequential` → `'active'` for the first unsigned signing section, `'upcoming'` for later ones.
- `activeSectionKey`: first unsigned signing section for `sequential`; `null` for `independent`.
- `visibleSignatureSlots`: `independent` → all slots; `sequential` → the active stage's slots plus already-signed ones.
- `signatureLegs`: one step per signing section, always.
- Lock computation (the sign handler that writes `section_locks`, `lockedWrites.ts`, `detail/page.tsx`) uses `lockedSectionsFor`.

- [ ] **Step 4: Run to verify pass** — same command → PASS; `npx tsc --noEmit` clean.

- [ ] **Step 5: Commit (only when asked)**

```bash
git add src/lib/vehicleVouchers src/server/vehicleVoucherForms "src/app/m/(app)/voucher-forms"
git commit -m "feat(vouchers): legs from the template; details locks with the first signed stage"
```

---

### Task 3: Row answers — flagged choices, detail, hints, progress, gate

**Files:**
- Create: `src/lib/vehicleVouchers/stages.ts`, `_components/stageGate.ts`
- Modify: `_components/voucherFieldKinds.tsx`, `VoucherFieldInput.tsx`, `voucherLegs.ts` (`okAnswer`, `allOkPatch`), `formHelpers.ts` (`sectionProgress`)
- Test: `src/lib/vehicleVouchers/stages.test.ts`, `_components/stageGate.test.ts`, `_components/voucherFieldKinds.test.tsx`; extend `voucherLegs.test.ts`, `formHelpers.test.ts`

**Interfaces:**
- Produces (`stages.ts`):
  - `fieldIsFlagged(field: VoucherField, value: VoucherFieldValue | undefined): boolean`
  - `detailVisible(field: VoucherField, value: VoucherFieldValue | undefined): boolean` — `kind === 'selectDetail'` and (`detailOn !== 'flagged'` or `fieldIsFlagged`)
  - `requiredBlanks(section: VoucherSection, data: VoucherFormData): VoucherField[]` — required fields whose value is null / '' / `false`
  - `earlierAnswer(template, section, field, data): { text: string; flagged: boolean } | null` — when `section.condition?.baselineFrom` names a section holding the same field key, both answers are non-blank and differ: `{ text: 'At open: <earlier>', flagged: fieldIsFlagged(field, current) }`
- Produces (`stageGate.ts`): `stageGate(template: VoucherTemplate, sectionKey: string, data: VoucherFormData): string | null` — `null` when nothing required is blank; else `"<n> answers still needed in <title>: <first three labels>…"` ("1 answer" singular; no ellipsis when three or fewer).
- Changed: `okAnswer(field: VoucherField): string | null` = `field.ok ?? null`. `allOkPatch` fills blank `select` / `selectDetail` fields whose `ok` is a string (drop the "at least three" rule's dependence on option names; keep "null when fewer than three fields qualify"). `sectionProgress(section, data)` counts **required** fields only.

- [ ] **Step 1: Write the failing tests**

```ts
// stages.test.ts
const t = getVoucherTemplate('rental-lt-passenger');
const [, open, close] = t.sections;
const f = (key: string) => close.fields.find((x) => x.key === key)!;

it('flags only the listed choices', () => {
  expect(fieldIsFlagged(f('carJackTools'), 'No')).toBe(true);
  expect(fieldIsFlagged(f('carJackTools'), 'Yes')).toBe(false);
  expect(fieldIsFlagged(f('rcam'), 'N/A')).toBe(false);
  expect(fieldIsFlagged(f('carJackTools'), undefined)).toBe(false);
});
it('shows the detail blank only on a flagged choice', () => {
  expect(detailVisible(f('carJackTools'), 'Yes')).toBe(false);
  expect(detailVisible(f('carJackTools'), 'No')).toBe(true);
  expect(detailVisible(f('rcam'), 'Broken')).toBe(false); // plain select
});
it('lists required blanks; remarks are never among them', () => {
  const blanks = requiredBlanks(open, { 'open.date': '2026-11-16', 'open.ack': false }).map((x) => x.key);
  expect(blanks).toEqual(expect.arrayContaining(['time', 'ack', 'staff', 'remoteKeySet']));
  expect(blanks).not.toContain('date');
  expect(blanks).not.toContain('exteriorRemarks');
  expect(requiredBlanks(open, {})).toHaveLength(38);
});
it('says what was recorded at open when the close answer differs', () => {
  expect(earlierAnswer(t, close, f('carJackTools'), { 'open.carJackTools': 'Yes', 'close.carJackTools': 'No' })).toEqual({ text: 'At open: Yes', flagged: true });
  expect(earlierAnswer(t, close, f('remoteKeySet'), { 'open.remoteKeySet': 'Qty 2', 'close.remoteKeySet': 'Qty 1' })).toEqual({ text: 'At open: Qty 2', flagged: false });
  expect(earlierAnswer(t, close, f('carJackTools'), { 'open.carJackTools': 'Yes', 'close.carJackTools': 'Yes' })).toBeNull();
  expect(earlierAnswer(t, close, f('carJackTools'), { 'close.carJackTools': 'No' })).toBeNull();
  expect(earlierAnswer(t, open, open.fields[2], { 'open.remoteKeySet': 'Qty 1' })).toBeNull();
});

// voucherLegs.test.ts
it('All OK fills the good choice and skips rows the CCR must choose', () => {
  const patch = allOkPatch(open, { 'open.spareTyre': 'No' })!;
  expect(patch).toMatchObject({ 'open.carJackTools': 'Yes', 'open.smell': 'None', 'open.floorMats': 'All', 'open.rcam': 'OK' });
  for (const k of ['open.remoteKeySet', 'open.cam', 'open.fsens', 'open.rsens', 'open.ack', 'open.spareTyre', 'open.date']) {
    expect(patch).not.toHaveProperty(k);
  }
});
it('All OK is not offered on a stage with no checklist', () => {
  expect(allOkPatch(getVoucherTemplate('exchange-passenger').sections[1], {})).toBeNull();
});

// formHelpers.test.ts
it('progress counts required fields only', () => {
  expect(sectionProgress(open, { 'open.date': '2026-11-16', 'open.exteriorRemarks': 'x' })).toEqual({ filled: 1, total: 38, complete: false });
});

// stageGate.test.ts
it('names what is missing', () => {
  expect(stageGate(t, 'open', {})).toBe('38 answers still needed in Open rental: Date out, Time out, Remote / key set…');
});
it('passes with every required field answered, flagged choices and blank details included', () => {
  const data = Object.fromEntries(open.fields.filter((x) => x.required).map((x) => [`open.${x.key}`, x.kind === 'checkbox' ? true : x.options?.at(-1) ?? 'x']));
  expect(stageGate(t, 'open', data)).toBeNull();
});
it('uses the singular for one', () => {
  const data = Object.fromEntries(open.fields.filter((x) => x.required && x.key !== 'staff').map((x) => [`open.${x.key}`, x.kind === 'checkbox' ? true : x.options?.[0] ?? 'x']));
  expect(stageGate(t, 'open', data)).toBe('1 answer still needed in Open rental: Checked out by');
});
```

`voucherFieldKinds.test.tsx`: `SelectField` for `carJackTools` with value `No` → the `No` chip has `data-flagged="true"` and the "Missing pieces" input is present; with value `Yes` → no input in the DOM and no chip has `data-flagged`.

- [ ] **Step 2: Run to verify failure** — `npx vitest run src/lib/vehicleVouchers "src/app/m/(app)/voucher-forms"` → new tests FAIL.

- [ ] **Step 3: Implement**

- Flagged chip: selected + flagged → danger tone (`--color-danger` border, the status danger background / foreground tokens in `globals.css`) and `data-flagged="true"`; selected + not flagged → existing `CHIP_ON`.
- Detail input rendered only when `detailVisible`. A hidden detail's stored value is left as is.
- `VoucherFieldInput` takes an optional `hint?: { text: string; flagged: boolean }`, rendered under the label (`text-mobile-label`; danger tone when flagged, neutral otherwise).

- [ ] **Step 4: Run to verify pass** — same command → PASS.

- [ ] **Step 5: Commit (only when asked)**

```bash
git add src/lib/vehicleVouchers "src/app/m/(app)/voucher-forms"
git commit -m "feat(vouchers): flagged answers, detail on problem, open-vs-close hint and stage gate"
```

---

### Task 4: Stage card and sign wiring

**Files:**
- Modify: `_components/VoucherSectionCard.tsx`, `detail/page.tsx`, `_components/VoucherSignatures.tsx` (read it first), the sign route handler under `src/app/api/mobile/voucher-forms/[id]/`
- Test: `_components/VoucherSectionCard.test.tsx`, the sign route's test file

**Interfaces:**
- Consumes: `stageGate`, `earlierAnswer`, `requiredBlanks`, `sectionProgress` (Task 3); `lockedSectionsFor` (Task 2).
- Produces: `VoucherSectionCard` gains prop `template: VoucherTemplate`. Server error code `STAGE_INCOMPLETE` (HTTP 409) from the sign route, message = the `stageGate` text.

- [ ] **Step 1: Write the failing tests**

Component, `open` section of `rental-st-passenger`:
- empty data → header shows `16 to go` (equal to `requiredBlanks(section, {}).length`); all required answered → `Complete`;
- a `Now` button is present; clicking it calls `onChangeMany` with `open.date` matching `/^\d{4}-\d{2}-\d{2}$/` and `open.time` matching `/^\d{2}:\d{2}$/`; no `Now` button when the section is read-only or is `details`;
- title "Open rental" with subtitle "Car handed to hirer";
- the short acknowledgement title and body are shown; the `OPEN_ACK` paragraph is not in the DOM;
- `close` section with `open.carJackTools = Yes`, `close.carJackTools = No` → `At open: Yes` is shown, and the "Missing pieces" box is present;
- exchange `cust-in` → heading `Form 1 · Customer vehicle` rendered above the card; `cust-out` → no heading; `repl-out` → `Form 2 · Replacement vehicle`.

Sign route: signing `open-hirer` on a rental whose `open.time` is blank → 409 `STAGE_INCOMPLETE` with the gate message, no signature stored; with every required `open.*` answered → signed, and `section_locks` contains `open` and `details`; signing `repl-out-customer` first on an exchange → allowed, locks `repl-out` and `details` only.

- [ ] **Step 2: Run to verify failure** — `npx vitest run "src/app/m/(app)/voucher-forms" src/app/api/mobile/voucher-forms` → new tests FAIL.

- [ ] **Step 3: Implement**

- "Now": shown when the section has both a `date` and a `time` field and is editable; uses the clock helper behind the `dateToday` / `timeNow` prefill in `formHelpers.ts`.
- Counter: `${n} to go` / `Complete` in the existing progress slot of `SectionHead` (plus the condition card's `extraProgress`, as today).
- Acknowledgement on screen: `section.screenAcknowledgement`; footnotes on screen: `template.screenFootnotes`.
- Detail page: pass `template` and the per-field `hint` to each card; run `stageGate(template, sectionKey, data)` before the signature pad opens for a slot (beside the existing `voucherFieldGate` / `runBeforeSign`) and show its message with the existing gate UI.
- Sign handler: after the existing walk-around gate, `requiredBlanks` on the slot's section against the stored form data merged with any data in the request; non-empty → 409 `STAGE_INCOMPLETE`.

- [ ] **Step 4: Run to verify pass** — same command → PASS; `npx tsc --noEmit`, `npm run lint` clean.

- [ ] **Step 5: Commit (only when asked)**

```bash
git add "src/app/m/(app)/voucher-forms" src/app/api/mobile/voucher-forms
git commit -m "feat(vouchers): stage card — counter, Now, short terms, grouped exchange stages; server stage gate"
```

---

### Task 5: Condition engine touch points

**Files:**
- Modify: `src/lib/damageBilling/walkaround.ts`, `src/server/vehicleVoucherForms/walkaroundGate.ts`, `_components/condition/SectionCondition.tsx`, `src/server/vehicleCondition/prefill.ts`, `_components/condition/ComparePanel.tsx` or `readingsModel.ts` (read both first)
- Create: `_components/condition/StageDriven.tsx`, `_components/condition/drivenLine.ts`
- Test: extend the `walkaround` test, `walkaroundGate.test.ts`, `prefill.test.ts`; create `_components/condition/drivenLine.test.ts`

**Interfaces:**
- Changed: `walkaroundRequired(spec: Pick<SectionConditionSpec, 'role' | 'baselineFrom'>, sectionKey: string): boolean` — `role === 'CHECK_IN' && Boolean(baselineFrom) && sectionKey === 'close'`. Update both callers.
- Produces (`prefill.ts`): `platesBySection(template: VoucherTemplate, typed: ReadonlyMap<string, string>): Record<string, string | null>` for every section that has a `condition`: its own typed plate; else the plate typed in another section of the same `condition.vehicle`; else, for `PRIMARY`, the plate typed in a section without a `condition` (`details`); else `null`. The route uses it in place of the inline lookups.
- Produces: `drivenLine(earlierKm: number | null, laterKm: number | null, label: string): { text: string; warn: boolean } | null`. `StageDriven` renders it on `cust-out` from the voucher's condition data (odometer of `cust-in` and `cust-out`), label "Driven during service".

- [ ] **Step 1: Write the failing tests**

```ts
it.each([
  [{ role: 'CHECK_IN', baselineFrom: 'open' }, 'close', true],
  [{ role: 'CHECK_IN', baselineFrom: 'repl-out' }, 'repl-in', false],
  [{ role: 'CHECK_IN' }, 'cust-in', false],
  [{ role: 'CHECK_OUT' }, 'open', false],
] as const)('walkaroundRequired(%j, %s) = %s', (spec, key, want) => expect(walkaroundRequired(spec, key)).toBe(want));

it('rental: the plate typed in details serves open and close', () => {
  const t = getVoucherTemplate('rental-st-passenger');
  expect(platesBySection(t, typedPlatesFor(t, { 'details.vehicleRegNo': ' SGX1234A ' }))).toEqual({ open: 'SGX1234A', close: 'SGX1234A' });
});
it('exchange: each vehicle keeps its own plate across its two stages', () => {
  const t = getVoucherTemplate('exchange-passenger');
  expect(platesBySection(t, typedPlatesFor(t, { 'cust-in.regNo': 'SAA1A', 'repl-out.regNo': 'SBB2B' })))
    .toEqual({ 'cust-in': 'SAA1A', 'cust-out': 'SAA1A', 'repl-out': 'SBB2B', 'repl-in': 'SBB2B' });
});
it('exchange: no replacement plate typed yet → null, never the customer plate', () => {
  const t = getVoucherTemplate('exchange-passenger');
  expect(platesBySection(t, typedPlatesFor(t, { 'cust-in.regNo': 'SAA1A' }))).toMatchObject({ 'repl-out': null, 'repl-in': null });
});

it('formats km driven', () => expect(drivenLine(10000, 11234, 'Driven during service')).toEqual({ text: 'Driven during service: 1,234 km', warn: false }));
it('warns when the later reading is lower', () => expect(drivenLine(11234, 10000, 'x')).toEqual({ text: 'Mileage is lower than at the earlier stage. Please re-check.', warn: true }));
it('says nothing until both readings exist', () => expect(drivenLine(null, 5, 'x')).toBeNull());
```

`walkaroundGate.test.ts`: signing `repl-in-customer` on an exchange with no walk-around photos is allowed; signing `close-hirer` on a rental without them is refused as today.

- [ ] **Step 2: Run to verify failure** — `npx vitest run src/lib/damageBilling src/server/vehicleCondition src/server/vehicleVoucherForms "src/app/m/(app)/voucher-forms/_components/condition"` → new tests FAIL.

- [ ] **Step 3: Implement**

Also in the check-in comparison shown on rental `close` and exchange `repl-in`: make sure the fuel-lower and EV-under-80 % notices end with "$25 + GST surcharge plus top-up applies." If the existing copy already says the equivalent, leave it; if it only states the shortfall, append that sentence. It is a notice (`role="status"`), never a gate. Add a unit test for whichever pure function produces that copy.

- [ ] **Step 4: Run to verify pass** — same command → PASS; existing condition tests green.

- [ ] **Step 5: Commit (only when asked)**

```bash
git add src/lib/damageBilling src/server "src/app/m/(app)/voucher-forms"
git commit -m "feat(condition): walk-around held only on rental close; plate and km across stages"
```

---

### Task 6: Damage billing reads the new answers

**Files:**
- Modify: `src/server/damageBilling/inputs.ts`, `src/lib/damageBilling/cleanliness.ts`; the list query that consumes `MISSING_ANSWERS` / `PRESENT_ANSWERS` (`grep -rn "MISSING_ANSWERS\|PRESENT_ANSWERS" src`); `src/server/damageBilling/__fixtures__/scenario.ts`
- Test: `src/server/damageBilling/inputs.test.ts`, `src/lib/damageBilling/cleanliness.test.ts`, the list query's test

**Interfaces:**
- Changed: `isMissingAnswer(field: Pick<VoucherField, 'options' | 'flagged'> | undefined, value: unknown): boolean` — value (trimmed, case-insensitive) is in `flagged`. `isPresentAnswer(field, value): boolean` — value is one of `options` and not in `flagged`. (Were `(options, value)`; update every caller. The "first option" rule is deleted.)
- Produces: `keyCountDropped(openValue: unknown, closeValue: unknown): number` — both match `/^Qty (\d+)$/i` → `max(0, open − close)`; else `0`.
- Produces: `headerValue(formData: VoucherFormData, key: 'agreementNo' | 'hirer' | 'makeModel'): string | null` — trimmed `details.<key>` or `null`; replaces the direct `open.*` / `close.makeModel` reads in `loadAssessmentInputs`.
- `checklistFrom`: `remoteKeySet` is billed when (open present AND close missing) → quantity 1, **else** when `keyCountDropped(open, close) > 0` → that quantity. Other items unchanged (rule D3).
- `conditionCleanlinessFrom`: `Yes` → `CLEAN`, `No` → `DIRTY` (case-insensitive). `cleanlinessSections`: sections with a condition and a `cleanliness` field.

- [ ] **Step 1: Write the failing tests**

```ts
const t = getVoucherTemplate('rental-lt-passenger');
const closeField = (key: string) => t.sections[2].fields.find((f) => f.key === key)!;

it.each([
  ['spareTyre', 'No', true], ['spareTyre', 'no', true], ['spareTyre', 'Yes', false], ['spareTyre', '', false], ['spareTyre', null, false],
  ['remoteKeySet', 'Missing', true], ['remoteKeySet', 'Qty 1', false], ['floorMats', 'Missing', true], ['floorMats', 'All', false],
])('isMissingAnswer(%s, %s) = %s', (key, value, want) => expect(isMissingAnswer(closeField(key), value)).toBe(want));

it.each([
  ['spareTyre', 'Yes', true], ['spareTyre', 'No', false], ['remoteKeySet', 'Qty 2', true],
  ['remoteKeySet', 'Missing', false], ['spareTyre', 'Maybe', false], ['spareTyre', undefined, false],
])('isPresentAnswer(%s, %s) = %s', (key, value, want) => expect(isPresentAnswer(closeField(key), value)).toBe(want));

it.each([
  ['Qty 2', 'Qty 1', 1], ['Qty 1', 'Qty 1', 0], ['Qty 1', 'Qty 2', 0],
  ['Qty 2', 'Missing', 0], [undefined, 'Qty 1', 0], ['YES', 'NO', 0],
])('keyCountDropped(%s, %s) = %s', (o, c, want) => expect(keyCountDropped(o, c)).toBe(want));

it('reads the header from details', () => {
  expect(headerValue({ 'details.hirer': ' Acme ', 'open.hirer': 'Old' }, 'hirer')).toBe('Acme');
  expect(headerValue({ 'open.hirer': 'Old' }, 'hirer')).toBeNull();
});
```

Checklist (follow the file's existing `checklistFrom` fixtures), on `rental-lt-passenger`:
- open `remoteKeySet: 'Qty 2'`, close `'Qty 1'` → exactly one line, rate code `KEY_REMOTE_SET`, quantity 1;
- `Qty 1` → `Qty 1`, `Qty 1` → `Qty 2`, open blank → no `KEY_REMOTE_SET` line;
- `Qty 2` → `Missing` → one `KEY_REMOTE_SET` line, quantity 1;
- open `spareTyre: 'Yes'`, close `'No'` → `ACC_SPARE_TYRE`; open `'No'`, close `'No'` → none;
- close `cleanliness: 'No'` → dirty; close `warningLights: 'ON'` still produces the warning-lights item.

`cleanliness.test.ts`: `conditionCleanlinessFrom({ 'close.cleanliness': 'No' }, 'close')` → `'DIRTY'`; `'Yes'` → `'CLEAN'`; blank → `null`; `cleanlinessSections(getVoucherTemplate('rental-st-passenger'))` → `['open', 'close']`; for `exchange-passenger` → `[]`.

List query test: a close voucher with only a key-count drop is returned by the "has billable checklist items" filter; `MISSING_ANSWERS.spareTyre` → `['No']`; `PRESENT_ANSWERS.remoteKeySet` → `['Qty 1', 'Qty 2']`.

- [ ] **Step 2: Run to verify failure** — `npx vitest run src/server/damageBilling src/lib/damageBilling` → new tests FAIL.

- [ ] **Step 3: Implement**

`MISSING_ANSWERS` / `PRESENT_ANSWERS`: per item key, union over rental templates of `flagged` / (`options` not flagged). Read the list query before changing it; keep its comparison style and add the key-count-drop predicate (`open.remoteKeySet = 'Qty 2' AND close.remoteKeySet = 'Qty 1'`) with constants or bound parameters — never interpolated input.

- [ ] **Step 4: Run to verify pass** — same command → PASS; whole `damageBilling` suite green.

- [ ] **Step 5: Commit (only when asked)**

```bash
git add src/server/damageBilling src/lib/damageBilling
git commit -m "feat(damage-billing): read the new voucher answers, header strip and key-count drop"
```

---

### Task 7: PDF

**Files:**
- Modify: `src/server/vehicleVoucherForms/pdf.ts`; `src/server/vehicleVoucherForms/__fixtures__/`
- Test: `pdf.test.ts`, `pdf.golden.test.ts` (old-template goldens are deleted in Task 1; add the new ones here)

**Interfaces:**
- Consumes: `fieldIsFlagged`, `detailVisible` (Task 3); section `group`, `subtitle` (Task 1).
- No exported signature changes.

- [ ] **Step 1: Write the failing tests**

Read `pdf.test.ts` and `pdf.golden.test.ts` first and follow their fixture and text-extraction helpers.
- Rental, both stages signed: extracted text contains, in this order, "Short-Term Rental Voucher — Passenger Vehicle", "Hirer", "Open rental", "Car handed to hirer", "Remote / key set", `OPEN_ACK`, "Close rental", `CLOSE_ACK`, both `RENTAL_FOOTNOTES`. Each legal paragraph appears exactly once; the short on-screen body ("Accessories as listed above. Used with the rental agreement terms and conditions.") does not appear.
- A flagged answer with a detail (`open.carJackTools = 'No'`, `open.carJackTools.detail = 'wrench'`) → text contains "Missing pieces" and "wrench"; with `'Yes'` and a stale detail value → "wrench" is absent.
- A flagged answer with no detail → the text does not contain "Missing pieces".
- Exchange, all four signed: "Form 1 · Customer vehicle" appears once and before the first "Check-in"; "Form 2 · Replacement vehicle" once and before the replacement "Check-out"; four signature cards; `SWOP_ACK` four times; "No charges for fair wear & tear condition." once.
- Goldens for `rental-lt-commercial` and `exchange-passenger`, added the way the file adds goldens.

- [ ] **Step 2: Run to verify failure** — `npx vitest run src/server/vehicleVoucherForms/pdf` → new tests FAIL.

- [ ] **Step 3: Implement**

- `renderSectionBar`: when `section.group` is set, draw the group heading above the bar; when `section.subtitle` is set, draw it after the title in the bar's secondary text style.
- `optionRuns` / `fieldRuns`: a chosen flagged option is drawn in the bold font; the detail run is emitted only when `detailVisible(field, value)` and the detail text is non-blank.
- Remove rendering branches that only served deleted field kinds if nothing else uses them.

- [ ] **Step 4: Run to verify pass** — `npx vitest run src/server/vehicleVoucherForms` → PASS.

- [ ] **Step 5: Commit (only when asked)**

```bash
git add src/server/vehicleVoucherForms
git commit -m "feat(vouchers): PDF — grouped stages, flagged answers in bold, detail only on a problem"
```

---

### Task 8: Whole-part verification on a phone-width screen

**Files:**
- Modify: `e2e/condition.spec.ts` and its fixtures (one rental journey, one exchange journey); `docs/ops/vehicle-condition-rollout.md`
- Create: `scripts/_tmp_v2_screens.mjs` (throwaway; delete before finishing)

- [ ] **Step 1: Static gates**

Run: `npm run lint` → 0 errors. `npx tsc --noEmit` → exit 0. `npm test` → all pass; record totals. `grep -rnE "'(ccr-|swop-|spare-key|cce-checklist)" src e2e` → only `RETIRED_VOUCHER_TYPES`, old-voucher tests and their fixtures. `npx react-doctor` per the repo's react-doctor skill → not below the baseline of 100. `npm run build` → run and report (see Global Constraints).

- [ ] **Step 2: E2E**

Rental: create `rental-st-passenger` from a fixture job → "Now" → "All OK" → set `Remote / key set` to `Qty 2`, `In-car camera` to `Front` → readings → tick acknowledgement → sign Hirer → expect `open` and `details` locked, `close` active → on Close set `Jack, wrench & tools` to `No`, expect `At open: Yes` and the "Missing pieces" box → complete, walk-around photos, sign → issue → PDF link present.
Exchange: create `exchange-passenger` → complete and sign `repl-out` first, then `cust-in` → both locked, `cust-out` and `repl-in` still editable → complete both → issue.
Run: `npx playwright test -c e2e/playwright.condition.config.ts` against the dev DB with the condition flags on locally. Report pass / fail with output; if the environment cannot run it, say so plainly.

- [ ] **Step 3: Screens**

Start the worktree's dev server under PM2 on a free port (not 4010; check `ecosystem.config.cjs` and the other worktrees' ports). With a minted mobile JWT (`signMobileToken` in `src/lib/mobile-auth.ts`; localStorage keys `fleetops_mobile_token` + `fleetops_mobile_user`), use `playwright-core` from inside the worktree to screenshot at 320, 375 and 768 px wide: the picker; a rental Open (empty, and answered with one flagged row); the Close stage with an "At open" hint; an exchange with one stage signed; an old-form draft notice. Check: no horizontal overflow, chips wrap, flagged tone readable, gold / charcoal / cream only, masthead unchanged. Fix what fails, re-shoot.

- [ ] **Step 4: Rollout note**

In `docs/ops/vehicle-condition-rollout.md` add a "Voucher forms v2" section: the six forms replace all nine; no migration; old voucher rows stay (signed keep their PDF, drafts cannot be continued — on PROD at 2026-11-16: 11 drafts, 2 signed); **voucher forms now require vehicle condition, so this release must not reach PROD before the Phase 2B migration and flags**; damage billing reads the new answers; Parts 2 and 3 pending.

- [ ] **Step 5: Commit (only when asked)**

```bash
git add e2e docs/ops/vehicle-condition-rollout.md
git commit -m "test(vouchers): rental and exchange journeys on the new forms; rollout note"
```
