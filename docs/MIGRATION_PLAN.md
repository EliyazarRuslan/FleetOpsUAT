# FleetOps Command Center — Excel to MSSQL Migration Plan

**Status:** Draft
**Owner:** Fleet Ops Data Team
**Target cutover:** TBD (see Timeline)
**Scope of this document:** One-time, one-way migration of four Google Sheets / Excel workbooks into the fleetops-command-center MSSQL database via Prisma.

---

## 1. Overview

### Goal

Replace four operationally critical Excel workbooks with the FleetOps Command Center (FCC) MSSQL database as the single source of truth. After cutover, the spreadsheets are frozen and read-only; all creates and updates happen in FCC.

### Scope (in)

- `docs/Google Sheets/CCE fleet Listing.xlsx` — CCE fleet master (33 sheets)
- `docs/Google Sheets/Availability As Of 2024.xlsx` — master fleet availability workbook (17 tabs; active — 2026 dates despite the filename)
- `docs/Google Sheets/GBCR Detailing List Apr 2026.xlsx` — daily detailing jobs + manpower
- `docs/Google Sheets/Replacement Pool Vehicle Availability List.xlsx` — replacement pool roster
- Prisma schema extensions, import scripts, validation, and cutover runbook
- Bridging the two orphaned raw-SQL tables (`fc_replacement_pool`, `bookings`) used by existing UI

### Non-goals

- Ongoing sync or bi-directional replication (workbooks are decommissioned)
- Historical reconstruction of data that is not present in the four source files
- Migrating ad-hoc sheets that are out of operational use (see Source Inventory for skip list)
- Rewriting unrelated UI surfaces — `/replacements` and `/bookings` behavior stays identical from the user's perspective

### Constraints

- **One-time only.** No rollback-to-Sheets workflow is supported after T+14d.
- **UI must not break.** Pages `/replacements` and `/bookings` currently query raw SQL tables that are *not* in `prisma/schema.prisma`. The migration must preserve those routes during and after cutover.
- **Downtime budget:** 2 hours maintenance window on cutover day.
- **Data fidelity:** field-by-field mapping, no silent drops. Unmapped columns land in a `sourceNotes` JSON field.
- **Auditability:** every imported row carries `importBatchId`, `sourceFile`, `sourceSheet`, `sourceRow`.

---

## 2. Source Inventory

### 2.1 `CCE fleet Listing.xlsx`

| Metric | Value |
|---|---|
| Total sheets | 33 |
| Operational sheets in scope | 12 |
| Vehicles (deduped) | ~1,580 |
| Skipped sheets | 21 (archive, pivot/summary, scratchpads) |

In-scope sheets (canonical names to be confirmed during dry run): Master Fleet List, AdBlue Usage Log, Spare Part Hold List, Servicing Cannot Miss, Campaigns/Recalls, Active Units, On-Hire, Off-Hire, Stolen/Written-off, Workshop In, Workshop Out, Insurance Expiry.

Skipped (not imported; archived as read-only references): pivot tables, ad-hoc manager sheets, duplicated month-over-month snapshots.

### 2.2 `Availability As Of 2024.xlsx`

Master fleet availability workbook. Despite the filename, this is the **active** operational source (entries run through 2026). Replaces the decommissioned FMS Forklifts workbook in scope.

| Metric | Value |
|---|---|
| Total tabs | 17 |
| Operational tabs in scope | 13 |
| Skipped tabs | 4 (Write to Maximo, Extracted and Sorted Data, old LT, Report) |

**In-scope tabs:**

