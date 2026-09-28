# Expense Vehicle Selector, VEP Number, Replacement Fuel Type — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a CCR say which of the job's two plates each vehicle expense was for, type a VEP number per vehicle, and see both vehicles' fuel types; carry that through the filed report, the runner claim split and the Job Completed drawer.

**Architecture:** Expense rows gain `forVehicle` (role) and, at submit, a plate snapshot. The role feeds the pre-existing `veh_expense_*` / `rpl_expense_*` columns on `fc_runner_submissions`. VEP numbers and the replacement fuel type are three new optional columns on `detailing_reports`, guarded so the submit keeps working until the migration runs. The card DTO gains the replacement's fleet fuel type via a second `fc_fleet_listing` join.

**Tech Stack:** Next.js 16 App Router, React 19, mssql, zod, vitest (+ jsdom / @testing-library/react for components).

**Spec:** `docs/superpowers/specs/2026-09-28-expense-vehicle-vep-design.md`

---

## File map

| File | Change |
|---|---|
| `src/app/m/(app)/assignments/detailing/_components/types.ts` | `VehicleExpenseRow.forVehicle`; `FormState.vepNumber/replacementVepNumber/replacementFuelType` |
| `src/app/m/(app)/assignments/detailing/_lib/formDefaults.ts` | defaults for the three keys |
| `src/app/m/(app)/assignments/detailing/_lib/draftHydration.ts` (+ test) | hydrate VEP keys + `forVehicle` |
| `src/app/m/(app)/assignments/detailing/_lib/buildExpensePayload.ts` (new + test) | pure payload builder with plate resolution |
| `src/app/m/(app)/assignments/detailing/_components/VehicleSection.tsx` (+ test) | VEP inputs, both fuel types, OBU removed |
| `src/app/m/(app)/assignments/detailing/_components/VehicleExpensesSection.tsx` (+ test) | Vehicle select |
| `src/app/m/(app)/assignments/detailing/page.tsx` | wire new props/keys; use builder; drop `obuNumber` from payload |
| `src/server/mobile/detailingCard.ts`, `src/lib/mobile/types.ts` | `replacementFuelType` |
| `src/server/mobile/detailingReportStore.ts` (+ test) | three optional columns |
| `src/server/mobile/expenseClaimSplit.ts` (new + test) | pure split of rows → veh/rpl buckets |
| `src/app/api/mobile/detailing-reports/route.ts` | schema, column guard, pass rows to `insertMobileClaim`, write buckets |
| `scripts/add-report-vep-columns.ts` (new) | idempotent migration |
| `src/components/incentives/runner-claims/ClaimDetailSections.tsx` | plate in title |
| `src/app/api/detailing/completed/[id]/route.ts`, `job-completed/_components/*` | report fields + expenses section |

---

### Task 1: Form types, defaults, draft hydration

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/_components/types.ts`
- Modify: `src/app/m/(app)/assignments/detailing/_lib/formDefaults.ts`
- Modify: `src/app/m/(app)/assignments/detailing/_lib/draftHydration.ts`
- Create: `src/app/m/(app)/assignments/detailing/_lib/draftHydration.test.ts`

- [ ] **Step 1: Failing test**

```ts
import { describe, it, expect } from 'vitest';
import { hydrateDraft } from './draftHydration';

describe('hydrateDraft', () => {
  it('restores VEP numbers and expense forVehicle', () => {
    const out = hydrateDraft({
      vepNumber: 'VEP123',
      replacementVepNumber: 'VEP999',
      replacementFuelType: 'DIESEL',
      expensesJson: JSON.stringify([
        { type: 'Petrol', amount: '30.99', billable: 'YES', ccrClaim: 'NO', photoUrls: [], forVehicle: 'REPLACEMENT' },
        { type: 'ERP', amount: '4', billable: 'NO', ccrClaim: 'YES', photoUrls: [], forVehicle: 'bogus' },
        { type: 'Car Park', amount: '2', billable: 'NO', ccrClaim: 'NO', photoUrls: [] },
      ]),
    });
    expect(out.vepNumber).toBe('VEP123');
    expect(out.replacementVepNumber).toBe('VEP999');
    // Fleet-sourced, never restored from a draft.
    expect(out).not.toHaveProperty('replacementFuelType');
    expect(out.expenses?.map((r) => r.forVehicle)).toEqual(['REPLACEMENT', '', '']);
  });
});
```

- [ ] **Step 2: Run** `npx vitest run 'src/app/m/(app)/assignments/detailing/_lib/draftHydration.test.ts'` → FAIL (`vepNumber` undefined, `forVehicle` undefined).

- [ ] **Step 3: Implement**

`types.ts`: add to `VehicleExpenseRow` after `photoUrls`:
```ts
  /** Which of the job's plates this expense was for. '' = unspecified. */
  forVehicle: '' | 'USER' | 'REPLACEMENT';
