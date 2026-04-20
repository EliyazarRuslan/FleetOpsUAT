# VLOOKUP / IMPORTRANGE Map — FleetOps Command Center Source Workbooks

**Scope**: 4 source workbooks under `docs/Google Sheets/`. Inspection was strictly **read-only** on cell-level formulas (`cell.f` from `xlsx` with `cellFormula: true`). Formulas are de-duplicated by pattern (row numbers normalised to `#`) then by source column.

---

## 0. Totals at a Glance

| Workbook | Unique formula patterns | Total formula cells | Internal `VLOOKUP` cells | External `IMPORTRANGE` cells |
|---|---:|---:|---:|---:|
| `CCE fleet Listing.xlsx` | 5,864 | 162,786 | 129,392 | **33,327** |
| `GBCR Detailing List Apr 2026.xlsx` | 0 | 0 | 0 | 0 |
| `Replacement Pool Vehicle Availability List.xlsx` | 172 | 13,543 | 2,883 | **10,660** |
| `Availability As Of 2024.xlsx` | 1,825 | 3,298 | 18 | **3,280** |
| **TOTAL** | **7,861** | **179,627** | **132,293** | **47,267** |

**45 unique external spreadsheet/range targets** discovered. `GBCR Detailing List` is formula-free raw data (rosters + job sheets only).

---

## 1. Formula Inventory (by workbook, deduped per source column)

### 1.1 `CCE fleet Listing.xlsx`

This is the master operational workbook. 33 sheets; the primary table is **`Fleet Listing`** (1,579 vehicle rows), backed by a hidden **`Working`** sheet that pulls from an external **Agreement** workbook via `IMPORTRANGE`.

#### Sheet: `Fleet Listing` (A1:BC1995) — 38 distinct VLOOKUP column patterns

| Target col | Formula (row-normalised) | Source key col | Target sheet | Returned col | Semantic |
|---|---|---|---|---|---|
| B | `VLOOKUP(A#, Working!A:C, 2, false)` | A (VehicleNo) | `Working` | 2 | Customer Name |
| C | `VLOOKUP(A#, Working!A:C, 3, false)` | A | `Working` | 3 | Model |
| D | `VLOOKUP(F#, 'CCE Listing'!A:C, 2, false)` | F (Salesman) | `CCE Listing` | 2 | CCE Customer |
| E | `VLOOKUP(F#, 'CCE Listing'!A:C, 3, false)` | F | `CCE Listing` | 3 | Back-Up CCE |
| F | `VLOOKUP(A#, Working!A:D, 4, false)` | A | `Working` | 4 | Salesman |
| G | `VLOOKUP(A#, Working!A:J, 8, false)` | A | `Working` | 8 | Workshop |
| H | `VLOOKUP(A#, Working!A:J, 9, false)` | A | `Working` | 9 | Accident-To workshop |
| I | `VLOOKUP(A#, Working!A:J, 10, false)` | A | `Working` | 10 | Towing Vendor |
| J | `VLOOKUP(I#, 'CCE Listing'!G:H, 2, false)` | I (Vendor) | `CCE Listing` | 2 | Tow Phone |
| K | `VLOOKUP(A#, Working!A:H, 5, false)` | A | `Working` | 5 | Vehicle Type |
| L | `VLOOKUP($A#, Working!$A:K, 6, false)` | A | `Working` | 6 | RegDate |
| M | `VLOOKUP($A#, Working!$A:H, 7, false)` | A | `Working` | 7 | Contract End Date |
| N | `VLOOKUP(A#, AVP!B:D, 3, false)` | A | `AVP` | 3 | AVP Due Date |
| O | `VLOOKUP(A#, 'LTA Inspection (07 APR 2026)'!A:C, 3, FALSE)` | A | `LTA Inspection` | 3 | LTA Inspection Open Date |
| P | `VLOOKUP(A#, 'LTA Inspection (07 APR 2026)'!A:M, 12, FALSE) - 1` | A | `LTA Inspection` | 12 | LTA Inspection Due Date **(derived: -1 day)** |
| Q | `VLOOKUP($A#, Working!$A:L, 11, false)` | A | `Working` | 11 | Svc Interval Months |
| R | `VLOOKUP($A#, Working!$A:N, 12, false)` | A | `Working` | 12 | Svc Interval KM |
| S | `VLOOKUP(A#, AVP!B:E, 4, false)` | A | `AVP` | 4 | AVP Days to Due |
| T | `VLOOKUP(A#, 'LTA Inspection (07 APR 2026)'!A:D, 4, false)` | A | `LTA Inspection` | 4 | LTA Days to Due **(derived)** |
| U | `VLOOKUP(A#, 'LTA Inspection (07 APR 2026)'!A:I, 9, false)` | A | `LTA Inspection` | 9 | LTA Arranged flag |
| X | `VLOOKUP(B#, 'Servicing Cannot miss'!A:B, 2, false)` | B (Customer) | `Servicing Cannot miss` | 2 | Servicing-cannot-miss flag |
| Y | `VLOOKUP(A#, 'RA FMP'!A:D, 4, false)` | A | `RA FMP` | 4 | DPS / Workshop FMP |
| Z | `VLOOKUP(A#, Working!A:O, 14, false)` | A | `Working` | 14 | No Repl / C&D / Termination |
| AG | `VLOOKUP(A#, VEP!A:G, 7, false)` | A | `VEP` | 7 | VEP Install status |
| AH | `VLOOKUP(A#, Working!A:AE, 31, false)` | A | `Working` | 31 | PIC Contract (Ops Remarks) |
| AJ | `VLOOKUP(A#, 'Accident Backlog'!D:N, 11, false)` | A | `Accident Backlog` | 11 | Most recent CX invoice |
| AK | `VLOOKUP(A#, 'Car Track'!B:B, 1, false)` | A | `Car Track` | 1 | Car-Track existence probe |
| AL | `VLOOKUP(A#, Working!A:S, 19, false)` | A | `Working` | 19 | Vehicle warranty remarks |
| AO | `VLOOKUP(A#, Working!A:AD, 30, false)` | A | `Working` | 30 | User remarks |
| AP..AS | `VLOOKUP(A#, 'Vehicle Key'!A:T, {2..5}, false)` | A | `Vehicle Key` | 2..5 | Key issue status (4 variants) |
| AT | `VLOOKUP(A#, OBU!A:T, 20, false)` | A | `OBU` | 20 | OBU install date |
| AX | `VLOOKUP(A#, (Working!A:R), 18, FALSE)` | A | `Working` | 18 | Type of Vehicle |
| AZ,BB | `VLOOKUP(A#, Working!A:AZ, {14,13}, false)` | A | `Working` | 13,14 | Cost aggregates |