| Tab | Rows | Cols | Target |
|---|---|---|---|
| `Vehicle` | 3,778 | 38 | enriches existing `Vehicle` (chassisNo, engineNo, insurerName, COE fields, weights, product type) |
| `Agreement` | 1,298 | 38 | NEW `RentalAgreement` model |
| `Available ST TD Workshop` | — | — | `VehicleStatus` with `fleetBucket = "AVAILABLE_ST_TD_WORKSHOP"` |
| `LOUST` | — | — | `VehicleStatus` with `fleetBucket = "LOUST"` |
| `Flexar` | — | — | `VehicleStatus` with `fleetBucket = "FLEXAR"` |
| `Long Term` | — | — | `VehicleStatus` with `fleetBucket = "LONG_TERM"` |
| `MTM` | — | — | `VehicleStatus` with `fleetBucket = "MTM"` |
| `Staff` | — | — | `VehicleStatus` with `fleetBucket = "STAFF"` |
| `Limo` | — | — | `VehicleStatus` with `fleetBucket = "LIMO"` |
| `Horizon` | — | — | `VehicleStatus` with `fleetBucket = "HORIZON"` |
| `Daily Standby for Breakdown` | — | — | **dedupe against Replacement Pool workbook** — see §2.4 |
| `Legend` | — | — | enum seed data |
| `Status` | — | — | enum seed data |

**Skipped tabs (not imported):** `Write to Maximo`, `Extracted and Sorted Data`, old `LT`, `Report` — all either Maximo export stubs, transient pivot scratchpads, or superseded fleet listings.

**Dedupe note:** `Daily Standby for Breakdown` overlaps with the Replacement Pool workbook. The availability import writes the canonical row; the replacement-pool import skips duplicates on `(plateNumber, standbyDate)`.

### 2.3 `GBCR Detailing List Apr 2026.xlsx`

| Metric | Value |
|---|---|
| Daily job sheets | 31 (one per calendar day) |
| Manpower sheet | 1 |
| Target models | `Job` (daily detailing jobs), `ManpowerPlan` |
| New `Job` fields | ~14 (see schema section) |

### 2.4 `Replacement Pool Vehicle Availability List.xlsx`

| Metric | Value |
|---|---|
| Columns | 29 |
| Rows | 71 |
| Customer column populated | 0% (data lives in `Remarks`) |
| Target | bridge to existing `fc_replacement_pool` raw table, then Prisma-ify |
| Dedupe | rows overlapping Availability `Daily Standby for Breakdown` are skipped on `(plateNumber, standbyDate)` — Availability writes first |

---

## 3. Target Schema Changes

### 3.1 `Vehicle` — new fields

Forklift-specific fields previously listed here (brand, chassisNumber, ltaReg, mastSpec, closedMastHeight, attachmentCode, yearOfReg, yearOfMfg, supplier, condition, inDate, fleetCategory, modelVariant) have been **dropped** — the FMS Forklifts workbook is no longer in scope.

| Field | Type | Nullable | Source | Purpose |
|---|---|---|---|---|
| `chassisNo` | String | yes | Availability `Vehicle` | chassis identifier |
| `engineNo` | String | yes | Availability `Vehicle` | engine identifier |
| `insurerName` | String | yes | Availability `Vehicle` | active insurer |
| `coeExpiryDate` | Date | yes | Availability `Vehicle` | COE expiry |
| `coePrice` | Decimal(12,2) | yes | Availability `Vehicle` | paid COE premium |
| `buyDate` | Date | yes | Availability `Vehicle` | purchase date |
| `orgRegDate` | Date | yes | Availability `Vehicle` | original registration date |
| `ladenWeight` | Int | yes | Availability `Vehicle` | kg |
| `unladenWeight` | Int | yes | Availability `Vehicle` | kg |
| `vehicleLength` | Decimal(6,2) | yes | Availability `Vehicle` | metres |
| `subGroupCode` | String | yes | Availability `Vehicle` | fleet sub-group |
| `franchiseCode` | String | yes | Availability `Vehicle` | franchise/dealer |
| `serviceCode` | String | yes | Availability `Vehicle` | servicing bucket |
| `product` | String | yes | Availability `Vehicle` | product / line code |
| `stockListYn` | Boolean | yes | Availability `Vehicle` | on current stock list |
| `spareUnit` | Boolean | yes | Availability `Vehicle` | flagged spare |
| `obuUnit` | String | yes | Availability `Vehicle` | OBU device id |
| `iuNumber` | String | yes | Availability `Vehicle` | IU number (ERP) |
| `nextInspectDate` | Date | yes | Availability `Vehicle` | next LTA inspection |
| `adBlueTankLitres` | Decimal(6,2) | yes | CCE AdBlue | tank capacity |
| `campaignActive` | Boolean | no (default false) | CCE Campaigns | denormalized flag |
| `sparePartHoldActive` | Boolean | no (default false) | CCE Spare Part Hold | denormalized flag |
| `sourceNotes` | Json | yes | all | unmapped columns captured here |

