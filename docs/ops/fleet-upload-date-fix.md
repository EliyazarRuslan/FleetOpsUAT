# Fleet upload date corruption: impact and correction

> **Status: proposal. Needs owner sign-off. Nothing here has been applied.**
> Every query below is a read-only `SELECT`, run on 2026-11-03 against
> `GBCR_Platform` on `GBWH03V` (shared dev/UAT). No data was changed.

## The bug

Settings → Upload Fleet Sheet (`src/server/imports/fleetUploadImport.ts`)
read text date cells with `new Date(text).toISOString().slice(0, 10)`. On
the SGT server (UTC+8):

| Cell text      | Stored       | Should be    |
|----------------|--------------|--------------|
| `13 Mar 2024`  | `2024-03-12` | `2024-03-13` |
| `23-Apr-26`    | `2026-04-22` | `2026-04-23` |
| `03/04/2026`   | `2026-03-03` | `2026-04-03` |
| `13/03/2026`   | NULL (lost)  | `2026-03-13` |

Real Excel date cells were **not** affected. The workbook reader turns
those into `yyyy-mm-dd` before parsing, and `new Date('yyyy-mm-dd')` is UTC
midnight. Only cells that held a date **as text** were shifted or lost.

The fix is in branch `hotfix/fleet-upload-dates`.

## Where the upload writes dates

Table `fc_fleet_listing`. All nine date columns are `NVARCHAR(100)` holding
ISO text:

`reg_date`, `contract_start_date`, `contract_end_date`, `coe_end`,
`lta_open_date`, `lta_due_date`, `next_servicing_date`, `avp_due_date`,
`last_servicing_date`.

The nightly Maximo sync (`fc_cron_settings.fleet_listing`, `0 2 * * *` SGT,
`fleetListingImport.ts`) **re-writes six of them on every matched row**:
`reg_date`, `contract_start_date`, `contract_end_date`, `coe_end`,
`lta_open_date` and `lta_due_date`. It never updates `next_servicing_date`,
`avp_due_date` or `last_servicing_date` on a matched row. So:

- For a vehicle that is in Maximo, any upload damage to the six
  Maximo-owned columns was overwritten by the next 02:00 sync. It has
  repaired itself.
- `next_servicing_date`, `avp_due_date` and `last_servicing_date`, plus
  every column on vehicles that are **not** in Maximo, keep whatever the
  upload wrote.

## Audit trail and original files

| Source | Finding |
|---|---|
| `fc_audit_log` | No upload entries. `commitUpload` ignores `actorUserId` (`void actorUserId`). Only 15 `fc_fleet_listing` rows exist, all from 8–11 Jun manual edits, and none touch a date field. |
| `audit_logs` | Only SSO login and provisioning events. |
| `import_batches` / `import_rows` | 0 rows. |
| `fc_sync_state` | Maximo sync only (last run 2026-11-03 02:00, 1658 rows). |
| `fc_sharepoint_files` | 232 rows: mobile photos and one voucher PDF. No workbooks. |
| `storage/`, `public/uploads/`, `backups/` | No `.xls*` files. |
| Upload route | Stateless. The workbook is parsed in memory and discarded. |

**The original uploaded workbooks are not retained anywhere**, so an exact
replay from source is not possible from FleetOps alone.

There is one useful baseline: `backups/GBCR_Platform_2026-06-03T04-25-56-576Z/fc_fleet_listing.json`
(1593 rows). It was taken on 3 Jun, before the upload feature shipped on
16 Jun (`491a13a7`).

## When uploads happened

No log exists. The MERGE stamps `updated_at = GETDATE()` and then syncs the
`vehicles` master in the same transaction, which leaves a signature:

- `vehicles`: **1588 rows** with `updated_at` = `2026-08-24 10:51:52`, which
  is not a cron time. This was a full-fleet upload.
- `fc_fleet_listing`: 3 rows still carry that exact timestamp
  (`.670` ms): `SLL3989Y`, `SLL5223K` and `SLP7561A`. These vehicles are
  outside Maximo. The other rows from that upload were re-stamped by later
  02:00 syncs.
- Smaller batches: `vehicles` 2026-07-14 11:41:37 (12 rows), the day bulk
  commit landed (`d730c908`, probably a test upload); and 2026-06-03
  15:01:51 (10 rows), before the feature existed.