#### Sheet: `OverDue Summary` — 7 patterns, all pointing to `Fleet Listing`

```
VLOOKUP($J#, 'Fleet Listing'!$A:$AC, {4,27,28,29}, false)   // CCE, svc status, next svc date, servicing cannot-miss
VLOOKUP($J#, 'Fleet Listing'!$A:$AE, {30,31,23}, false)      // next svc mileage, svc booked, DPS flag
```

#### Sheet: `LTA Inspection (07 APR 2026)` — 8 patterns

All anchored by `A` (VehicleNo), pulling `'Fleet Listing'!A:…` columns 2,4,12,13,22,27 plus AVP due date. Creates a circular dep with `Fleet Listing` col O/P/T.

#### Sheet: `Accident Backlog` — 7 internal + 1 external pattern

```
VLOOKUP(D#, Working!A:AB, 28, false)         // OD excess
VLOOKUP(D#, Working!A:AC, 29, false)         // TP excess
VLOOKUP(D#, 'Fleet Listing'!A:{B,F,K,AC}, {2,6,11,28,29}, false)   // customer, sale, invoice, next-svc, next-svc-date
IMPORTRANGE(..., "Agreement!F:AR")            // customer name off remote Agreement sheet (136 cells, cached as DUMMYFUNCTION)
```

#### Sheet: `VEP` — 3 internal + 2 external

```
VLOOKUP(B#, K:L, 2, false)    // self-column helpers (K:L, N:O, Q:R in same sheet)
IMPORTRANGE(..., "VEP!B:I") and "VEP to install!A:I"     // live JPJ status from central Agreement workbook
```

#### Sheet: `OBU` — 6 internal + **5 external workbooks** (OBU install trackers)