### 3.2 New models

```prisma
model AdBlueUsage {
  id            String   @id @default(cuid())
  vehicleId     String
  recordedAt    DateTime
  litresAdded   Decimal  @db.Decimal(8, 2)
  odometerKm    Int?
  operator      String?
  sourceFile    String
  sourceSheet   String
  sourceRow     Int
  importBatchId String
  createdAt     DateTime @default(now())

  vehicle Vehicle @relation(fields: [vehicleId], references: [id])

  @@index([vehicleId, recordedAt])
  @@index([importBatchId])
}

model SparePartHold {
  id            String    @id @default(cuid())
  vehicleId     String
  partName      String
  partNumber    String?
  holdReason    String?
  openedAt      DateTime
  closedAt      DateTime?
  status        String    // "OPEN" | "CLOSED" | "CANCELLED"
  sourceFile    String
  sourceSheet   String
  sourceRow     Int
  importBatchId String

  vehicle Vehicle @relation(fields: [vehicleId], references: [id])

  @@index([vehicleId, status])
}

model ServicingCannotMissRule {
  id            String   @id @default(cuid())
  vehicleId     String?  // null = applies to category
  category      String?  // e.g. "fleet:long-term"
  ruleName      String
  intervalKm    Int?
  intervalDays  Int?
  nextDueAt     DateTime?
  severity      String   // "BLOCKER" | "WARNING"
  sourceFile    String
  sourceSheet   String
  sourceRow     Int
  importBatchId String

  vehicle Vehicle? @relation(fields: [vehicleId], references: [id])

  @@index([vehicleId])
  @@index([category])
}

model VehicleCampaign {
  id              String    @id @default(cuid())
  vehicleId       String
  campaignCode    String
  description     String
  openedAt        DateTime
  closedAt        DateTime?
  status          String    // "OPEN" | "IN_PROGRESS" | "COMPLETED"
  manufacturerRef String?
  sourceFile      String
  sourceSheet     String
  sourceRow       Int
  importBatchId   String

  vehicle Vehicle @relation(fields: [vehicleId], references: [id])

  @@index([vehicleId, status])
  @@index([campaignCode])
}

model RentalAgreement {
  id                String    @id @default(cuid())
  agreementNo       String    @unique
  vehicleId         String
  customerId        String?
  agreementType     String    // "LT" | "ST" | "FLEXAR" | "MTM" | "LIMO" | "HORIZON" | "STAFF"
  status            String    // "ACTIVE" | "CLOSED" | "PENDING" | "CANCELLED"
  startDate         DateTime
  endDate           DateTime?
  actualReturnDate  DateTime?
  monthlyRate       Decimal?  @db.Decimal(12, 2)
  depositAmount     Decimal?  @db.Decimal(12, 2)
  branchCode        String?
  driverName        String?
  driverNric        String?
  driverPhone       String?
  remarks           String?
  sourceFile        String
  sourceSheet       String
  sourceRow         Int
  importBatchId     String
  createdAt         DateTime  @default(now())

  vehicle  Vehicle   @relation(fields: [vehicleId], references: [id])
  customer Customer? @relation(fields: [customerId], references: [id])

  @@index([vehicleId, status])
  @@index([customerId])
  @@index([status, endDate])
}
```

### 3.2b `VehicleStatus` — new `fleetBucket` field

Fleet bucket enum sourced from the eight Availability workbook bucket tabs plus the Standby tab.