- `last_servicing_mileage` holds comma-formatted sheet text (`198,667`) on
  **1460 rows**, against 0 in the June baseline. The scripts strip commas
  and the upload does not, which confirms the 24 Aug upload covered almost
  the whole fleet.

## Impact estimate

Every date cell stored today is ISO. There is no leftover text:

| Column | Non-blank | ISO | Rewritten nightly by Maximo |
|---|---:|---:|:-:|
| `coe_end` | 1664 | 1664 | yes |
| `lta_open_date` | 1639 | 1639 | yes |
| `lta_due_date` | 1639 | 1639 | yes |
| `next_servicing_date` | 1628 | 1628 | **no** |
| `avp_due_date` | 39 | 39 | **no** |
| `last_servicing_date` | 8 | 8 | **no** |
| `reg_date` | 5 | 5 | yes |
| `contract_start_date` | 3 | 3 | yes |
| `contract_end_date` | 3 | 3 | yes |

Comparison with the 3 Jun baseline, for rows present in both. This was done
offline on a SELECT dump; no rows were written.

| Column | Same as baseline | Changed | Exactly −1 day | Day/month swapped (± −1) | Filled from NULL |
|---|---:|---:|---:|---:|---:|
| `next_servicing_date` | 1514 | 4 | 0 | 0 | 30 |
| `coe_end` | 1535 | 6 | **1** | 0 | 29 |
| `lta_open_date` | 1516 | 2 | 0 | 0 | 27 |
| `lta_due_date` | 1516 | 2 | 0 | 0 | 27 |
| `avp_due_date` | 0 | 0 | 0 | 0 | 38 |
| `last_servicing_date` | 0 | 0 | 0 | 0 | 7 |
| `reg_date`, `contract_*` | 0 | 0 | 0 | 0 | 11 |

The four `next_servicing_date` changes all move by years (for example
2020-02-27 → 2027-07-15). They are real updates, not shifts.

**Reading this:**

- **Maximo-owned columns, vehicles in Maximo (1658 rows): no lasting
  impact.** The nightly sync re-wrote them.
- **`next_servicing_date`: no evidence of a shift.** 1514 of 1548 baseline
  values survived a full-fleet upload unchanged, with zero −1-day or
  swapped values. Either the column was unmapped, or the sheet held real
  Excel dates, which were parsed safely.
- **Exposed but unprovable: 38 + 39 + 8 cells.**
  - The 38 vehicles outside the Maximo sync hold 149 non-blank date cells.
  - The 39 `avp_due_date` values and 8 `last_servicing_date` values have no
    baseline.
  - If the source cells were text, each of these could be one day early.
- **One concrete candidate:** `SLP7561A.coe_end` was `2027-06-15` in the
  baseline. The 24 Aug upload wrote `2027-06-14`. The vehicle's
  `reg_date` is `2017-06-15`, so either value is plausible for a COE
  expiry. This is a candidate, not proof.
- `SLL3989Y` and `SLL5223K` from the same upload kept their baseline
  `coe_end`. The upload did not shift every date cell, which suggests the
  sheet's COE column held real dates.

Separately, mobile `detailing_reports.detail_date` (51 rows): 40 match the
submit day, and 0 are day/month-swap candidates. No observed impact from
`parseSafeDate`.

## Proposed correction (not applied)

1. **Deploy the hotfix first**, so that no new upload writes shifted dates.
2. **Do not run a blanket +1 day.** The evidence shows most cells were not
   shifted. A blanket correction would corrupt correct data.
3. **Maximo-owned columns:** nothing to do for vehicles in Maximo.
4. **Re-import from source:** ask the CCE team for the workbook uploaded on
   2026-08-24 around 10:51, or the current master workbook. Re-upload it
   through the fixed importer, mapping only `next_servicing_date`,
   `avp_due_date`, `last_servicing_date` and the 38 non-Maximo vehicles.
   The fixed importer parses day-first and reports any cell it cannot read.
   This is the only exact correction.
5. **If the workbook cannot be found:** a +1-day correction only where it is
   provably shifted. "Provably" means a second source disagrees by exactly
   one day: the 3 Jun baseline, Maximo, or the CCE's confirmation. Today
   that is at most `SLP7561A.coe_end`, and only after the CCE confirms the
   COE expiry. Any such write must be:
   - guarded with `WHERE id = @id AND coe_end = '2027-06-14'`
   - written to `fc_audit_log`
   - run in a transaction with an owner present.