```
VLOOKUP(A#, Working!A:BQ, 3, false)                     // model
VLOOKUP(A#, Working!A:BR, 6, false)                     // COE ending
VLOOKUP(A#, 'Agent OBU'!A:H, 8, false)                  // agent install date
VLOOKUP(A#, 'Fleet Listing'!A:B, 2, false)              // customer name
// External (cached via IFERROR + __xludf.DUMMYFUNCTION):
IMPORTRANGE("...1ahxWK...", "AutoValue OBU Install!A:G")
IMPORTRANGE("...1nWxYf...", "SM Esteem Install!A:G")
IMPORTRANGE("...1k3YQFg...", "DPS OBU Install!A:G")
IMPORTRANGE("...1DUoU...", "SM Indeco OBU Install!A:G")
IMPORTRANGE("...1DUoU...", "Indeco Raeburn OBU Install!A:G")
IMPORTRANGE("...1PYvlcGY...", "LTA OBU!A:B" and "LTA OBU!A:C")
```

#### Sheet: `Agent OBU`, `Opel Corsa WMirror`, `Accident Repair Done`, `Adbule`, `Car Track`, `AVP`, `Vehicle Key`, `Lorry Speed Limiter`, `RA FMP`, `Lorry Ferry Worker`, `Fuel Calculator`, `Check`, `OBU Working`, `Working Old`

All are derivative: `VLOOKUP(key, 'Fleet Listing'|Working|OBU!…, col, false)` pulling the same master columns. Full pattern list lives in `/tmp/vlookup_report.json` (generated during scan; not committed).

#### Sheet: `Working` (the lynchpin) — 10 internal + 8 external IMPORTRANGEs

```
VLOOKUP(O#, 'CCE Listing'!J:K, 2, false)                // transport code → code
VLOOKUP(A#, 'RA FMP'!A:D, 4, false)                     // DPS FMP
VLOOKUP(A#, 'Fleet Listing'!A:BB, 51, false)            // circular — Working ← Fleet Listing ← Working
VLOOKUP(A#, 'Fleet Listing'!A:AY, {22,24,27,28,50}, …)  // 5× derived cost columns
VLOOKUP(A#, 'Lorry Speed Limiter'!A:F, 6, false)        // speed-limit category

// External Agreement workbook (1PYvlcGY) — 8 distinct ranges:
IMPORTRANGE("Agreement!F:Z")   IMPORTRANGE("Agreement!F:Y")
IMPORTRANGE("Agreement!F:AA")  IMPORTRANGE("Agreement!F:AG")
IMPORTRANGE("Agreement!F:k")   IMPORTRANGE("IDLE!A:AS")
IMPORTRANGE("IDLE!A:AT")       IMPORTRANGE("Idle!A:V")
```

### 1.2 `GBCR Detailing List Apr 2026.xlsx`

**Zero formulas.** 31 daily sheets (`1`..`31`) + `Manpower`. All cells are literal values — detailing job logs are captured by hand. No FK inference possible via formulas; semantic FK must be derived by column heading match (e.g. `Vehicle No` → Vehicle).

### 1.3 `Replacement Pool Vehicle Availability List.xlsx`

| Sheet | Internal VLOOKUPs | External IMPORTRANGE cells |
|---|---|---|
| `Replacement Pool` | 0 | 166 (vs 4 external workbooks) |
| `Closed Rental List` | 0 | 4,727 (vs 2 external workbooks) |
| `Daily Standby for Breakdown` | 1 cached | 1 external QUERY |
| `Daily Replacement Out` | 0 | 1 external QUERY |
| `Parking Location` | 2,882 (`A → 'Replacement Pool'!C:O` cols 5 & 13) | 5,764 |
| `EeHong` | 0 | 1 |

Key external target: spreadsheet **`1-SDEhcYNc8nb3n_jN`** (external "GBCR Fleet Listing" master) — `Fleet Listing!A:AG`, `A:AB`, `A:AY`, `A:AC`, plus `Car Track!B:F`.

### 1.4 `Availability As Of 2024.xlsx`

| Sheet | Internal VLOOKUPs | External IMPORTRANGE cells |
|---|---|---|
| `Available  ST  TD  Workshop` | 0 | 980 (targets 6 unique ranges across 3 workbooks) |
| `LOUST` | 0 | 189 |
| `Long Term ` | 0 | 2,096 |
| `MTM` | 18 (`Agreement!F:G/AL/K`) | 6 |
| `Extracted and Sorted Data` | 0 | 9 |

This workbook is effectively a read-only dashboard onto **`1-SDEhcYNc8nb3n_jN`** (GBCR fleet master) and **`1PYvlcGY…`** (Agreement). It owns no data, only presents remote joins.

---

## 2. Dependency Graph