```prisma
enum FleetBucket {
  AVAILABLE_ST_TD_WORKSHOP
  LOUST
  FLEXAR
  LONG_TERM
  MTM
  STAFF
  LIMO
  HORIZON
  STANDBY          // from Daily Standby for Breakdown
}

// Added to existing VehicleStatus model:
// fleetBucket FleetBucket?
```

Seed values for the enum and status labels come from the workbook's `Legend` and `Status` tabs (enum seed data).

### 3.3 `Job` — new fields for detailing

| Field | Type | Nullable | Source | Purpose |
|---|---|---|---|---|
| `detailPackage` | String | yes | daily sheet | package name (e.g. Premium, Basic) |
| `detailBay` | String | yes | daily sheet | assigned bay |
| `arrivalAt` | DateTime | yes | daily sheet | arrival timestamp |
| `handoverAt` | DateTime | yes | daily sheet | handover timestamp |
| `leadDetailer` | String | yes | daily sheet | lead operator |
| `supportCrew` | String | yes | daily sheet | comma-sep list (raw) |
| `chemicalsUsed` | String | yes | daily sheet | free text |
| `waterUsageLitres` | Int | yes | daily sheet | usage metric |
| `customerRating` | Int | yes | daily sheet | 1–5 rating |
| `reworkRequired` | Boolean | no (default false) | daily sheet | QA flag |
| `reworkReason` | String | yes | daily sheet | QA reason |
| `invoiceRef` | String | yes | daily sheet | billing link |
| `shiftCode` | String | yes | daily sheet | AM/PM/ALL-DAY |
| `sourceSheetDate` | Date | yes | sheet name | calendar day |

### 3.4 New model `ManpowerPlan`

```prisma
model ManpowerPlan {
  id             String   @id @default(cuid())
  planDate       DateTime @db.Date
  shiftCode      String
  role           String
  employeeName   String
  employeeId     String?
  plannedHours   Decimal  @db.Decimal(4, 2)
  actualHours    Decimal? @db.Decimal(4, 2)
  notes          String?
  sourceFile     String
  sourceSheet    String
  sourceRow      Int
  importBatchId  String
  createdAt      DateTime @default(now())

  @@unique([planDate, shiftCode, employeeName])
  @@index([planDate])
}
```

### 3.5 Cross-cutting

Add to `Vehicle`, `Job`, `Customer`, `RentalAgreement`, and all new models:

```prisma
importBatchId String?
sourceFile    String?
sourceSheet   String?
sourceRow     Int?
sourceNotes   Json?
```

Wrapped in a migration that is idempotent — columns are added `NULL`-able so existing rows are unaffected.

---

## 4. Orphaned SQL Tables

Two tables are queried via raw SQL in current handlers but are absent from `prisma/schema.prisma`:

- `fc_replacement_pool` — backs `/replacements`
- `bookings` — backs `/bookings`

### Decision matrix

| Option | Pros | Cons | Recommended for |
|---|---|---|---|
| A. Add models to Prisma, keep column names | Type safety, FK validation, Prisma Studio access | Migration must match existing columns exactly; risk of accidental drift | Both tables |
| B. Keep raw SQL, add `@@map` views only | Zero churn in handlers | No compile-time safety, two sources of truth | Neither |
| C. Consolidate `fc_replacement_pool` into new `ReplacementPoolEntry` model + create view for backward compat | Clean long term | Requires updating `/replacements` handler | `fc_replacement_pool` |
| D. Consolidate `bookings` into existing `Job`/`Reservation` models | Eliminates duplication | Large handler rewrite | `bookings` (phase 2) |

**Recommendation:** Option A now (phase 1) for both tables — introspect the current MSSQL schema with `prisma db pull`, add the generated models to `schema.prisma`, and replace raw SQL call sites incrementally. Option C/D in a follow-up once replacement-pool migration has settled. The Replacement Pool workbook imports straight into `fc_replacement_pool` so `/replacements` continues to work on T+0.

---

## 5. Import Scripts

