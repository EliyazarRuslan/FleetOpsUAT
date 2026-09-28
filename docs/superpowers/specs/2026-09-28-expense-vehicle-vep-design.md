# Expense Vehicle Selector, VEP Number, Replacement Fuel Type

**Date:** 2026-09-28
**Status:** Approved design, awaiting implementation plan
**Surface:** Mobile detailing report form (`/m/assignments/detailing`), its submit API, runner claims, Job Completed drawer

## Problem

User feedback on the mobile detailing form:

1. A vehicle expense row (Petrol $30.99, billable, CCR claim, receipt) does not say
   which vehicle it was for. A job can carry two plates: the user's vehicle
   (`Vehicle No.`) and the replacement (`Replacement Vehicle`). Finance cannot
   tell which one to bill.
2. Fuel type is shown for the user's vehicle only. The replacement's fuel type is
   needed too.
3. The `OBU Number` field should be replaced by a `VEP` number.

The fleet master (`fc_fleet_listing`) has `obu_number`, `fuel_type` and a
`vep_install` status text (`Done` / `#N/A` / a note). It has **no VEP number**, so
the VEP number must be typed by the CCR and stored on the report.

## Decisions

- Expense rows get a **Vehicle** selector. Optional. Options are the job's user
  vehicle and, when present, the replacement vehicle.
- Each row stores **both** a role (`USER` | `REPLACEMENT`) and the plate at time
  of filing. The role drives the existing runner-claim split
  (`fc_runner_submissions.veh_expense_*` vs `rpl_expense_*`, currently always 0
  from mobile). The plate is what people read later. This survives a replacement
  swap after filing. Storing the plate alone was rejected.
- **VEP number** is free text, one per vehicle (user + replacement), editable
  until the job completes. The replacement one is hidden when the planner marked
  replacement as not needed. `OBU Number` is removed from the form.
- **Fuel type** is shown for both vehicles, read-only from the fleet master.
- Downstream: runner claim split + plate shown on Runner Claims detail and the
  Job Completed drawer; the filed report snapshots VEP numbers and both fuel
  types.

## 1. Mobile form

`src/app/m/(app)/assignments/detailing/`

### Vehicle section (`_components/VehicleSection.tsx`)

| Row | Left | Right | Visibility |
|---|---|---|---|
| 1 | Vehicle No. (read-only) | Vehicle Model (read-only) | always |
| 2 | Replacement Vehicle (read-only) | Replacement Model (read-only) | hidden when `hideReplacement` |
| 3 | **VEP No.** (text, editable, locked after completion) | **Fuel Type** (read-only, fleet) | always |
| 4 | **Repl. VEP No.** (text, editable) | **Repl. Fuel Type** (read-only, fleet) | hidden when `hideReplacement` |

Open-Close Rental jobs keep their leg labels; rows 3–4 use `VEP No.` / `Fuel
Type` and `Close Rental VEP No.` / `Close Rental Fuel Type`.

`OBU Number` input is removed. The `obuNumber` form key and card DTO field stay
(nothing else breaks); the mobile submit no longer sends it. The checklist "OBU"
photo category is untouched.

### Form state (`_components/types.ts`, `_lib/formDefaults.ts`)

```ts
interface VehicleExpenseRow {
  type: string;
  amount: string;
  billable: '' | 'YES' | 'NO';
  ccrClaim: '' | 'YES' | 'NO';
  photoUrls: string[];
  /** Which of the job's plates this expense was for. '' = unspecified. */
  forVehicle: '' | 'USER' | 'REPLACEMENT';
}
// FormState additions
vepNumber: string;
replacementVepNumber: string;
replacementFuelType: string;   // read-only, from fleet
```

The plate for a row is derived at submit time from `forVehicle` and the form's
current `vehicleNumber` / `replacementVehicle`; the form state does not hold it.

### Expense row (`_components/VehicleExpensesSection.tsx`)

New first field **Vehicle**: a select with `— (unspecified)`, `<plate> (user)`,
and `<plate> (replacement)` when a replacement plate exists and
`hideReplacement` is false. Section receives `userVehicle`, `replacementVehicle`
and `hideReplacement` props. Locked rows render the select disabled.

### Draft / hydration

- Save (`page.tsx` draft build) keeps serialising `expensesJson`; rows now carry
  `forVehicle`. `vepNumber` and `replacementVepNumber` are plain string keys in
  the draft (the save schema already accepts string values).
- `_lib/draftHydration.ts`: `stringKeys` gains `vepNumber`,
  `replacementVepNumber`; the expense parser reads `forVehicle` and accepts only
  `'USER' | 'REPLACEMENT'`, else `''`. `replacementFuelType` is fleet-sourced and
  deliberately excluded like `fuelType`.

### Prefill

`page.tsx` card→form: `replacementFuelType: card.replacementFuelType ?? ''`.
VEP fields come from the draft only (never from the card).

### Submit payload (`page.tsx`)

```ts
vehicleExpenses: rows → {
  type, amount, billableToCustomer, ccrClaim, photoUrls,
  forVehicle: r.forVehicle || undefined,
  vehicleNumber: r.forVehicle === 'USER' ? form.vehicleNumber
               : r.forVehicle === 'REPLACEMENT' ? form.replacementVehicle
               : undefined,
}
vepNumber: form.vepNumber.trim() || undefined,
replacementVepNumber: form.replacementVepNumber.trim() || undefined,
replacementFuelType: form.replacementFuelType || undefined,
// obuNumber no longer sent
```

## 2. Card DTO