```mermaid
graph LR
  subgraph Local["CCE fleet Listing.xlsx"]
    FL["Fleet Listing (master)"]
    WK["Working (staging)"]
    OBU["OBU"]
    VEP["VEP"]
    VK["Vehicle Key"]
    AVP["AVP"]
    LTA["LTA Inspection"]
    OS["OverDue Summary"]
    RA["RA FMP"]
    AB["Accident Backlog"]
    CL["CCE Listing (sales map)"]
    CT["Car Track"]
    AO["Agent OBU"]
  end

  subgraph EXT["External Google Sheets (IMPORTRANGE)"]
    AGR["1PYvlcGY — Agreement / Idle / VEP / LTA OBU"]
    FLM["1-SDEhcYNc8nb3n_jN — GBCR Fleet Listing master"]
    OBU1["1ahxWK — AutoValue OBU"]
    OBU2["1nWxYf… — SM Esteem OBU"]
    OBU3["1k3YQFg… — DPS OBU"]
    OBU4["1DUoU — SM Indeco / Raeburn OBU"]
    WIP["19wxbu3Dr… — Opel Stock List WIP"]
    GBD["1981QXZ… — GBCR Detailing Claim Form"]
    HR["1HR… — GBCR Replacement Pool source"]
    PKG["1vQCqZ… — LOU/ST + Available parking"]
  end

  WK -->|VLOOKUP| FL
  FL -->|VLOOKUP| WK
  FL --> CL
  FL --> AVP
  FL --> LTA
  FL --> RA
  OS --> FL
  AB --> FL
  AB --> WK
  VEP --> FL
  OBU --> WK
  OBU --> FL
  OBU --> AO
  VK --> WK
  CT --> WK
  RA --> FL
  RA --> WK

  WK -->|IMPORTRANGE| AGR
  OBU -->|IMPORTRANGE| OBU1
  OBU -->|IMPORTRANGE| OBU2
  OBU -->|IMPORTRANGE| OBU3
  OBU -->|IMPORTRANGE| OBU4
  OBU -->|IMPORTRANGE| AGR
  VEP -->|IMPORTRANGE| AGR
  AB -->|IMPORTRANGE| AGR
  RA -->|IMPORTRANGE| AGR
  VK -->|IMPORTRANGE| AGR

  subgraph Repl["Replacement Pool Vehicle Availability List.xlsx"]
    RP["Replacement Pool"]
    CRL["Closed Rental List"]
    PL["Parking Location"]
  end
  RP -->|IMPORTRANGE| FLM
  RP -->|IMPORTRANGE| AGR
  RP -->|IMPORTRANGE| GBD
  CRL -->|IMPORTRANGE| FLM
  CRL -->|IMPORTRANGE| AGR
  PL -->|IMPORTRANGE| PKG
  PL -->|VLOOKUP| RP

  subgraph Av["Availability As Of 2024.xlsx"]
    AST["Available ST TD Workshop"]
    LO["LOUST"]
    LT["Long Term"]
    MTM["MTM"]
  end
  AST -->|IMPORTRANGE| FLM
  AST -->|IMPORTRANGE| AGR
  AST -->|IMPORTRANGE| HR
  LO -->|IMPORTRANGE| FLM
  LO -->|IMPORTRANGE| AGR
  LT -->|IMPORTRANGE| FLM
  LT -->|IMPORTRANGE| AGR
  MTM -->|IMPORTRANGE| AGR
```

Key observations:

- **`Fleet Listing` ↔ `Working` is circular**: `Working` reads back from `Fleet Listing!A:AY` to compute cost aggregates, while `Fleet Listing` reads `Working!A:…` for customer, model, workshop, etc. This is a classic Sheets anti-pattern masked by FALSE lazy recalc; in a relational model this must become a **one-way**: `Working` is a materialised view off `Agreement` + `Vehicle` ONLY.
- `GBCR Detailing List` has **no formula linkage** to the others. Its `Vehicle` column is the only implicit FK (and is entered by hand, so data-quality risk is high).

---

## 3. External Workbook References (45 unique targets)