All scripts under `scripts/migration/` — idempotent, take `--dry-run`, `--batch-id`, `--file` flags, and write a summary report to `.migration/reports/<batchId>.json`.

| # | Script | Input | Reads | Writes | Depends on |
|---|---|---|---|---|---|
| 1 | `import-cce-fleet.ts` | `CCE fleet Listing.xlsx` | 12 operational sheets | `Vehicle`, `AdBlueUsage`, `SparePartHold`, `ServicingCannotMissRule`, `VehicleCampaign` | schema migration applied |
| 2 | `import-availability.ts` | `Availability As Of 2024.xlsx` | `Vehicle` + `Agreement` + 8 bucket tabs + `Daily Standby` + `Legend`/`Status` | enriches `Vehicle`, writes `RentalAgreement`, `VehicleStatus` (with `fleetBucket`), seeds fleet-bucket enum | (1) for vehicle master population |
| 3 | `import-detailing.ts` | `GBCR Detailing List Apr 2026.xlsx` | 31 daily + Manpower | `Job`, `ManpowerPlan`, `Customer` (create-if-missing) | (1) for vehicle FK |
| 4 | `import-replacement-pool.ts` | `Replacement Pool Vehicle Availability List.xlsx` | single sheet | `fc_replacement_pool` (raw table), with `remarks` parser producing candidate `customerId` | Prisma model for `fc_replacement_pool` added; dedupes against Availability `Daily Standby for Breakdown` |

### Run order

```
1. prisma migrate deploy            # schema additions (Vehicle fields, RentalAgreement, VehicleStatus.fleetBucket)
2. import-cce-fleet.ts              # Fleet listing — master Vehicle population
3. import-availability.ts           # enrich Vehicle + VehicleStatus + RentalAgreement
4. import-replacement-pool.ts       # depends on Vehicle; dedupes vs Availability Standby tab
5. import-detailing.ts              # depends on Vehicle FK
```

Each script exits non-zero on validation failure and refuses to run twice with the same `--batch-id` unless `--force` is given.

---

## 6. VLOOKUP Cascade

Every source workbook was originally a Google Sheets/Excel spreadsheet, so every cross-tab reference is a `VLOOKUP` (or `INDEX/MATCH`, or `QUERY`) — i.e. an **implicit foreign key** resolved at cell-evaluation time. Moving this to MSSQL means these implicit relationships must become explicit: either a real FK column, a denormalized value, or a computed column in the app layer. This is the single biggest hidden-risk class in the migration.

### 6.1 Discovery

- **Audit all formulas before cutover.** Export each workbook's formula surface (`=VLOOKUP(...)`, `=XLOOKUP(...)`, `=INDEX(... MATCH(...))`, `=QUERY(...)`, `=IMPORTRANGE(...)`) into a single map.
- Output lives in `docs/VLOOKUP_MAP.md` (may be in progress by a sister agent). Confirm coverage of all four in-scope workbooks **and** any workbook they reference.
- For each formula capture: source tab + cell, target workbook + tab + column, lookup key, the column returned, and whether the formula's result is stored (materialized into a static column downstream) or recomputed live.

### 6.2 Cascade strategy

For each discovered lookup, classify and decide:

| Pattern | Decision | Implementation |
|---|---|---|
| Intra-workbook lookup against a stable dimension (Vehicle, Customer, Status) | Explicit FK in Prisma | Real relation + index |
| Intra-workbook lookup where the downstream cell is effectively frozen | Denormalize on import | Copy value into the row; record provenance in `sourceNotes` |
| Intra-workbook lookup that is a derived metric (e.g. `Days Out`, status-at-date) | Move to app layer | Computed selector / SQL view — **do not** store |
| Cross-workbook lookup (`IMPORTRANGE`, external ref) | **Highest risk** — break at cutover | Materialize last-known value at T-0; post-cutover the app layer owns the join |

### 6.3 External references between workbooks

Cross-workbook references are the highest-risk category. They will silently 404 or return `#REF!` once the source is frozen at T-0, so:

- Enumerate every external reference in the audit pass.
- At T-0 snapshot, freeze each external-ref result into the dependent workbook (paste values) so the dry run sees the same data the import will.
- In the target schema, replace the reference with either a real FK or a computed value — never leave a "soft" cross-workbook link in place.

### 6.4 Post-migration: computed columns move to the app layer

Columns like `Days Out`, `Days Until COE Expiry`, `Current Agreement`, `Active Customer` are formulas today. They must **not** be imported as stored columns:

- Model them as Prisma views, SQL computed columns, or TypeScript selectors.
- Rule of thumb: if a Sheets column has a formula in every row, the target is an expression, not a column.
- Exception: denormalized flags that the app genuinely writes (`campaignActive`, `sparePartHoldActive`, `stockListYn`) remain stored — they're state, not derivations.

### 6.5 Validation tie-in

The dry-run validator (§8) adds a formula-parity pass: for each row imported, re-evaluate any in-scope VLOOKUP in-memory from the imported data and compare to the workbook's frozen cell value. Mismatches above 0.1% abort.

---

## 7. Shared Utilities

Under `scripts/migration/lib/`:

- `excel-date.ts` — converts Excel serial dates (e.g. `45000`) and text dates (`"01/04/2026"`, `"1-Apr-26"`) to `Date`. Handles 1900 leap-year bug. Returns `null` for blank and `"N/A"`.
- `null-coerce.ts` — treats `""`, `"-"`, `"N/A"`, `"TBD"`, `"?"` as `null`. Trims strings. Normalizes whitespace.
- `customer-dedup.ts` — case-insensitive fuzzy match on name + ABN/UEN. Levenshtein threshold 0.92. Returns existing `customerId` or creates new stub with `source = "SHEETS_MIGRATION"`.
- `remarks-parser.ts` — regex-based extraction of candidate customer name, date ranges, and vehicle plate from the Replacement Pool `Remarks` free-text column. Confidence score per extraction.
- `import-runner.ts` — wraps each sheet import in a transaction, emits progress, writes `importBatchId` to every row.
- `vin-normalizer.ts` — trims, uppercases, strips spaces. Used as dedup key.

---

## 8. Dry-Run and Validation Spec

Every script supports `--dry-run`. Validation happens in three passes:

### Pass 1 — Structural

- Header row matches expected columns (tolerant order, strict names)
- No sheet renames since last successful dry run

### Pass 2 — Row-level

| Check | Threshold | Action |
|---|---|---|
| Required field NULL | 0 violations | abort |
| VIN or Plate duplicate within batch | 0 | abort |
| Date out of range (before 2015 or after +5y) | warn only | log |
| Numeric where text found | 0 | abort |
| FK target missing (e.g. vehicle not yet imported) | 0 for hard FKs | abort |

### Pass 3 — Aggregate

- Row counts per sheet match spreadsheet totals ± 0
- Vehicle master final count reconciles to 1,580 ± 5 (investigate outside band)
- No orphaned `AdBlueUsage` / `SparePartHold` / `VehicleCampaign` (FK to `Vehicle`)
- `ManpowerPlan` unique constraint: no duplicate (planDate, shiftCode, employeeName)
- `Job` with `vehicleId` NULL ≤ 2% of total (investigate)

Reports are written to `.migration/reports/<batchId>-validation.json` and surfaced in a summary Markdown.

---

## 9. Cutover Runbook

