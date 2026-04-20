# Migration Scripts — Google Sheets → MSSQL Cutover

One-time migration scripts that ingest the legacy Goldbell fleet operations
workbooks (`docs/Google Sheets/*.xlsx`) into the fleetops-command-center
MSSQL database via Prisma. These scripts are **not** part of the runtime
application — they run once, at cutover, and are retained for audit,
reproducibility, and disaster recovery.

## 1. Overview

| Item | Value |
| --- | --- |
| Purpose | Bulk-load legacy Google Sheets into the fleetops MSSQL DB |
| Cadence | One-time cutover (re-runnable in staging) |
| Source | `docs/Google Sheets/*.xlsx` (exported from Google Drive) |
| Target | MSSQL via Prisma client generated from `prisma/schema.prisma` |
| Entry points | `scripts/import/import-*.ts` (run with `npx tsx`) |
| Shared libs | `scripts/import/lib/excel-utils.ts`, `scripts/import/lib/customer-dedup.ts` |

## 2. Prerequisites

Complete these steps **in order** before the first run:

1. Review `prisma/schema.draft.prisma`; merge the approved portions into
   `prisma/schema.prisma`.
2. Regenerate the Prisma client:
   ```bash
   npx prisma generate
   ```
3. Apply the migration to **staging first**:
   ```bash
   npx prisma migrate dev --name migration_from_sheets
   ```
4. Take a fresh database snapshot (full backup + transaction log).
5. Confirm toolchain:
   - Node.js **>= 24**
   - `npm install` run against current `package-lock.json`
6. Verify `.env.local` contains valid `DATABASE_URL` credentials for the
   target environment (staging for the first pass, prod for cutover).

## 3. Script Inventory

### `import-fleet-listing.ts`

Primary importer. Parses the **CCE Fleet** workbook (1 master sheet +
12 sub-sheets) and writes to:

- `Vehicle` (master)
- `LtaInspection`, `AccidentCase`, `VepRecord`, `ObuRecord`,
  `RecallCampaign`, `AdBlueUsage`, `CarTrackRecord`, `AvpRecord`,
  `VehicleKeyRecord`, `CceAssignment`, `FmpRecord`, `VehicleServicing`,
  `SparePartHold`, `ServicingCannotMissRule`, `VehicleCampaign`

Populates the Vehicle table that every downstream script depends on.

### `import-availability.ts`

Parses the **Availability As Of 2024** workbook — all **17 tabs** from
`docs/Google Sheets/Availability As Of 2024.xlsx`. Enriches the master
fleet and seeds the agreement + fleet-bucket tables:

- `Vehicle` (enrichment only — `chassisNo`, `engineNo`, `coeExpiryDate`,
  and related identity/warranty fields layered on top of rows seeded by
  `import-fleet-listing.ts`)
- `RentalAgreement` (table: `fc_rental_agreements`) — populated from the
  workbook's Agreement table
- `VehicleStatus` fleet-bucket snapshots — one per bucket for each of
  the 8 fleet-bucket tabs (e.g. `IN_SERVICE`, `OFF_HIRE`, `ACCIDENT`,
  `WORKSHOP`, `AVAILABLE`, `RETIRED`, `PENDING`, `REPLACEMENT`)

Depends on `import-fleet-listing.ts`: the Vehicle rows must exist before
this script runs, since enrichment is a per-row update keyed on
`vehicleNumber`.

### `import-replacement-pool.ts`

Parses the **Replacement Pool** workbook into:

- `ReplacementPool` (table: `fc_replacement_pool`)
- `ReplacementAssignment`

Customer linkage is **best-effort** (see Known Limitations).

### `import-detailing.ts`

Parses the 31 daily detailing sheets into the workshop planning tables:

- `Job`
- `WorkshopJob`
- `ManpowerPlan`

### VLOOKUP Cascade (All Workbooks)

Every source workbook is riddled with cross-sheet `VLOOKUP` formulas.
Column values that **look** like first-class data (e.g. customer name,
CCE owner, workshop, model) are frequently resolved at read-time from a
lookup sheet elsewhere in the workbook. Implicit FKs (lookup key →
lookup sheet → resolved value) must be mapped before cutover; otherwise
the importer will persist the *formula-resolved* string rather than a
proper FK, and downstream joins will silently drop rows. See
`docs/VLOOKUP_MAP.md` (when available) for the canonical key map before
running any script in commit mode.

## 4. Shared Libraries

| Module | Purpose |
| --- | --- |
| `lib/excel-utils.ts` | Row/sheet readers, type coercion (`parseDate`, `parseNumber`, `parseBool`), error-cell scrubbing (`#N/A`, `#REF!` → `NULL`), header-normalization helpers |
| `lib/customer-dedup.ts` | Fuzzy customer matching: trigram similarity, alias table, deterministic tie-breakers; emits a dedup-report CSV per run |

Both modules are pure TypeScript with no Prisma dependency — safe to unit
test in isolation.

## 5. Run Order (STRICT)

FK constraints require this exact sequence:

| # | Script | Depends on |
| --- | --- | --- |
| 1 | `import-fleet-listing.ts` | — (seeds `Vehicle` from CCE Fleet master) |
| 2 | `import-availability.ts` | `Vehicle` (enriches `Vehicle`, seeds `RentalAgreement` + `VehicleStatus` fleet buckets) |
| 3 | `import-replacement-pool.ts` | `Vehicle` |
| 4 | `import-detailing.ts` | `Vehicle`, may create `WorkshopJob` |

Running out of order will fail with `Foreign key constraint violated on
the constraint: vehicle_id_fkey` or equivalent.

## 6. Usage

Every script supports a `--commit` flag. The **default is dry-run**: the
script parses, validates, and logs but writes nothing.

```bash
# Dry-run (default, writes nothing)
npx tsx scripts/import/import-fleet-listing.ts

# Commit mode (writes to DB)
npx tsx scripts/import/import-fleet-listing.ts --commit
```

Full cutover example:

```bash
npx tsx scripts/import/import-fleet-listing.ts       --commit
npx tsx scripts/import/import-availability.ts        --commit
npx tsx scripts/import/import-replacement-pool.ts    --commit
npx tsx scripts/import/import-detailing.ts           --commit
```

Always run dry-run first in **prod** to surface parsing errors before any
writes occur.

## 7. Validation Checklist

After every script completes in commit mode:

- [ ] **Row counts match source** within ±1% tolerance (non-data rows such
      as spacers, section headers, and totals legitimately skip).
- [ ] **No FK orphans** — run:
      ```sql
      SELECT COUNT(*) FROM lta_inspection li
      LEFT JOIN vehicle v ON v.id = li.vehicle_id WHERE v.id IS NULL;
      ```
      Repeat per child table. Zero is the only acceptable result.
- [ ] **Sample inspection** — `SELECT TOP 5 *` from each affected table,
      compared against the source spreadsheet row-by-row.
- [ ] **Dedup report reviewed** (`scripts/import/out/customer-dedup-*.csv`).
- [ ] Script exit code is `0` and log shows `commit: true`.

## 8. Rollback

Each script appends a run ID tag. To unwind a botched import, restore the
pre-import snapshot where possible. For surgical rollback, delete in
**reverse FK order**:

```sql
-- Leaf tables first
DELETE FROM ad_blue_usage;
DELETE FROM vehicle_campaign;
DELETE FROM spare_part_hold;
DELETE FROM servicing_cannot_miss_rule;
DELETE FROM vehicle_servicing;
DELETE FROM fmp_record;
DELETE FROM cce_assignment;
DELETE FROM vehicle_key_record;
DELETE FROM avp_record;
DELETE FROM car_track_record;
DELETE FROM recall_campaign;
DELETE FROM obu_record;
DELETE FROM vep_record;
DELETE FROM accident_case;
DELETE FROM lta_inspection;
DELETE FROM replacement_assignment;
DELETE FROM fc_replacement_pool;
DELETE FROM manpower_plan;
DELETE FROM workshop_job;
DELETE FROM job;
DELETE FROM vehicle_event;
-- Vehicle last
DELETE FROM vehicle;
```

Wrap in a transaction and verify counts before `COMMIT`.

## 9. Known Limitations

- **Customer dedup is heuristic.** Review the generated dedup report CSV
  before commit. Low-confidence matches default to `NULL` and require
  manual reconciliation.
- **Replacement Pool `Customer` column is 100% blank** in the source
  workbook. The importer parses customer names from the `Remarks`
  free-text field via regex — expect a meaningful miss rate and reconcile
  manually.
- **Excel error cells** (`#N/A`, `#REF!`, `#VALUE!`, `#DIV/0!`) are
  coerced to `NULL`. If the source must retain the error distinction,
  export as text before re-running.
- **Duplicate `vehicleNumber` across sheets**: first-import wins. Prisma
  `upsert` logic preserves the earliest row; subsequent duplicates log a
  warning and are skipped.
- Date columns without an explicit format are parsed using UK-style
  `dd/mm/yyyy`. Mixed formats in a single column will log warnings.

## 10. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `Cannot find module '@prisma/client'` | Prisma client not generated | `npx prisma generate` |
| `Unknown arg 'fleetCategory' in data` | Schema not migrated | `npx prisma migrate dev --name <name>` |
| `Foreign key constraint violated` | Run order wrong | Re-run in the order listed in §5 |
| `Invalid Date` warnings | Mixed date formats in source | Inspect the offending cell; normalise in Excel or extend `parseDate` |
| `ECONNRESET` from SQL Server | VPN / firewall drop | Re-run; scripts are idempotent via upsert |
| `Unique constraint failed on vehicleNumber` | Duplicate rows across sheets | Expected; verify the kept row is the intended one |
| Script hangs at "Loading workbook" | Large `.xlsx` on slow disk | Copy workbook to local SSD and re-run |
| Dedup CSV empty | No fuzzy matches triggered | Confirm source has customer data; check `lib/customer-dedup.ts` thresholds |

For any error not covered above, rerun in dry-run mode with
`DEBUG=import:* npx tsx …` and attach the log to the migration ticket.