`src/server/mobile/detailingCard.ts`: add a second fleet join
`LEFT JOIN fc_fleet_listing flr ON flr.vehicle_no = j.replacement_vehicle` to
`VEHICLE_FLEET_JOIN`, select `flr.fuel_type AS rpl_fuel_type`, map
`replacementFuelType: normalizeFuelType(j.rpl_fuel_type)`. Both `DetailingCard`
interfaces (`src/server/mobile/detailingCard.ts`, `src/lib/mobile/types.ts`) gain
`replacementFuelType: string | null`. Every query that spreads
`DETAILING_COLUMNS` + `VEHICLE_FLEET_JOIN` picks this up automatically.

## 3. Submit API

`src/app/api/mobile/detailing-reports/route.ts`

### Schema

```ts
vepNumber: z.string().trim().max(50).optional(),
replacementVepNumber: z.string().trim().max(50).optional(),
replacementFuelType: z.string().max(50).optional(),
vehicleExpenses: z.array(z.object({
  ...existing,
  forVehicle: z.enum(['USER', 'REPLACEMENT']).optional(),
  vehicleNumber: z.string().trim().max(20).optional(),
})).max(20).optional(),
```

`obuNumber` stays accepted (older app builds) but is no longer sent.

### Report row (`src/server/mobile/detailingReportStore.ts`)

`OPTIONAL_FIELDS` gains `['vepNumber','vep_number','nvarchar(50)']`,
`['replacementVepNumber','replacement_vep_number','nvarchar(50)']`,
`['replacementFuelType','replacement_fuel_type','nvarchar(50)']`. Optional
fields are only included when present in the payload, so an environment where
the migration has not run keeps working for submissions without those values;
the route strips them when the columns are missing (see §6).

### Expense JSON

`detailing_reports.vehicle_expenses` and the job mirror
(`fc_detailing_jobs.vehicle_expenses`) store rows as received, so each row now
carries `forVehicle` and `vehicleNumber`.

### Runner claim mirror (`insertMobileClaim`)

Takes the filed expense rows. For rows with `ccrClaim = true`:

- `USER` or unspecified → user bucket; `REPLACEMENT` → replacement bucket.
- Per bucket: `declared = rows.length > 0`, `amount = Σ amount` (2 dp),
  `remarks = rows.map(r => `${r.type} $${amount.toFixed(2)}`).join(' · ')`
  prefixed with the plate when known: `SNN8731G · Petrol $30.99 · ERP $4.00`.
- Written into `veh_expense_declared/amount/remarks` and
  `rpl_expense_declared/amount/remarks` on both the UPDATE and INSERT paths.
  Nulls clear a stale earlier declaration, same as overtime.
- `hasClaim` also becomes true when any CCR-claim expense row exists.

Same PENDING-only rule as today; no change to approval handling.

## 4. Readers

- **Runner Claims detail** (`src/components/incentives/runner-claims/ClaimDetailSections.tsx`):
  `VehicleExpenseSection` title becomes `Vehicle expense · <user plate>`; the
  replacement block already shows the plate. Remarks now carry the itemised
  list. No API change (columns already returned).
- **Job Completed drawer** (`src/app/api/detailing/completed/[id]/route.ts`,
  `src/app/(dashboard)/job-completed/_components/CompletedJobDetailSections.tsx`):
  the report query also returns `vehicle_expenses`, `vep_number`,
  `replacement_vep_number`, `fuel_type`, `replacement_fuel_type`. New
  **Vehicle expenses** section lists Type · Amount · Vehicle (plate or `—`) ·
  Billable · CCR claim per row. The Vehicle block shows VEP No. and Fuel Type
  for both plates.
- **Mobile locked view**: the expense Vehicle select renders disabled with its
  value; VEP inputs render read-only.

## 5. Migration

`scripts/add-report-vep-columns.ts` (idempotent, `IF NOT EXISTS` per column):

```sql
ALTER TABLE detailing_reports ADD vep_number NVARCHAR(50) NULL;
ALTER TABLE detailing_reports ADD replacement_vep_number NVARCHAR(50) NULL;
ALTER TABLE detailing_reports ADD replacement_fuel_type NVARCHAR(50) NULL;
```

Runs only with explicit sign-off (dev/UAT share GBWH03V; PROD CRMDB01V is a
separate go-live step). Until it runs, the submit route drops the three keys
from the payload after a one-time `sys.columns` check (cached), logging a
`console.error` once, so reports still file.

## 6. Out of scope

- Reading a VEP number from any fleet source (none exists).
- Changing the checklist OBU photo category.
- Backfilling role/plate onto existing expense rows.
- Timesheet / incentive maths (expenses are not incentives).

## 7. Testing (vitest)

- `draftHydration.test.ts`: `forVehicle` round-trip, invalid role → `''`, VEP
  keys restored.
- `page` payload builder extracted to `_lib/buildExpensePayload.ts` + test:
  plate resolution per role, unspecified rows carry no plate.
- Route schema test: `forVehicle` enum, VEP length caps.
- `detailingReportStore.test.ts`: new optional columns appear only when present.
- `insertMobileClaim` split test (pool stub): USER/REPLACEMENT/unspecified
  buckets, remarks format, nulls clear.
- `VehicleExpensesSection.test.tsx`: select options reflect plates and
  `hideReplacement`; locked renders disabled.
- `VehicleSection.test.tsx`: VEP inputs, both fuel types, OBU gone, rows hidden on NONE.
- `detailingCard` mapping test: `replacementFuelType` normalised.
- Job Completed drawer section test: rows with plate rendered.