| Day | Action | Owner |
|---|---|---|
| T-7d | Freeze schema changes on `main`; tag `pre-migration` | Eng Lead |
| T-7d | Dry-run all four scripts against staging DB restored from prod snapshot | Data Eng |
| T-5d | Circulate dry-run report to fleet ops; resolve open data questions | Fleet Ops + Data Eng |
| T-3d | Re-run dry run; confirm zero hard errors | Data Eng |
| T-1d | Communicate freeze window to all Sheets editors; set Sheets to view-only at T-0 | Fleet Ops Mgr |
| T-0   | Take DB snapshot (`fleetops_pre_migration_<ts>`) | DBA |
| T-0   | Apply `prisma migrate deploy` | Data Eng |
| T-0   | Run scripts 1 → 4 in order; each gates on success of previous | Data Eng |
| T-0   | Smoke test: `/fleet`, `/replacements`, `/bookings`, `/jobs`, `/detailing` | QA |
| T-0   | Go/no-go call | Eng Lead |
| T+1d  | Monitor error rates, query latency, user feedback | On-call |
| T+3d  | Reconcile counts vs frozen spreadsheets | Data Eng |
| T+7d  | Revoke Sheets edit access org-wide; archive to read-only Drive folder | Fleet Ops Mgr |
| T+14d | Post-mortem; delete rollback snapshot if all green | Eng Lead |

---

## 10. Rollback Strategy

### Primary

Database snapshot taken at T-0 (`fleetops_pre_migration_<ts>`) is the authoritative rollback point. Retained for 14 days.

### Per-import rollback

Each script records its `importBatchId`. Every row written carries that ID. Rollback SQL:

```sql
DELETE FROM AdBlueUsage              WHERE importBatchId = @batch;
DELETE FROM SparePartHold            WHERE importBatchId = @batch;
DELETE FROM VehicleCampaign          WHERE importBatchId = @batch;
DELETE FROM ServicingCannotMissRule  WHERE importBatchId = @batch;
DELETE FROM ManpowerPlan             WHERE importBatchId = @batch;
DELETE FROM RentalAgreement          WHERE importBatchId = @batch;
DELETE FROM Job                      WHERE importBatchId = @batch;
UPDATE VehicleStatus SET fleetBucket = NULL WHERE importBatchId = @batch;
UPDATE Vehicle SET <new_cols> = NULL WHERE importBatchId = @batch;
DELETE FROM fc_replacement_pool      WHERE import_batch_id = @batch;
```

A `rollback-batch.ts` helper executes the above in a single transaction.

### Trigger criteria

- Any CRITICAL data issue discovered within T+72h (wrong vehicle mapped to wrong customer, financial impact)
- `/replacements` or `/bookings` down for > 30 min with no fast-fix
- Data-fidelity audit shows > 0.5% silent drops

---

## 11. Risks and Mitigations

| # | Risk | Prob | Impact | Mitigation |
|---|---|---|---|---|
| 1 | Sheets column renamed mid-migration | M | H | Freeze Sheets at T-1d; structural pass aborts on mismatch |
| 2 | Excel date ambiguity (DD/MM vs MM/DD) | H | H | `excel-date.ts` locks to DD/MM/YYYY for AU; flag any < 13/13 ambiguous parses |
| 3 | Replacement Pool Remarks unparseable | H | M | Confidence score; low-confidence rows land in `fc_replacement_pool.notes` unmodified |
| 4 | VIN typos cause duplicate Vehicle rows | M | H | `vin-normalizer.ts` + post-import dedup report |
| 5 | `/replacements` or `/bookings` break due to schema change on raw tables | M | H | `prisma db pull` first; additive-only migrations on those tables |
| 6 | FK orphans from detailing jobs (vehicle not in CCE master) | M | M | Script creates placeholder Vehicle with `status = "PENDING_MASTER_REVIEW"` |
| 7 | Manpower planned vs actual hour conflicts | L | M | Both fields nullable; reconciliation report flags mismatches |
| 8 | Customer dedup creates duplicates | M | M | Levenshtein 0.92 threshold + manual review queue |
| 9 | Dry-run passes, production differs | L | H | Restore prod snapshot to staging before final dry run |
| 10 | VLOOKUP cascade mis-discovery (silent FK drift post-cutover) | M | H | Formula audit → `docs/VLOOKUP_MAP.md`; formula-parity pass in validator (§6.5) |
| 11 | Cross-workbook `IMPORTRANGE` breaks at T-0 freeze | H | H | Enumerate in audit; materialize last-known values at T-0; replace with FK or computed column |
| 12 | Availability `Daily Standby` duplicates Replacement Pool | H | M | Dedupe on `(plateNumber, standbyDate)` in replacement-pool import; Availability writes first |