```
Add to `FormState` after `fuelType`:
```ts
  /** CCR-typed VEP numbers — no fleet source exists. */
  vepNumber: string;
  replacementVepNumber: string;
  /** Read-only from the fleet master, like fuelType. */
  replacementFuelType: string;
```
`formDefaults.ts`: after `fuelType: '',` add `vepNumber: '', replacementVepNumber: '', replacementFuelType: '',`.
`draftHydration.ts`: add `'vepNumber', 'replacementVepNumber'` to `stringKeys` (comment: replacementFuelType excluded like fuelType). In the expense parser add before `return [{`:
```ts
          const forVehicle = rec.forVehicle === 'USER' || rec.forVehicle === 'REPLACEMENT' ? rec.forVehicle : '';
```
and `forVehicle,` in the returned object. Also add `forVehicle: ''` wherever a blank row is constructed in `page.tsx` (`addExpenseRow`, line ~399).

- [ ] **Step 4: Run** → PASS. `npx tsc --noEmit` clean (fix any `VehicleExpenseRow` literals missing `forVehicle`).

- [ ] **Step 5: Commit** `feat(mobile): expense row vehicle role + VEP form keys`

---

### Task 2: Payload builder

**Files:**
- Create: `src/app/m/(app)/assignments/detailing/_lib/buildExpensePayload.ts`, `.test.ts`

- [ ] **Step 1: Failing test**

```ts
import { describe, it, expect } from 'vitest';
import { buildExpensePayload } from './buildExpensePayload';

const row = (o: Partial<Parameters<typeof buildExpensePayload>[0][number]>) => ({
  type: 'Petrol', amount: '30.99', billable: 'YES' as const, ccrClaim: 'NO' as const, photoUrls: [], forVehicle: '' as const, ...o,
});

describe('buildExpensePayload', () => {
  it('resolves the plate from the role', () => {
    const out = buildExpensePayload(
      [row({ forVehicle: 'USER' }), row({ forVehicle: 'REPLACEMENT', type: 'ERP', amount: '4' }), row({})],
      { userVehicle: 'SNN8731G', replacementVehicle: 'SMC3685J' },
    );
    expect(out.map((r) => [r.forVehicle, r.vehicleNumber])).toEqual([
      ['USER', 'SNN8731G'], ['REPLACEMENT', 'SMC3685J'], [undefined, undefined],
    ]);
    expect(out[0]).toMatchObject({ type: 'Petrol', amount: 30.99, billableToCustomer: true, ccrClaim: false });
  });
  it('drops blank rows and rows without a type or a numeric amount', () => {
    expect(buildExpensePayload([row({ type: '', amount: '', billable: '', ccrClaim: '' }), row({ amount: 'x' })], { userVehicle: 'A', replacementVehicle: '' })).toEqual([]);
  });
  it('omits the plate when the replacement plate is blank', () => {
    expect(buildExpensePayload([row({ forVehicle: 'REPLACEMENT' })], { userVehicle: 'A', replacementVehicle: '' })[0].vehicleNumber).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run** → FAIL (module missing).

- [ ] **Step 3: Implement**

```ts
import type { VehicleExpenseRow } from '../_components/types';

export interface ExpensePayloadRow {
  type: string;
  amount: number;
  billableToCustomer: boolean;
  ccrClaim: boolean;
  photoUrls: string[];
  forVehicle?: 'USER' | 'REPLACEMENT';
  vehicleNumber?: string;
}

/**
 * Form rows → submit payload. Untouched blank rows are dropped. The plate is
 * snapshotted here from the role so the filed report stays readable even if
 * the job's replacement changes later.
 */
export function buildExpensePayload(
  rows: readonly VehicleExpenseRow[],
  plates: { userVehicle: string; replacementVehicle: string },
): ExpensePayloadRow[] {
  return rows.flatMap((r) => {
    const amount = Number.parseFloat(r.amount);
    const isEmpty =
      !r.type && !r.amount.trim() && r.billable === '' && r.ccrClaim === '' && r.photoUrls.length === 0;
    if (isEmpty || !r.type || !Number.isFinite(amount)) return [];
    const plate =
      r.forVehicle === 'USER' ? plates.userVehicle.trim()
      : r.forVehicle === 'REPLACEMENT' ? plates.replacementVehicle.trim()
      : '';
    return [{
      type: r.type,
      amount,
      billableToCustomer: r.billable === 'YES',
      ccrClaim: r.ccrClaim === 'YES',
      photoUrls: r.photoUrls,
      ...(r.forVehicle ? { forVehicle: r.forVehicle } : {}),
      ...(plate ? { vehicleNumber: plate.toUpperCase() } : {}),
    }];
  });
}
```

- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(mobile): expense payload builder with plate snapshot`

---

### Task 3: VehicleExpensesSection — Vehicle select

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/_components/VehicleExpensesSection.tsx`
- Create: `.../VehicleExpensesSection.test.tsx`

- [ ] **Step 1: Failing test**

```tsx
// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import VehicleExpensesSection from './VehicleExpensesSection';

afterEach(cleanup);
const row = { type: 'Petrol', amount: '30.99', billable: 'YES' as const, ccrClaim: 'NO' as const, photoUrls: [], forVehicle: '' as const };
const base = {
  rows: [row], pickedPhotos: [[]], onRowChange: vi.fn(), onRowPhotosChange: vi.fn(), onAddRow: vi.fn(), onRemoveRow: vi.fn(),
  locked: false, busy: false, errors: [null], userVehicle: 'SNN8731G', replacementVehicle: 'SMC3685J', hideReplacement: false,
};

describe('VehicleExpensesSection vehicle select', () => {
  it('offers both plates and reports the role', () => {
    const onRowChange = vi.fn();
    render(<VehicleExpensesSection {...base} onRowChange={onRowChange} />);
    const select = screen.getByLabelText('Vehicle') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['— (unspecified)', 'SNN8731G (user)', 'SMC3685J (replacement)']);
    fireEvent.change(select, { target: { value: 'REPLACEMENT' } });
    expect(onRowChange).toHaveBeenCalledWith(0, { forVehicle: 'REPLACEMENT' });
  });
  it('hides the replacement option when the planner marked none', () => {
    render(<VehicleExpensesSection {...base} hideReplacement />);
    expect([...(screen.getByLabelText('Vehicle') as HTMLSelectElement).options]).toHaveLength(2);
  });
  it('locks the select on completed jobs', () => {
    render(<VehicleExpensesSection {...base} locked />);
    expect((screen.getByLabelText('Vehicle') as HTMLSelectElement).disabled).toBe(true);
  });
});
```

- [ ] **Step 2: Run** → FAIL (no label "Vehicle").

- [ ] **Step 3: Implement.** Props gain:
```ts
  /** Job's plates for the per-row Vehicle select. */
  userVehicle: string;
  replacementVehicle: string;
  /** Planner marked replacement not needed — no replacement option. */
  hideReplacement: boolean;
```
Inside each row, before the Type/Amount grid, add:
```tsx
            <div className="mb-3 flex flex-col gap-1.5">
              <label htmlFor={`expense-vehicle-${i}`} className="label-th">Vehicle</label>
              <select
                id={`expense-vehicle-${i}`}
                value={row.forVehicle}
                onChange={(e) => onRowChange(i, { forVehicle: e.target.value as VehicleExpenseRow['forVehicle'] })}
                disabled={locked}
                className={cn(SELECT_CLASS, locked && 'bg-neutral-50 text-neutral-600')}
              >
                <option value="">— (unspecified)</option>
                {userVehicle && <option value="USER">{userVehicle} (user)</option>}
                {!hideReplacement && replacementVehicle && (
                  <option value="REPLACEMENT">{replacementVehicle} (replacement)</option>
                )}
              </select>
            </div>
```
Extract the existing type-select className string into `const SELECT_CLASS = '…'` at module top and reuse it for both selects.

- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(mobile): per-expense vehicle selector`

---

### Task 4: VehicleSection — VEP + both fuel types, OBU removed

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/_components/VehicleSection.tsx`
- Create: `.../VehicleSection.test.tsx`

- [ ] **Step 1: Failing test**

```tsx
// @vitest-environment jsdom
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import VehicleSection from './VehicleSection';
import { DEFAULT_FORM } from '../_lib/formDefaults';

afterEach(cleanup);
const form = { ...DEFAULT_FORM, vehicleNumber: 'SNN8731G', replacementVehicle: 'SMC3685J', fuelType: 'PETROL', replacementFuelType: 'DIESEL', vepNumber: 'V1' };

describe('VehicleSection', () => {
  it('shows VEP inputs and both fuel types, no OBU', () => {
    const set = vi.fn();
    render(<VehicleSection form={form} set={set} fieldErrors={{}} hideReplacement={false} rentalLabels={false} locked={false} />);
    expect(screen.queryByLabelText(/OBU/i)).toBeNull();
    expect((screen.getByLabelText('Fuel Type') as HTMLInputElement).value).toBe('Petrol');
    expect((screen.getByLabelText('Repl. Fuel Type') as HTMLInputElement).value).toBe('Diesel');
    fireEvent.change(screen.getByLabelText('Repl. VEP No.'), { target: { value: 'V2' } });
    expect(set).toHaveBeenCalledWith('replacementVepNumber', 'V2');
  });
  it('hides replacement VEP/fuel when none', () => {
    render(<VehicleSection form={form} set={vi.fn()} fieldErrors={{}} hideReplacement rentalLabels={false} locked={false} />);
    expect(screen.queryByLabelText('Repl. VEP No.')).toBeNull();
  });
});
```
(Check the exact export name of the defaults object in `formDefaults.ts` and the `set` signature used by `JobSection` — `set(key, value)` — and match them.)

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement.** Props gain `set: (key: keyof FormState, value: string) => void` (same type `JobSection` uses) and `locked: boolean`. Replace the OBU/Fuel grid with:

```tsx
        {/* VEP is CCR-typed (no fleet source); fuel type flows read-only from the fleet master. */}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label={labels.vepNumber}
            inputSize="lg"
            value={form.vepNumber}
            onChange={(e) => set('vepNumber', e.target.value)}
            readOnly={locked}
            maxLength={50}
            placeholder="e.g. VEP12345"
          />
          <Input
            label={labels.fuelType}
            inputSize="lg"
            value={fuelLabel(form.fuelType)}
            readOnly
            placeholder="From fleet record"
          />
        </div>
        {!hideReplacement && (
          <div className="grid grid-cols-2 gap-3">
            <Input
              label={labels.replacementVepNumber}
              inputSize="lg"
              value={form.replacementVepNumber}
              onChange={(e) => set('replacementVepNumber', e.target.value)}
              readOnly={locked}
              maxLength={50}
              placeholder="e.g. VEP12345"
            />
            <Input
              label={labels.replacementFuelType}
              inputSize="lg"
              value={fuelLabel(form.replacementFuelType)}
              readOnly
              placeholder="From fleet record"
            />
          </div>
        )}
```
Add `const fuelLabel = (v: string) => FUEL_TYPE_OPTIONS.find((o) => o.value === v)?.label ?? v;` and extend `LABELS`:
standard: `vepNumber: 'VEP No.', fuelType: 'Fuel Type', replacementVepNumber: 'Repl. VEP No.', replacementFuelType: 'Repl. Fuel Type'`;
rental: `vepNumber: 'Open Rental VEP No.', fuelType: 'Open Rental Fuel Type', replacementVepNumber: 'Close Rental VEP No.', replacementFuelType: 'Close Rental Fuel Type'`.

- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(mobile): VEP number per vehicle, both fuel types, OBU field removed`

---

### Task 5: page.tsx wiring

**Files:**
- Modify: `src/app/m/(app)/assignments/detailing/page.tsx`

- [ ] **Step 1:** `addExpenseRow` blank row gains `forVehicle: ''`.
- [ ] **Step 2:** Prefill (`setForm` in the card effect): add `replacementFuelType: card.replacementFuelType ?? '',`. Draft already restores `vepNumber` / `replacementVepNumber` via `hydrateDraft`.
- [ ] **Step 3:** Submit payload: replace the inline `vehicleExpenses` flatMap with
```ts
      const vehicleExpenses = buildExpensePayload(expenseRows, {
        userVehicle: form.vehicleNumber,
        replacementVehicle: replacementDecision === 'NONE' ? '' : form.replacementVehicle,
      });
```
Remove `obuNumber: form.obuNumber || undefined,`; add
```ts
        vepNumber: form.vepNumber.trim() || undefined,
        replacementVepNumber: replacementDecision === 'NONE' ? undefined : form.replacementVepNumber.trim() || undefined,
        replacementFuelType: form.replacementFuelType || undefined,
```
- [ ] **Step 4:** Render: `<VehicleSection … set={set} locked={fieldsLocked} />`; `<VehicleExpensesSection … userVehicle={form.vehicleNumber} replacementVehicle={form.replacementVehicle} hideReplacement={replacementDecision === 'NONE'} />`.
- [ ] **Step 5:** `npx tsc --noEmit && npx eslint 'src/app/m/(app)/assignments/detailing'` clean; run the three new test files.
- [ ] **Step 6: Commit** `feat(mobile): wire VEP, replacement fuel and expense vehicle into the detailing form`

---

### Task 6: Card DTO — replacement fuel type

**Files:**
- Modify: `src/server/mobile/detailingCard.ts`, `src/lib/mobile/types.ts`
- Modify/Create: `src/server/mobile/detailingCard.test.ts` (extend if present, else create a mapping test)

- [ ] **Step 1: Failing test** — find the row→card mapper export (`mapDetailingRow` or similar in `detailingCard.ts`), then:
```ts
it('normalises the replacement fleet fuel type', () => {
  const card = mapRow({ ...baseRow, rpl_fuel_type: 'Diesel Hybrid' });
  expect(card.replacementFuelType).toBe('DIESEL_HYBRID');
});
```
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `DETAILING_COLUMNS` add `flr.fuel_type AS rpl_fuel_type,`; `VEHICLE_FLEET_JOIN` add `LEFT JOIN fc_fleet_listing flr ON flr.vehicle_no = j.replacement_vehicle`; mapper add `replacementFuelType: normalizeFuelType(j.rpl_fuel_type),`; both `DetailingCard` interfaces add `replacementFuelType: string | null;` (optional `?` in `src/lib/mobile/types.ts` to match its style).
- [ ] **Step 4:** Run test + `npx tsc --noEmit` + grep that every query using `DETAILING_COLUMNS` also includes `VEHICLE_FLEET_JOIN` (`grep -rn "DETAILING_COLUMNS" src --include=*.ts`).
- [ ] **Step 5: Commit** `feat(mobile): card carries the replacement vehicle's fleet fuel type`

---

### Task 7: Report store optional columns + migration script

**Files:**
- Modify: `src/server/mobile/detailingReportStore.ts`, `.test.ts`
- Create: `scripts/add-report-vep-columns.ts`

- [ ] **Step 1: Failing test** (append):
```ts
it('writes vep / replacement fuel columns only when present', async () => {
  const executor = makeExecutor();
  await createDetailingReport(executor, { data: { ...minimal, vepNumber: 'V1', replacementFuelType: 'DIESEL' } });
  expect(executor.sent[0].query).toContain('[vep_number]');
  expect(executor.sent[0].query).toContain('[replacement_fuel_type]');
  expect(executor.sent[0].query).not.toContain('[replacement_vep_number]');
});
```
(`makeExecutor` / `minimal` exist in the current test file — reuse their names.)
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3:** `OPTIONAL_FIELDS` add:
```ts
  ['vepNumber', 'vep_number', 'nvarchar(50)'],
  ['replacementVepNumber', 'replacement_vep_number', 'nvarchar(50)'],
  ['replacementFuelType', 'replacement_fuel_type', 'nvarchar(50)'],
```
Migration `scripts/add-report-vep-columns.ts` — copy the header/`parseUrl` from `scripts/add-fleet-obu-fuel-columns.ts`, then:
```ts
  for (const [name, type] of [
    ['vep_number', 'NVARCHAR(50)'],
    ['replacement_vep_number', 'NVARCHAR(50)'],
    ['replacement_fuel_type', 'NVARCHAR(50)'],
  ] as const) {
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('detailing_reports') AND name = '${name}')
      BEGIN ALTER TABLE detailing_reports ADD ${name} ${type} NULL; END
    `);
    console.log(`detailing_reports.${name} ready.`);
  }
```
- [ ] **Step 4:** Run test → PASS. **Do not run the migration** (sign-off required).
- [ ] **Step 5: Commit** `feat(mobile): report store accepts VEP + replacement fuel columns; migration script`

---

### Task 8: Claim split helper

**Files:**
- Create: `src/server/mobile/expenseClaimSplit.ts`, `.test.ts`

- [ ] **Step 1: Failing test**
```ts
import { describe, it, expect } from 'vitest';
import { splitExpenseClaims } from './expenseClaimSplit';

const r = (o: Partial<Parameters<typeof splitExpenseClaims>[0][number]>) => ({ type: 'Petrol', amount: 30.99, billableToCustomer: false, ccrClaim: true, photoUrls: [], ...o });

describe('splitExpenseClaims', () => {
  it('buckets CCR-claim rows by role, unspecified → user', () => {
    const out = splitExpenseClaims([
      r({ forVehicle: 'USER', vehicleNumber: 'SNN8731G' }),
      r({ type: 'ERP', amount: 4, vehicleNumber: undefined }),
      r({ forVehicle: 'REPLACEMENT', vehicleNumber: 'SMC3685J', type: 'Car Park', amount: 2 }),
      r({ ccrClaim: false, amount: 999 }),
    ]);
    expect(out.veh).toEqual({ declared: true, amount: 34.99, remarks: 'SNN8731G · Petrol $30.99 · ERP $4.00' });
    expect(out.rpl).toEqual({ declared: true, amount: 2, remarks: 'SMC3685J · Car Park $2.00' });
  });
  it('is undeclared with nulls when nothing is claimed', () => {
    expect(splitExpenseClaims([r({ ccrClaim: false })]).veh).toEqual({ declared: false, amount: null, remarks: null });
    expect(splitExpenseClaims(undefined).rpl.declared).toBe(false);
  });
});
```
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**
```ts
export interface FiledExpenseRow {
  type: string;
  amount: number;
  billableToCustomer: boolean;
  ccrClaim: boolean;
  photoUrls: string[];
  forVehicle?: 'USER' | 'REPLACEMENT';
  vehicleNumber?: string;
}
export interface ExpenseBucket { declared: boolean; amount: number | null; remarks: string | null }

const bucket = (rows: FiledExpenseRow[]): ExpenseBucket => {
  if (rows.length === 0) return { declared: false, amount: null, remarks: null };
  const plate = rows.find((r) => r.vehicleNumber)?.vehicleNumber;
  const items = rows.map((r) => `${r.type} $${r.amount.toFixed(2)}`);
  return {
    declared: true,
    amount: Number(rows.reduce((s, r) => s + r.amount, 0).toFixed(2)),
    remarks: [plate, ...items].filter(Boolean).join(' · ').slice(0, 1000),
  };
};

/** CCR-claim expense rows → the runner claim's user / replacement buckets. Unspecified rows count as the user's vehicle. */
export function splitExpenseClaims(rows: readonly FiledExpenseRow[] | undefined): { veh: ExpenseBucket; rpl: ExpenseBucket } {
  const claimed = (rows ?? []).filter((r) => r.ccrClaim);
  return {
    veh: bucket(claimed.filter((r) => r.forVehicle !== 'REPLACEMENT')),
    rpl: bucket(claimed.filter((r) => r.forVehicle === 'REPLACEMENT')),
  };
}
```
- [ ] **Step 4:** PASS. **Step 5: Commit** `feat(mobile): split CCR-claim expenses into user / replacement buckets`

---

### Task 9: Submit route — schema, column guard, claim mirror

**Files:**
- Modify: `src/app/api/mobile/detailing-reports/route.ts`
- Modify: its test file if present (`route.test.ts`); else add `src/app/api/mobile/detailing-reports/schema.test.ts` exercising the exported schema (export `reportSchema` if not already).

- [ ] **Step 1: Failing test** (schema):
```ts
it('accepts expense vehicle role/plate and VEP fields', () => {
  const parsed = reportSchema.safeParse({ ...validBody, vepNumber: 'V1', replacementVepNumber: 'V2', replacementFuelType: 'DIESEL',
    vehicleExpenses: [{ type: 'Petrol', amount: 1, billableToCustomer: false, ccrClaim: true, forVehicle: 'REPLACEMENT', vehicleNumber: 'SMC3685J' }] });
  expect(parsed.success).toBe(true);
});
it('rejects an unknown vehicle role', () => {
  expect(reportSchema.safeParse({ ...validBody, vehicleExpenses: [{ type: 'ERP', amount: 1, billableToCustomer: false, ccrClaim: false, forVehicle: 'OTHER' }] }).success).toBe(false);
});
```
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**
  1. Schema: add `vepNumber: z.string().trim().max(50).optional(), replacementVepNumber: z.string().trim().max(50).optional(), replacementFuelType: z.string().max(50).optional(),`; expense object gains `forVehicle: z.enum(['USER', 'REPLACEMENT']).optional(), vehicleNumber: z.string().trim().max(20).optional(),`.
  2. Column guard (module scope):
```ts
const VEP_COLUMNS = ['vep_number', 'replacement_vep_number', 'replacement_fuel_type'] as const;
let vepColumnsReady: boolean | null = null;
/** True once scripts/add-report-vep-columns.ts has run; checked once per process. */
async function hasVepColumns(pool: DetailingExecutor): Promise<boolean> {
  if (vepColumnsReady != null) return vepColumnsReady;
  const res = await pool.request().query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM sys.columns WHERE object_id = OBJECT_ID('detailing_reports') AND name IN ('vep_number','replacement_vep_number','replacement_fuel_type')`,
  );
  vepColumnsReady = (res.recordset[0]?.n ?? 0) === VEP_COLUMNS.length;
  if (!vepColumnsReady) console.error('[detailing-reports] VEP columns missing — run scripts/add-report-vep-columns.ts; VEP / replacement fuel not stored');
  return vepColumnsReady;
}
```
  In the `createDetailingReport` data object, replace `obuNumber: data.obuNumber,` with `obuNumber: data.obuNumber,` (keep) and add after the overtime spread:
```ts
      ...((await hasVepColumns(pool)) ? {
        ...(data.vepNumber ? { vepNumber: data.vepNumber } : {}),
        ...(data.replacementVepNumber ? { replacementVepNumber: data.replacementVepNumber } : {}),
        ...(data.replacementFuelType ? { replacementFuelType: data.replacementFuelType } : {}),
      } : {}),
```
  3. `insertMobileClaim` args gain `expenses: FiledExpenseRow[] | undefined`. Inside, after overtime inputs: `const split = splitExpenseClaims(args.expenses);` and inputs
```ts
    .input('veh_decl', sql.Bit, split.veh.declared ? 1 : 0)
    .input('veh_amt', sql.Decimal(10, 2), split.veh.amount)
    .input('veh_rem', sql.NVarChar(1000), split.veh.remarks)
    .input('rpl_decl', sql.Bit, split.rpl.declared ? 1 : 0)
    .input('rpl_amt', sql.Decimal(10, 2), split.rpl.amount)
    .input('rpl_rem', sql.NVarChar(1000), split.rpl.remarks)
```
  UPDATE adds `veh_expense_declared = @veh_decl, veh_expense_amount = @veh_amt, veh_expense_remarks = @veh_rem, rpl_expense_declared = @rpl_decl, rpl_expense_amount = @rpl_amt, rpl_expense_remarks = @rpl_rem,`; INSERT column list already has the two `_declared` columns with literal `0, 0` — replace with `@veh_decl, @rpl_decl` and add the four amount/remarks columns + params.
  4. `hasClaim` add `|| (data.vehicleExpenses ?? []).some((e) => e.ccrClaim)`; call passes `expenses: data.vehicleExpenses`.
- [ ] **Step 4:** Run route tests + `npx tsc --noEmit`. If the route has a test that asserts the INSERT SQL for `fc_runner_submissions`, update its expectations.
- [ ] **Step 5: Commit** `feat(api): file VEP + replacement fuel, mirror expense claims into veh/rpl buckets`

---

### Task 10: Readers — Runner Claims title, Job Completed drawer

**Files:**
- Modify: `src/components/incentives/runner-claims/ClaimDetailSections.tsx` (+ find the parent that renders `VehicleExpenseSection`; pass `vehicle={claim.job.vehicleNumber}`)
- Modify: `src/app/api/detailing/completed/[id]/route.ts`, `job-completed/_components/completedJobDetail.types.ts`, `CompletedJobDetailSections.tsx`
- Create: `job-completed/_components/CompletedJobExpenses.tsx`, `.test.tsx`

- [ ] **Step 1: Failing test**
```tsx
// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, it, expect } from 'vitest';
import CompletedJobExpenses from './CompletedJobExpenses';
afterEach(cleanup);
describe('CompletedJobExpenses', () => {
  it('lists rows with plate, billable and claim flags', () => {
    render(<CompletedJobExpenses rows={[
      { type: 'Petrol', amount: 30.99, billableToCustomer: true, ccrClaim: false, vehicleNumber: 'SMC3685J', forVehicle: 'REPLACEMENT' },
      { type: 'ERP', amount: 4, billableToCustomer: false, ccrClaim: true },
    ]} />);
    expect(screen.getByText('SMC3685J')).toBeTruthy();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.getByText('$30.99')).toBeTruthy();
  });
});
```
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**
  - types: `export interface ReportExpenseRow { type: string; amount: number; billableToCustomer: boolean; ccrClaim: boolean; forVehicle?: 'USER' | 'REPLACEMENT'; vehicleNumber?: string }`; `export interface ReportSnapshot { vepNumber: string | null; replacementVepNumber: string | null; fuelType: string | null; replacementFuelType: string | null; replacementVehicle: string | null; expenses: ReportExpenseRow[] }`; `DetailData.report?: ReportSnapshot | null`.
  - route: after the submission query add
```ts
    const repResult = await pool.request().input('job_id', sql.VarChar(100), id).query<{
      vep_number: string | null; replacement_vep_number: string | null; fuel_type: string | null;
      replacement_fuel_type: string | null; replacement_vehicle: string | null; vehicle_expenses: string | null;
    }>(`SELECT TOP 1 r.fuel_type, r.replacement_vehicle, r.vehicle_expenses,
          CASE WHEN COL_LENGTH('detailing_reports','vep_number') IS NULL THEN NULL ELSE r.vep_number END AS vep_number,
          CASE WHEN COL_LENGTH('detailing_reports','replacement_vep_number') IS NULL THEN NULL ELSE r.replacement_vep_number END AS replacement_vep_number,
          CASE WHEN COL_LENGTH('detailing_reports','replacement_fuel_type') IS NULL THEN NULL ELSE r.replacement_fuel_type END AS replacement_fuel_type
        FROM detailing_reports r WHERE r.detailing_job_id = @job_id ORDER BY r.submitted_at DESC`);
```
    **Note:** `COL_LENGTH` guards do not prevent a compile error on a missing column in T-SQL. Instead: run the base SELECT (`fuel_type, replacement_vehicle, vehicle_expenses`) always, and a second SELECT of the three VEP columns inside `try/catch` that yields nulls on failure. Parse `vehicle_expenses` JSON defensively (array of objects; coerce `amount` with `Number`, drop rows without `type`). Add `report` to the response.
  - `CompletedJobExpenses.tsx`: table `Type · Amount · Vehicle · Billable · CCR claim`, dash for missing plate, `moneyOrDash` from `completedJobDetail.format`.
  - `CompletedJobDetailSections.tsx`: `JobSection` gains fields `VEP No.` (report.vepNumber), `Fuel Type`, and when `report.replacementVehicle`: `Replacement`, `Repl. VEP No.`, `Repl. Fuel Type`. After Claim section: `{data.report && data.report.expenses.length > 0 && <Section title="Vehicle Expenses"><CompletedJobExpenses rows={data.report.expenses} /></Section>}`.
  - `ClaimDetailSections.VehicleExpenseSection({ claim, vehicle })`: title `` `Vehicle expense${vehicle ? ` · ${vehicle}` : ''}` ``; update its caller.
- [ ] **Step 4:** tests + tsc + eslint.
- [ ] **Step 5: Commit** `feat(job-completed): show VEP, both fuel types and per-vehicle expenses; plate on runner claim`

---

### Task 11: Verification

- [ ] `npm run lint` · `npx tsc --noEmit` · `npm test`
- [ ] `pm2 stop fleetops-web-4010 && npm run build && pm2 restart fleetops-web-4010`
- [ ] `npx -y react-doctor@latest . --diff` — no new findings on touched files
- [ ] Manual on http://localhost:4010/m: open a detailing job with a replacement → Vehicle section shows VEP + both fuel types; add expense → Vehicle select lists both plates; Save → reopen restores; Submit → Job Completed drawer shows Vehicle Expenses with plate; Runner Claims detail shows split.
- [ ] Ask user for sign-off to run `npx tsx scripts/add-report-vep-columns.ts` on dev/UAT (GBWH03V).

---

## Self-review

- **Spec coverage:** §1 form (Tasks 1, 3, 4, 5); §2 card (Task 6); §3 schema/store/JSON/mirror (Tasks 7, 8, 9); §4 readers (Task 10); §5 migration + guard (Tasks 7, 9); §7 tests in each task. Timesheet untouched per §6.
- **Placeholders:** none; the one T-SQL caveat in Task 10 is resolved inline (two SELECTs, second in try/catch).
- **Type consistency:** `forVehicle: '' | 'USER' | 'REPLACEMENT'` on form rows; `'USER' | 'REPLACEMENT' | undefined` on payload/filed rows (`ExpensePayloadRow`, `FiledExpenseRow`, `ReportExpenseRow`) — same names in Tasks 2, 8, 9, 10. `splitExpenseClaims` → `{ veh, rpl }` buckets `{ declared, amount, remarks }` used identically in Tasks 8 and 9.
