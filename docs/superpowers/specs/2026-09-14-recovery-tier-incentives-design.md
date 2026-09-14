# Recovery Tier Incentives — design (2026-09-14)

Two new month-level incentives for SRTs on the Employee Monthly Time Record
(Incentives → Timesheet), RECOVERY table only. Rates from the Jan 26 rate
sheet supplied by the user. Decisions taken with the user on 2026-09-14.

## Rules

Both are **flat per month, per SRT**, tiered by that SRT's **own** monthly
count. Effective from payroll month **2026-01**; earlier months pay $0.

### A. Outsource jobs tier

Count = breakdown reports the SRT submitted in the month whose
`towing_vendor` is non-blank (job needed towing = outsourced).

| Count | Amount |
|-------|--------|
| 0 | $0 |
| 1–30 | $8 |
| 31–40 | $4 |
| > 40 | $2 |

### B. Replacement issued tier

Count = breakdown reports the SRT submitted in the month with
`replacement_needed = 1`. The rate sheet heading "After office hour
incentive" is a label only — no time-of-day filter.

| Count | Amount |
|-------|--------|
| 0 | $0 |
| 1–60 | $48 |
| 61–65 | $42 |
| 66–75 | $36 |
| > 75 | $32 |

### Counting basis

- Source: `breakdown_reports` for the SRT's `mobile_user_id`, day =
  `COALESCE(activation_date, CAST(submitted_at AS DATE))` — the same rows and
  date basis the Timesheet already uses for "breakdown jobs", so the tier
  counts agree with the grid.
- Recovery jobs filed through the detailing form (`recoveryFormJobs`) carry no
  towing / replacement fields and are **not** counted.
- Assumption (flagged to user): a filled towing vendor means the tow was
  outsourced.

## Data

No schema change. Rates are constants (same pattern as the $2 / $10 / $20 /
KPI rates): `src/lib/earningsLedger/tiers.ts` exports the two tier tables,
`TIER_EFFECTIVE_FROM = '2026-01'`, and pure `outsourceTierAmount(count, month)`
/ `replacementTierAmount(count, month)`.

Catalogue: idempotent script `scripts/seed-incentive-type-recovery-tiers.ts`
adds RECOVERY rows **"Outsource Jobs Tier"** and **"Replacement Issued Tier"**
to `fc_timesheet_incentive_types` (after "Breakdown incentives"; guarded by
label, nothing deleted). Run on dev now, PROD at go-live.

## Server (`src/server/timesheet`, `src/lib/earningsLedger`)

- `TimesheetDay` gains `outsourceJobs` and `replacementJobs` (per-day counts).
  The breakdown_reports aggregation in `getTimesheet` adds
  `SUM(CASE WHEN NULLIF(LTRIM(RTRIM(br.towing_vendor)), '') IS NOT NULL THEN 1 ELSE 0 END)`
  and `SUM(CASE WHEN br.replacement_needed = 1 THEN 1 ELSE 0 END)`.
- `AutoAmounts` gains `outsourceTierAmount` and `replacementTierAmount`
  (0 for DETAILING). `computeAutoIncentives` receives the month
  (`extras.month`) and sums the day counts for RECOVERY; `autoGross` includes
  both, so `autoNet`, `ledgerMonthNet`, the Pulse month-to-date and the Excel
  table totals pick them up with no further change.
- No new deduction target kind: these are month-level like KPI; deductions
  against them stay on the table footer ("unattributed").

## UI (`src/components/incentives/time-record`)

- `ledger.helpers.ts`: auto keys `outsource` (label contains "outsource") and
  `replacement` (label contains "replacement"), mapped to the new fields.
  Matcher order keeps "breakdown incentive" first.
- "Why this amount": rule sentence stating the tier table and this month's
  count (e.g. "20 outsource jobs so far → Tier 3, $8"), rows = days with a
  non-zero count and their job refs.
- Any amount the CCE keys still wins over AUTO (existing behaviour).
- Statement sheet unchanged (it lists day lines only; KPI is likewise absent).

## Testing

- `tiers.test.ts`: boundaries 0/1/30/31/40/41 and 0/1/60/61/65/66/75/76;
  month before 2026-01 → 0.
- `autoIncentives.test.ts`: RECOVERY sums day counts and pays flat tier;
  DETAILING gets 0; `autoGross` includes both.
- `ledger.helpers.test.ts`: label matching, `autoGross`/`autoCell` for the two
  labels, `whyAmount` rows.
- `timesheet` query change verified via `npx tsc --noEmit`, `npm test`, and
  a manual check of one SRT month on dev (counts vs. raw SQL).

## Out of scope

Editable tier rates in Settings; team-level tiers; after-office-hour filter;
Statement sheet lines for month-level rows.