---

## 12. Timeline

Four phases. Elapsed time assumes one data engineer + part-time fleet-ops reviewer.

| Phase | Work | Duration |
|---|---|---|
| 1. Schema + utilities | Prisma migration (incl. `RentalAgreement`, `FleetBucket`), shared utils, `prisma db pull` for orphan tables, VLOOKUP audit | 3 days |
| 2. Import scripts | Four scripts, unit tests, dry-run against staging | 5 days |
| 3. Validation + UAT | Dry-run reports reviewed with fleet ops, issues resolved | 4 days |
| 4. Cutover + stabilize | Execute runbook, T+14d monitoring | 3 days active + 14 days monitoring |

**Total active engineering:** ~15 working days. **Calendar time including reviews and scheduling:** ~4 weeks.

**Scope-change note.** The Availability workbook (17 tabs, 13 in scope) replaces the FMS Forklifts workbook (previously 4 sheets). Availability adds minor work — an additional Prisma model (`RentalAgreement`), a new enum (`FleetBucket`), and ~19 Vehicle enrichment columns — but it is materially simpler than CCE Fleet Listing (33 tabs). Effort removed by dropping FMS roughly equals effort added by Availability, so **net scope change is neutral** and the ~15-day estimate stands.

---

## 13. Open Questions

| # | Question | Owner | Blocks |
|---|---|---|---|
| 1 | Confirm the 12 operational sheets (of 33) in `CCE fleet Listing.xlsx` | Fleet Ops Mgr | Phase 1 |
| 2 | Is `fc_replacement_pool` accepting writes from any source other than the `/replacements` UI? | Backend Lead | Phase 1 |
| 3 | Should we consolidate `bookings` into `Job` now, or defer to phase 2? | Product | Phase 2 scope |
| 4 | Customer records for replacement pool — accept remarks-parsed stubs, or require manual backfill before cutover? | Fleet Ops Mgr | Phase 3 |
| 5 | Retention policy for `importBatchId` metadata columns after T+30d — keep, archive, or drop? | DBA | Post-cutover |
| 6 | Availability `Agreement` vs existing `bookings` raw table — is there overlap, or are these disjoint concerns? | Backend Lead + Fleet Ops | Phase 1 |
| 7 | Is a vehicle ever in more than one Availability bucket tab simultaneously? (affects `fleetBucket` cardinality) | Fleet Ops Mgr | Phase 1 |
| 8 | Manpower employee IDs — are they authoritative in HR system, or only in the sheet? | HR + Fleet Ops | Phase 2 |
| 9 | Will the four workbooks receive any last-minute edits during T-7d to T-0? | Fleet Ops Mgr | Phase 4 |
| 10 | Does `docs/VLOOKUP_MAP.md` cover all `IMPORTRANGE` / cross-workbook references, or only intra-workbook lookups? | Data Eng | Phase 1 |

---

## Appendix A — Referenced paths

- `prisma/schema.prisma`
- `scripts/migration/import-cce-fleet.ts`
- `scripts/migration/import-availability.ts`
- `scripts/migration/import-detailing.ts`
- `scripts/migration/import-replacement-pool.ts`
- `scripts/migration/lib/excel-date.ts`
- `scripts/migration/lib/null-coerce.ts`
- `scripts/migration/lib/customer-dedup.ts`
- `scripts/migration/lib/remarks-parser.ts`
- `scripts/migration/lib/vin-normalizer.ts`
- `scripts/migration/lib/import-runner.ts`
- `scripts/migration/rollback-batch.ts`
- `docs/VLOOKUP_MAP.md`
- `docs/Google Sheets/CCE fleet Listing.xlsx`
- `docs/Google Sheets/Availability As Of 2024.xlsx`
- `docs/Google Sheets/GBCR Detailing List Apr 2026.xlsx`
- `docs/Google Sheets/Replacement Pool Vehicle Availability List.xlsx`