6. Also consider adding an upload audit row (actor, file name, hash, row
   count) so that the next incident has a trail. This is not part of this
   hotfix.

## Queries used (all read-only)

```sql
-- Candidate tables for an upload trail
SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
WHERE TABLE_NAME LIKE '%audit%' OR TABLE_NAME LIKE '%import%' OR TABLE_NAME LIKE '%upload%'
   OR TABLE_NAME LIKE '%sync%' OR TABLE_NAME LIKE '%fleet%' OR TABLE_NAME LIKE '%file%'
ORDER BY TABLE_NAME;

-- Date column types
SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_NAME = 'fc_fleet_listing'
  AND COLUMN_NAME IN ('reg_date','contract_start_date','contract_end_date','coe_end','lta_open_date',
                      'lta_due_date','next_servicing_date','avp_due_date','last_servicing_date',
                      'created_at','updated_at','last_servicing_source');

-- Audit trail
SELECT TOP 80 module, action, record_table, COUNT(*) AS n, MIN(created_at) AS first_at, MAX(created_at) AS last_at
FROM fc_audit_log GROUP BY module, action, record_table ORDER BY n DESC;
SELECT TOP 40 id, user_email, action, module, record_table, record_id, field_name, LEFT(summary, 200) AS summary, created_at
FROM fc_audit_log
WHERE action LIKE '%upload%' OR action LIKE '%import%' OR summary LIKE '%upload%' OR summary LIKE '%import%'
   OR module LIKE '%upload%' OR module LIKE '%import%'
ORDER BY created_at DESC;
SELECT field_name, COUNT(*) AS n FROM fc_audit_log
WHERE record_table = 'fc_fleet_listing'
  AND field_name IN ('reg_date','contract_start_date','contract_end_date','coe_end','lta_open_date',
                     'lta_due_date','next_servicing_date','avp_due_date','last_servicing_date')
GROUP BY field_name;
SELECT id, user_email, record_id, field_name, LEFT(summary, 120) AS summary, CONVERT(varchar(19), created_at, 120) AS created_at
FROM fc_audit_log WHERE record_table = 'fc_fleet_listing' ORDER BY created_at;
SELECT TOP 60 action, entity_type, COUNT(*) AS n, MIN(created_at) AS first_at, MAX(created_at) AS last_at
FROM audit_logs GROUP BY action, entity_type ORDER BY n DESC;
SELECT COUNT(*) AS n FROM import_batches;
SELECT COUNT(*) AS n FROM import_rows;
SELECT * FROM fc_sync_state;
SELECT * FROM fc_cron_settings;
SELECT category, content_type, COUNT(*) AS n FROM fc_sharepoint_files GROUP BY category, content_type ORDER BY n DESC;

-- Write timing
SELECT COUNT(*) AS total, MIN(created_at) AS first_created, MAX(updated_at) AS last_updated FROM fc_fleet_listing;
SELECT TOP 40 CONVERT(date, updated_at) AS day, COUNT(*) AS n FROM fc_fleet_listing
GROUP BY CONVERT(date, updated_at) ORDER BY day DESC;
SELECT TOP 40 CONVERT(date, created_at) AS day, COUNT(*) AS n FROM fc_fleet_listing
GROUP BY CONVERT(date, created_at) ORDER BY day DESC;
SELECT CONVERT(varchar(23), updated_at, 121) AS ts, COUNT(*) AS n FROM fc_fleet_listing
WHERE CONVERT(date, updated_at) <> '2026-11-03'
GROUP BY CONVERT(varchar(23), updated_at, 121) HAVING COUNT(*) >= 2 ORDER BY ts;
SELECT TOP 40 CONVERT(varchar(19), updated_at, 120) AS second, COUNT(*) AS n FROM vehicles
WHERE fleet_source = 'fleet_listing'
GROUP BY CONVERT(varchar(19), updated_at, 120) HAVING COUNT(*) >= 2 ORDER BY second DESC;
SELECT COUNT(*) AS n FROM fc_fleet_listing
WHERE CONVERT(date, updated_at) < (SELECT CONVERT(date, last_synced_at) FROM fc_sync_state WHERE source = 'fleet-listing-maximo');
SELECT COUNT(*) AS n FROM fc_fleet_listing WHERE last_servicing_mileage LIKE '%,%';
SELECT last_servicing_source, COUNT(*) AS n FROM fc_fleet_listing GROUP BY last_servicing_source;

-- Format profile per date column
SELECT c.col, COUNT(*) AS total,
  SUM(CASE WHEN c.v IS NULL OR LTRIM(RTRIM(c.v)) = '' THEN 1 ELSE 0 END) AS blank,
  SUM(CASE WHEN c.v LIKE '[12][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]' AND TRY_CONVERT(date, c.v, 23) IS NOT NULL THEN 1 ELSE 0 END) AS iso,
  SUM(CASE WHEN c.v IS NOT NULL AND LTRIM(RTRIM(c.v)) <> ''
            AND NOT (c.v LIKE '[12][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]' AND TRY_CONVERT(date, c.v, 23) IS NOT NULL)
           THEN 1 ELSE 0 END) AS non_iso
FROM fc_fleet_listing f
CROSS APPLY (VALUES ('reg_date', f.reg_date), ('contract_start_date', f.contract_start_date),
  ('contract_end_date', f.contract_end_date), ('coe_end', f.coe_end), ('lta_open_date', f.lta_open_date),
  ('lta_due_date', f.lta_due_date), ('next_servicing_date', f.next_servicing_date),
  ('avp_due_date', f.avp_due_date), ('last_servicing_date', f.last_servicing_date)) AS c(col, v)
GROUP BY c.col ORDER BY c.col;
-- (same CROSS APPLY, filtered to non-ISO values, grouped by value: returned 0 rows)

-- Snapshot for the offline baseline diff (compared locally to the 3 Jun backup JSON)
SELECT id, reg_date, contract_start_date, contract_end_date, coe_end, lta_open_date, lta_due_date,
       next_servicing_date, avp_due_date, last_servicing_date,
       CONVERT(varchar(19), created_at, 120) AS created_at, CONVERT(varchar(19), updated_at, 120) AS updated_at
FROM fc_fleet_listing;

-- The 24 Aug upload batch and the suspect rows
SELECT id, vehicle_no, reg_date, contract_start_date, contract_end_date, coe_end, lta_open_date, lta_due_date,
       next_servicing_date, avp_due_date, last_servicing_date, last_servicing_mileage,
       CONVERT(varchar(23), updated_at, 121) AS updated_at, CONVERT(varchar(19), created_at, 120) AS created_at
FROM fc_fleet_listing WHERE updated_at >= '2026-08-24 10:51:00' AND updated_at < '2026-08-24 10:53:00';
SELECT TOP 5 * FROM vehicles WHERE vehicle_number = 'SLP7561A';
SELECT id, user_email, action, module, record_id, field_name, LEFT(old_value, 60) AS old_value,
       LEFT(new_value, 60) AS new_value, LEFT(summary, 120) AS summary, CONVERT(varchar(19), created_at, 120) AS created_at
FROM fc_audit_log
WHERE record_id IN ('SLL3989Y','SLL5223K','SLP7561A','GBJ3657J','SLR6166D')
   OR (record_table = 'fc_fleet_listing' AND created_at >= '2026-08-24' AND created_at < '2026-08-25')
ORDER BY created_at;

-- Mobile detailing report dates (parseSafeDate)
SELECT COUNT(*) AS total, SUM(CASE WHEN detail_date IS NULL THEN 1 ELSE 0 END) AS no_date,
  SUM(CASE WHEN detail_date = CAST(submitted_at AS date) THEN 1 ELSE 0 END) AS same_day,
  SUM(CASE WHEN DATEDIFF(day, detail_date, CAST(submitted_at AS date)) = 1 THEN 1 ELSE 0 END) AS one_day_before_submit,
  SUM(CASE WHEN ABS(DATEDIFF(day, detail_date, CAST(submitted_at AS date))) > 7 THEN 1 ELSE 0 END) AS over_7_days_apart
FROM detailing_reports;
SELECT COUNT(*) AS n FROM detailing_reports
WHERE detail_date IS NOT NULL AND DAY(detail_date) <= 12
  AND ABS(DATEDIFF(day, detail_date, CAST(submitted_at AS date))) > 7
  AND ABS(DATEDIFF(day, DATEFROMPARTS(YEAR(detail_date), DAY(detail_date), MONTH(detail_date)), CAST(submitted_at AS date))) <= 2;
```

Timestamps are SQL Server wall-clock time (SGT).