| Spreadsheet ID (truncated) | Likely workbook | Ranges referenced | Total cells |
|---|---|---|---:|
| `1PYvlcGY…` | Agreement master (Goldbell rental contracts) | `Agreement!F:AR / F:Z / F:Y / F:AA / F:AG / F:k`, `Idle!A:AS / A:AT / A:V / A:AM`, `VEP!B:I / B:AG`, `VEP to install!A:I`, `VEP!A:K`, `LTA OBU!A:B / A:C`, `Dispose!C:C` | ~21,500 |
| `1-SDEhcYNc8nb3n_jN` | GBCR Fleet Listing (central master) | `Fleet Listing!A:AG / A:AC / A:AY / A:AB / Fleet listing!A:AB / Listing 24!A:AB / Working!A:M / Car Track!B:F` | ~6,500 |
| `1ahxWK…` | AutoValue OBU install log | `AutoValue OBU Install!A:G` | 3,080 |
| `1nWxYf…` | SM Esteem OBU install log | `SM Esteem Install!A:G` | 1,617 |
| `1k3YQFg…` | DPS OBU install log | `DPS OBU Install!A:G` | 3,080 |
| `1DUoU…` | SM Indeco OBU install log (2 sheets) | `SM Indeco OBU Install!A:G`, `Indeco Raeburn OBU Install!A:G` | 6,160 |
| `19wxbu3Dr…` | Opel Stock List WIP | `Stock List WIP!D:P / B:P`, `Sale order list!I / K` | 134 |
| `1981QXZ…` | GBCR Detailing Claim Form | `GBCR Detailing Claim Form!O:O`, `…!AF:AO` | 2 |
| `1HR…` | GBCR Replacement-Pool source | `Replacement Pool!A:n`, `Parking Location!A:B` | 10 |
| `1vQCqZ…` | Central parking / LOU-ST workbook | `LOU/ST!C:O`, `Available / ST / TD / Workshop!C:Q` | 5,764 |
| `1abcDEFgh…` | **Placeholder / broken link** | `JobStatusData!A:B` | 1 |

**Every one of the 47,267 external cells is a Google Sheets `IMPORTRANGE` wrapped in `IFERROR(__xludf.DUMMYFUNCTION(...))`** — the xlsx export captured the last-known cached string value. After migration (once the Sheets are no longer authoritative), **every one of these stops recalculating** — the exported xlsx retains the cached value forever.

---

## 4. FK Recommendations (Prisma)

| # | Source → Target | Rule | Reason |
|---|---|---|---|
| 1 | `Vehicle.vehicleNo` ← `VehicleActivity.vehicleNo` | `onDelete: Restrict` | Vehicle is root; historical activity must never orphan silently. |
| 2 | `Agreement.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Restrict, onUpdate: Cascade` | Replaces `Working!` `IMPORTRANGE("Agreement!F:…")` (customer, dates, status, remarks). |
| 3 | `Agreement.customerId` → `Customer.id` | `onDelete: Restrict` | Replaces `VLOOKUP(B, 'Servicing Cannot miss'!A:B)` and `Fleet Listing!B` customer lookup. |
| 4 | `Customer.cceAccountId` → `CceAccount.id` | `onDelete: SetNull` | Replaces `VLOOKUP(F, 'CCE Listing'!A:C, 2)` and `…, 3)` — salesman→CCE Customer + Back-Up CCE. |
| 5 | `Vehicle.modelId` → `VehicleModel.id` | `onDelete: Restrict` | Model is reference data and must not cascade. Replaces all `Working!A:C col 3` lookups. |
| 6 | `Vehicle.workshopAssignedId` → `Workshop.id` | `onDelete: SetNull` | Replaces `Working!A:J col 8`; workshop can be reassigned without dropping vehicle row. |
| 7 | `Vehicle.accidentWorkshopId` → `Workshop.id` | `onDelete: SetNull` | Replaces `Working!A:J col 9`. Same rationale. |
| 8 | `Vehicle.towingVendorId` → `TowingVendor.id` | `onDelete: SetNull` | Replaces `Working!A:J col 10`; phone is on TowingVendor (replaces col 2 of `CCE Listing G:H`). |
| 9 | `Inspection.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Cascade` | Inspections belong to a vehicle lifecycle. Replaces 8 separate `'LTA Inspection'!A:…` VLOOKUPs. |
| 10 | `AvpRecord.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Cascade` | Same pattern as inspections. Replaces all `AVP!B:…` lookups. |
| 11 | `ObuInstall.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Restrict` | OBU records survive; 7 external OBU workbooks consolidate into one `ObuInstall` table with a `vendor` enum (Agent / AutoValue / SM Esteem / DPS / SM Indeco / Raeburn / LTA). |
| 12 | `VepRecord.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Cascade` | One row per vehicle; replaces `VEP!A:G` lookups + IMPORTRANGE to Agreement VEP. |
| 13 | `AccidentCase.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Restrict` | Accidents outlive vehicle contract changes. Replaces all `Accident Backlog!D:…` VLOOKUPs. |
| 14 | `KeyRecord.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Cascade` | 4 `'Vehicle Key'!A:T` cols collapse into one record per vehicle. |
| 15 | `ServiceSchedule.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Cascade` | Replaces all `Working!A:K/H/N` svc-interval lookups + `RA FMP!A:D`. |
| 16 | `RecallCampaign.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Cascade` | Replaces `Recall Campaign!A:…` back-references to Fleet Listing. |
| 17 | `CarTrack.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: SetNull` | Telematics is optional; unit can be swapped. |
| 18 | `ReplacementOut.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Restrict` | Rental-out history must survive. Replaces `'Replacement Pool'!C:O` + `Closed Rental List` IMPORTRANGEs. |
| 19 | `ParkingAssignment.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Cascade` | One row per vehicle; replaces `Parking Location!A:G` self-lookup + external `LOU/ST!C:O`. |
| 20 | `DetailingJob.vehicleNo` → `Vehicle.vehicleNo` | `onDelete: Restrict` | Replaces hand-typed `Vehicle No` cells in GBCR Detailing List 31 daily sheets. |
| 21 | `Agreement.salesmanId` → `Salesman.id` | `onDelete: SetNull` | Replaces `VLOOKUP(D, Working!A:D, 4)` → Fleet Listing `F:Salesman`. |
| 22 | `SpeedLimiterRule.categoryId` self | (lookup table) | Replaces `'Lorry Speed Limiter'!A:F col 6` — static reference data, no FK to vehicles. |

**One aggregate migration note**: the 7 OBU install Google Sheets (AutoValue, SM Esteem, DPS, SM Indeco, Raeburn, LTA, Agent) consolidate into a single `ObuInstall` table with a `vendor` enum. Current setup is 6,000+ IMPORTRANGE cells just for OBU joins.

---

## 5. Denormalization / App-Side Computation (NOT FKs)

These formulas return derived values. They must **not** become FKs; they become computed columns, materialised views, or runtime selectors.

| Current cell | Formula | Classification | Where to compute |
|---|---|---|---|
| `Fleet Listing!P` (LTA Inspection Due Date) | `VLOOKUP(...col12) - 1` | Date arithmetic | `Inspection.dueDate` column, set at write time |
| `Fleet Listing!S` (AVP Days to Due) | `VLOOKUP(AVP!B:E, 4)` where AVP col 4 = derived | `today - avp.dueDate` | Runtime in API / view |
| `Fleet Listing!T` (LTA Days to Due) | same | Runtime | API |
| `Fleet Listing!V` (Servicing Days to Due) | from Working!T | Runtime | API |
| `Fleet Listing!W` (Servicing Over Due) | Working!U | Runtime boolean | API |
| `Fleet Listing!X` (Servicing Cannot Miss) | `VLOOKUP(B, 'Servicing Cannot miss'!A:B)` | **Pseudo-lookup**: the `'Servicing Cannot miss'!A` column *is* the customer whitelist → this is a `Customer.criticalServicing: Boolean` flag, not a join table |
| `Accident Backlog!V` (No of Rpl Vehicle Days) | `DateReturn - DateOut` | Date arithmetic | DB generated column or API |
| `Working!Q` (Age of Vehicle) | `today - RegDate` | Runtime | API / view |
| `Working!AF / AG` (Avg Mth cost / Actual avg Mth cost) | aggregate-based | Runtime aggregate | API query with SUM/AVG |
| `OBU!I..N` (each vendor Done flag) | 6 vendor-specific `IMPORTRANGE → IFERROR("#N/A","Yes")` | **Boolean projection** over `ObuInstall` | Query `ObuInstall WHERE vendor=X AND vehicleNo=? AND installDate IS NOT NULL`; do not store 6 flags |
| `Replacement Pool` counts (e.g. "Total Replacement out = 41") | `COUNTA` over live range | Runtime aggregate | Dashboard query |
| `Parking Location!B` (Replacement-Pool membership) | VLOOKUP existence probe | Runtime set-membership | API `EXISTS(...)` |
| `Fleet Listing!AK` (With Car Track GPS) | `VLOOKUP(A, 'Car Track'!B:B, 1, false)` → existence | Runtime boolean | API `EXISTS(carTrack WHERE vehicleNo=?)` |

---

## 6. Cutover Risk — Workbooks Heavily Depending on External `IMPORTRANGE`

Ranked by blast radius (cached-value staleness + broken lookups once central sheets are decommissioned):

### CRITICAL

1. **`Availability As Of 2024.xlsx` — `Long Term ` sheet**: 2,096 cached cells, every data column is `IMPORTRANGE` from `1PYvlcGY` Agreement and `1-SDEhcYNc8nb3n_jN` Fleet Listing. It owns **zero** local data. **Impact**: this entire workbook becomes a static snapshot the moment the migration runs; users who open it after cutover will see frozen 2024 values and assume they are live.

2. **`Replacement Pool Vehicle Availability List.xlsx` — `Closed Rental List`**: 4,727 cached `IMPORTRANGE` cells into Fleet Listing + Agreement (2 workbooks). Zero local VLOOKUPs. Same problem — cached values silently go stale.

3. **`CCE fleet Listing.xlsx` — `Working` sheet**: 14,211 IMPORTRANGE cells into the Agreement master (`1PYvlcGY`, 8 distinct ranges). This sheet feeds 30+ downstream sheets in the same workbook via cascaded VLOOKUPs. **If `Working` freezes, every derived column in `Fleet Listing` freezes too.** This is the single biggest blast radius in the corpus.

### HIGH

4. **`CCE fleet Listing.xlsx` — `OBU` + `OBU Working`**: 14,056 cached cells spread across **5 external OBU workbooks** (AutoValue / SM Esteem / DPS / SM Indeco / Raeburn). Each vendor tracks installs in their own sheet and this is the only consolidation point.

5. **`Replacement Pool Vehicle Availability List.xlsx` — `Parking Location`**: 5,764 cached IMPORTRANGE cells from `1vQCqZ…` LOU/ST workbook; plus 2,882 VLOOKUPs back to its own `Replacement Pool` sheet (which itself is externally sourced) — a two-hop fragility chain.

### MEDIUM

6. **`CCE fleet Listing.xlsx` — `VEP`**: 3,198 cached cells referencing two external tabs in Agreement (`VEP!B:I`, `VEP to install!A:I`) — drives vehicle-entry-permit compliance status.

7. **`CCE fleet Listing.xlsx` — `Vehicle Key`**: 1,294 cached cells into `Idle!A:AG` on Agreement. Populates "customer / contract start / status" for key issuance.

### Additional data-integrity alerts

- **Circular**: `Fleet Listing ↔ Working ↔ Agreement (remote)`. A Prisma model must break the cycle by making `Working` a non-persistent query view.
- **Typo reference**: `Check!G2` formula is `VLOOKUP(B#, 'Fleet Listing'!A:AAH, 29, FALSE)` — `AAH` is not a valid range; this cell has been returning `#REF!` or cached wrong values and should be fixed during migration.
- **Broken placeholder**: `Replacement Pool` has one IMPORTRANGE to spreadsheet id `1abcDEFghIjklmnOPQRstuvWXYZ` — a dummy / placeholder ID. The sheet has been shipping with a broken link.
- `Agent OBU` and `OBU Working` contain `VLOOKUP(#REF!, …)` entries for rows 478+ and 1449 — upstream data was deleted; the cached values are stale.

---

## Appendix: How this map was built

1. `xlsx.readFile(path, { cellFormula: true, cellNF: true, sheetStubs: true })` against each of the 4 workbooks.
2. Iterate every `cell` whose `cell.f` matches `/VLOOKUP|XLOOKUP|HLOOKUP|\bLOOKUP\b|INDEX|MATCH|IMPORTRANGE/i`.
3. Normalise each formula by stripping row numbers (`\$?[A-Z]+\$?\d+` → `A#`) so 1,579 per-row copies collapse to one pattern.
4. Classify: `VLOOKUP` (internal), `IMPORTRANGE` (external, cached), `INDEX-MATCH`, `OTHER`.
5. Extract external spreadsheet IDs + sheet ranges via regex `spreadsheets/d/([^/]+)` and `IMPORTRANGE\([^,]+,\s*""([^"]+)""`.

Raw JSON artefact (7,861 pattern records) was inspected under `/tmp/vlookup_report.json` during this scan. No data in the workbooks was modified.
