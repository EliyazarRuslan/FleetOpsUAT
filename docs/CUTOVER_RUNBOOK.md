# Fleet Command Center — Cutover Runbook

**Purpose.** One-time migration from the legacy Google Sheets (now exported to Excel workbooks under `docs/Google Sheets/`) to the FleetOps MSSQL database that backs the Command Center application. At the end of this cutover, the Sheets become read-only archives and all operational users transact exclusively in FleetOps.

**Audience.** An ops engineer or release manager running the cutover. Assumes shell access to the app repo, `sqlcmd` installed, and a working Node 24 toolchain via `nvm use`. Does not assume deep app knowledge.

**Target window.** Friday 18:00 SGT → Sunday 18:00 SGT. All timings below are SGT.

**Command notation.** All commands are run from the repo root: `/Users/eliyazar/Documents/MX Project/fleetops-command-center`. Everything marked `TBD` must be resolved by the listed owner before T-1d.

---

## 1. Roles and contacts

| Role | Name | Responsibility |
|------|------|----------------|
| Cutover Lead | TBD (Engineering Manager) | Owns Go/No-Go decision, commands the war room, calls rollback |
| DBA | TBD (Platform Team) | Executes DB snapshot, restore, server-side SQL validation |
| CCE Sign-off | TBD (CCE Ops Lead) | Signs off staging rehearsal and Go-Live, final data owner |
| Ops Comms | TBD (Ops Manager) | Drives user comms on Slack and email, freezes Sheets |
| Fallback Engineer | TBD (Senior Engineer) | Second pair of hands for triage during hypercare |
| On-call SRE | TBD | Infra issues (networking, DNS, app host) |

**War room.** Slack channel `#fleetops-cutover` (TBD, created by Ops Comms at T-7d). Zoom bridge link pinned in the channel.

---

## 2. Pre-cutover timeline (T-7d to T-1d)

### T-7d (Friday before cutover week)

1. **Create the cutover Slack channel** and invite all roles above plus a CCE rep. Pin: runbook URL, Zoom bridge, emergency rollback contact.
2. **Review the VLOOKUP cascade map** before any other T-7d work. Open `docs/VLOOKUP_MAP.md` (produced by the sister analysis agent) and confirm:
   - No external-workbook VLOOKUPs silently feed the workbooks listed in section 10 — anything that references a workbook outside `docs/Google Sheets/` breaks the moment the Sheets are frozen on Friday.
   - Derived columns currently computed by formula (notably **Days Out** and the **Expiry Warning** flags on Availability) are documented as moving from spreadsheet formula to app-side computation. The runbook assumes those columns are recomputed by the app post-import, not carried over as static values from the workbook.
   - Any unmapped VLOOKUP is raised to the Cutover Lead and either (a) resolved by mapping to a Prisma-managed field or (b) explicitly accepted as a known post-cutover manual step before Go/No-Go.
3. **Freeze schema changes on `main`** in GitHub. Merge queue paused; only cherry-picks with Cutover Lead approval.
4. **Deploy current `main` schema to staging** using the app's Prisma pipeline:
   ```bash
   nvm use
   DATABASE_URL="$STAGING_DATABASE_URL" npx prisma migrate deploy
   DATABASE_URL="$STAGING_DATABASE_URL" npx prisma migrate status
   ```
   Expected: `Database schema is up to date!`
5. **Copy the Excel workbooks** from `docs/Google Sheets/` into `docs/Google Sheets/staging-rehearsal-YYYYMMDD/` so the rehearsal uses a frozen snapshot.

### T-5d (Monday of cutover week)

6. **Dry-run every importer against staging.** Each importer supports `--dry-run` (parses, validates, prints row-level warnings, writes nothing). Run in the order the data depends on:
   ```bash
   DATABASE_URL="$STAGING_DATABASE_URL" npx tsx scripts/import/import-fleet-listing.ts --dry-run
   DATABASE_URL="$STAGING_DATABASE_URL" npx tsx scripts/import/import-availability.ts --dry-run
   DATABASE_URL="$STAGING_DATABASE_URL" npx tsx scripts/import/import-replacement-pool.ts --dry-run
   DATABASE_URL="$STAGING_DATABASE_URL" npx tsx scripts/import/import-detailing.ts --dry-run
   ```
   Expected per run: a trailing summary block of the form `rows parsed: N, would insert: X, would update: Y, warnings: Z, errors: 0`. **Any run with `errors > 0` blocks the cutover** until root-caused and either fixed in source data or in the importer.
7. **Capture row counts of current staging DB** for later deltas:
   ```bash
   sqlcmd -S "$STAGING_SERVER" -d fleetops -U "$DBA_USER" -P "$DBA_PASS" -Q \
     "SELECT 'users' t, COUNT(*) n FROM users UNION ALL SELECT 'vehicles', COUNT(*) FROM vehicles UNION ALL SELECT 'jobs', COUNT(*) FROM jobs;"
   ```

### T-3d (Wednesday)

8. **Full staging rehearsal (dress rehearsal).** Treat staging as prod for two hours:
   - Freeze staging: app read-only banner enabled by setting `READ_ONLY_MODE=true` in the staging env and rolling the app deployment.
   - Take a staging snapshot (see section 4, same commands but staging server).
   - Run the four imports `--commit` in the order specified in section 3.
   - Execute every validation query from section 5 against staging.
   - Click through the UI smoke checklist (section 6).
9. **CCE sign-off on staging data.** CCE Ops Lead opens twenty vehicles and twenty rental agreements of their choice in staging and compares against the Excel source. They write `+1 staging data` in `#fleetops-cutover`. **No sign-off = No-Go.**
10. **Backup verification.** DBA restores the previous night's prod snapshot into a throwaway DB and runs:
   ```bash
   sqlcmd -S "$RESTORE_SERVER" -d fleetops_restore_test -U "$DBA_USER" -P "$DBA_PASS" -Q \
     "SELECT COUNT(*) FROM vehicles; SELECT MAX(created_at) FROM import_batches;"
   ```
   Expected: row count within 1% of prod, `MAX(created_at)` within 24 hours of now. Record in `#fleetops-cutover`.

### T-1d (Thursday)

11. **User comms — email.** Ops Comms sends the prepared email (templates in `docs/Google Sheets/README` — TBD owner: Ops Comms) to all CCE users:
    - "From Friday 18:00 SGT the Fleet Listing, Availability, Replacement Pool and Detailing sheets will be read-only."
    - "Monday 09:00 SGT, log in to FleetOps (URL) — use your existing SSO."
12. **Slack pinned message.** Ops Comms pins the same message in `#fleet-ops-users` (TBD).
13. **Confirm on-call schedule.** PagerDuty schedule "fleetops-cutover" (TBD: created by On-call SRE) covers Friday 18:00 → Monday 10:00 SGT with the Fallback Engineer as secondary.
14. **Final Go/No-Go call at 16:00 SGT.** See section 8 for checklist.

---

## 3. Cutover execution (T-0, Friday 18:00 SGT)

Follow this section top to bottom. Do not skip ahead. The Cutover Lead reads each step aloud in the Zoom bridge before execution.

### Step 1 — 18:00: Announce freeze in Slack

Ops Comms posts in `#fleet-ops-users`:

> CUTOVER STARTED — Sheets are now read-only. Do not edit Fleet Listing, Availability, Replacement Pool or Detailing. FleetOps go-live is scheduled for Monday 09:00 SGT. Thread any issues here.

### Step 2 — 18:05: Set all Sheets to view-only

Ops Comms opens each Sheet in Google Drive, Share → General access → Viewer only, and removes all Editor-level entries except the `fleetops-admins@` group. Confirm in Slack with screenshots.

### Step 3 — 18:15: Put the app in read-only mode

```bash
kubectl -n fleetops set env deploy/fleetops-web READ_ONLY_MODE=true
kubectl -n fleetops rollout status deploy/fleetops-web --timeout=120s
```

Expected: `deployment "fleetops-web" successfully rolled out`. Cutover Lead confirms the banner "Maintenance in progress" is visible at the app URL.

### Step 4 — 18:20: Take the production DB snapshot

DBA executes (MSSQL on managed host):

```bash
sqlcmd -S "$PROD_SERVER" -d master -U "$DBA_USER" -P "$DBA_PASS" -Q \
  "BACKUP DATABASE fleetops TO DISK = N'/var/backups/fleetops/fleetops_preCutover_$(date +%Y%m%d_%H%M).bak' WITH INIT, COMPRESSION, CHECKSUM, STATS = 10;"
```

Expected final line: `BACKUP DATABASE successfully processed N pages` with no errors. DBA verifies the `.bak` file exists, records its size, and `shasum -a 256` the file into the Slack channel.

If the prod DB is Azure-managed Postgres (secondary environment), use instead:

```bash
az postgres flexible-server backup create \
  --resource-group fleetops-prod --name fleetops-pg \
  --backup-name "preCutover-$(date +%Y%m%d-%H%M)"
```

### Step 5 — 18:30: Run imports in strict order

Each importer is idempotent on the `external_id` natural keys. Run them one at a time; do not parallelise. Wait for a clean summary before starting the next.

```bash
nvm use
export DATABASE_URL="$PROD_DATABASE_URL"
export IMPORT_OPERATOR="cutover-lead"

npx tsx scripts/import/import-fleet-listing.ts --commit 2>&1 | tee -a cutover.log
npx tsx scripts/import/import-availability.ts --commit 2>&1 | tee -a cutover.log
npx tsx scripts/import/import-replacement-pool.ts --commit 2>&1 | tee -a cutover.log
npx tsx scripts/import/import-detailing.ts --commit 2>&1 | tee -a cutover.log
```

Expected summary block at the end of each invocation:

```
IMPORT COMPLETE
  batch id: <uuid>
  rows parsed: <N>
  inserted: <X>
  updated: <Y>
  skipped: <Z>
  errors: 0
  duration: <seconds>s
```

**If any run reports `errors > 0`, stop. Do not proceed to the next importer.** Escalate to Cutover Lead. Evaluate per the decision matrix in section 7.

### Step 6 — ~19:30: Run validation queries

DBA executes every query in section 5 and pastes the rendered results into `#fleetops-cutover`. Cutover Lead eyeballs each. Anything marked "must be zero" that returns > 0 is a blocker.

### Step 7 — ~20:00: Lift read-only mode on the app

```bash
kubectl -n fleetops set env deploy/fleetops-web READ_ONLY_MODE=false
kubectl -n fleetops rollout status deploy/fleetops-web --timeout=120s
```

### Step 8 — 20:15: UI smoke tests

The Cutover Lead and CCE rep split the smoke URLs in section 6 and tick each off in Slack.

### Step 9 — 21:00: Announce go-live

Ops Comms posts:

> FleetOps is LIVE. Sheets remain read-only archives. Hypercare runs through (date). Any issues: post in `#fleet-ops-users` and tag `@fleetops-oncall`.

---

## 4. Backup and snapshot commands

Take before cutover (step 4) **and** before any rollback (section 7).

**MSSQL full backup:**

```bash
sqlcmd -S "$PROD_SERVER" -d master -U "$DBA_USER" -P "$DBA_PASS" -Q \
  "BACKUP DATABASE fleetops TO DISK = N'/var/backups/fleetops/fleetops_preCutover_$(date +%Y%m%d_%H%M).bak' WITH INIT, COMPRESSION, CHECKSUM, STATS = 10;"
```

**MSSQL restore (rollback — see section 7):**

```bash
sqlcmd -S "$PROD_SERVER" -d master -U "$DBA_USER" -P "$DBA_PASS" -Q \
  "ALTER DATABASE fleetops SET SINGLE_USER WITH ROLLBACK IMMEDIATE; \
   RESTORE DATABASE fleetops FROM DISK = N'/var/backups/fleetops/fleetops_preCutover_YYYYMMDD_HHMM.bak' WITH REPLACE, RECOVERY, STATS = 10; \
   ALTER DATABASE fleetops SET MULTI_USER;"
```

**Azure Postgres snapshot (if applicable):**

```bash
az postgres flexible-server backup create --resource-group fleetops-prod --name fleetops-pg --backup-name "preCutover-$(date +%Y%m%d-%H%M)"
az postgres flexible-server backup list --resource-group fleetops-prod --name fleetops-pg --output table
```

---

## 5. Validation queries (run post-import, step 6)

All queries run via `sqlcmd` against the production DB. Comments explain the expected outcome.

### 5.1 Row counts per table (must be non-zero, must match dry-run+import summary)

```sql
SELECT 'users'                 AS table_name, COUNT(*) AS row_count FROM users
UNION ALL SELECT 'vehicles',                  COUNT(*) FROM vehicles
UNION ALL SELECT 'vehicle_statuses',          COUNT(*) FROM vehicle_statuses
UNION ALL SELECT 'vehicle_servicing',         COUNT(*) FROM vehicle_servicing
UNION ALL SELECT 'jobs',                      COUNT(*) FROM jobs
UNION ALL SELECT 'fc_replacement_assignments', COUNT(*) FROM fc_replacement_assignments
UNION ALL SELECT 'workshop_jobs',             COUNT(*) FROM workshop_jobs
UNION ALL SELECT 'breakdown_cases',           COUNT(*) FROM breakdown_cases
UNION ALL SELECT 'accident_cases',            COUNT(*) FROM accident_cases
UNION ALL SELECT 'import_batches',            COUNT(*) FROM import_batches
UNION ALL SELECT 'import_rows',               COUNT(*) FROM import_rows;
```

Cross-check each count against the sum of `inserted + existing` reported by each importer. A difference > 0.1% requires investigation before go-live.

### 5.2 FK orphan detection (must return zero rows)

```sql
-- vehicle_statuses with no matching vehicle
SELECT vs.id, vs.vehicle_id
FROM vehicle_statuses vs
LEFT JOIN vehicles v ON v.id = vs.vehicle_id
WHERE v.id IS NULL;

-- jobs with no matching vehicle
SELECT j.id, j.vehicle_id
FROM jobs j
LEFT JOIN vehicles v ON v.id = j.vehicle_id
WHERE v.id IS NULL;

-- replacement assignments with no matching vehicle
SELECT r.id, r.vehicle_id
FROM fc_replacement_assignments r
LEFT JOIN vehicles v ON v.id = r.vehicle_id
WHERE v.id IS NULL;

-- import_rows whose batch is missing
SELECT ir.id, ir.batch_id
FROM import_rows ir
LEFT JOIN import_batches ib ON ib.id = ir.batch_id
WHERE ib.id IS NULL;
```

### 5.3 NULL in required columns (must return zero rows)

```sql
SELECT COUNT(*) AS vehicles_missing_vehicle_number FROM vehicles WHERE vehicle_number IS NULL OR LTRIM(RTRIM(vehicle_number)) = '';
SELECT COUNT(*) AS vehicles_missing_plate          FROM vehicles WHERE plate_number IS NULL OR LTRIM(RTRIM(plate_number)) = '';
SELECT COUNT(*) AS users_missing_email             FROM users    WHERE email IS NULL OR LTRIM(RTRIM(email)) = '';
```

### 5.4 Duplicate vehicle numbers (must return zero rows)

```sql
SELECT vehicle_number, COUNT(*) AS copies
FROM vehicles
GROUP BY vehicle_number
HAVING COUNT(*) > 1;
```

### 5.5 Example row-level sanity probe

```sql
SELECT TOP 20 v.vehicle_number, v.plate_number, v.status, v.updated_at
FROM vehicles v
ORDER BY v.updated_at DESC;
```

### 5.6 Import batch audit — one batch per importer expected

```sql
SELECT source, status, rows_total, rows_ok, rows_failed, created_at
FROM import_batches
WHERE created_at >= DATEADD(hour, -6, GETDATE())
ORDER BY created_at;
```

Expected: four rows, one per importer, `status = 'committed'`, `rows_failed = 0`.

### 5.7 Availability workbook — vehicle master enrichment and agreement import

These queries are specific to the Availability importer (step 5, second invocation). They verify the enrichment writes landed on `fc_vehicles` and the Agreement sheet materialised as rows in `fc_rental_agreements`. Table names here follow the Prisma `@@map` values for the Availability-era schema.

```sql
-- Vehicle master enrichment row count check
SELECT COUNT(*) AS vehicles_with_chassis FROM fc_vehicles WHERE chassis_no IS NOT NULL;
-- Expected: ~3000+ after Availability import

-- Rental agreements row count
SELECT COUNT(*) AS total_agreements FROM fc_rental_agreements;
-- Expected: ~1298 (Agreement sheet source)

-- Agreement → Vehicle FK orphan check
SELECT COUNT(*) AS orphan
  FROM fc_rental_agreements a
  LEFT JOIN fc_vehicles v ON a.vehicle_id = v.id
  WHERE a.vehicle_id IS NOT NULL AND v.id IS NULL;
-- Expected: 0

-- Fleet bucket distribution
SELECT fleet_bucket, COUNT(*) AS cnt
FROM fc_vehicle_statuses
WHERE fleet_bucket IS NOT NULL
GROUP BY fleet_bucket
ORDER BY cnt DESC;
-- Expected buckets: LOUST, FLEXAR, MTM, LONG_TERM, STAFF, LIMO, HORIZON, DAILY_STANDBY, AVAILABLE_ST, AVAILABLE_TD, WORKSHOP
```

### 5.8 CCE sign-off sample — twenty most recent agreements

CCE Ops Lead spot-checks this sample against the Agreement sheet in the frozen workbook snapshot. Any mismatch on `customer_name`, `product`, `start_date`, `end_date` or `unit_rate` is a HIGH-severity finding and must be logged in `#fleetops-cutover` before go-live.

```sql
SELECT TOP 20 agreement_number, customer_name, product, start_date, end_date, unit_rate
FROM fc_rental_agreements
ORDER BY start_date DESC;
```

---

## 6. UI smoke test checklist (step 8)

Open each URL in two browsers (Chrome + Safari). Log in as a CCE user and a manager user.

1. `/` — dashboard renders, tiles show non-zero counts
2. `/fleet` — list view, first 50 vehicles visible, search works
3. `/fleet?status=active` — filter applies, URL state persists on refresh
4. `/fleet/<one-known-vehicle-number>` — detail page renders tabs (Overview / Servicing / Jobs / Photos)
5. `/fleet/<vehicle>/edit` — edit form loads, save persists (revert after)
6. `/jobs` — list of jobs, first page loads under 2 s
7. `/jobs/<id>` — detail page, related vehicle linked
8. `/replacements` — replacement pool list, at least one assignment visible, pool counts match `fc_replacement_pool` totals
9. `/bookings` — bookings list renders with at least one page of rows, filter and sort controls work
10. `/rental-agreements` — agreement list renders, opening one agreement shows customer, product, start/end dates, and unit rate consistent with the Agreement sheet (skip only if this route is not yet shipped — confirm with Cutover Lead)
11. `/workshop` — workshop queue renders
12. `/accidents` — accident register loads
13. `/breakdowns` — breakdown cases load
14. `/detailing` — detailing schedule view
15. `/users` — user directory; current user listed
16. `/admin/import-batches` — today's four batches all `committed`
17. `/api/health` — HTTP 200, JSON `{"status":"ok"}`
18. `/api/vehicles?limit=1` — HTTP 200, one record returned
19. `/settings/profile` — logged-in user profile loads
20. Keyboard: tab through `/fleet` — focus ring visible, no traps
21. Mobile (DevTools 375px): `/fleet`, `/fleet/<vehicle>`, `/bookings` and `/rental-agreements` render without horizontal scroll

Any failure at CRIT severity (see matrix) blocks go-live.

---

## 7. Rollback procedures

### 7.1 Decision matrix

| Severity | Example | Action |
|----------|---------|--------|
| **CRIT** | Wrong customer sees another customer's data; FK orphans > 1% of rows; app will not boot; duplicate vehicle_numbers | **Full rollback.** Execute 7.2 immediately, call No-Go to users. |
| **HIGH** | One importer's batch has >5% rows_failed; UI smoke test 1–10 fails | **Partial rollback** of the affected importer (7.3). Cutover Lead decides whether to re-run after a fix or abort. |
| **MED**  | Cosmetic NULLs in optional columns; <1% rows_failed; non-critical UI smoke test fails | **No rollback.** Open a ticket, continue, fix in hypercare. |
| **LOW**  | Minor typography, misaligned field | **No rollback.** Backlog. |

### 7.2 Full rollback (restore snapshot)

1. Ops Comms posts: `ROLLBACK IN PROGRESS — app returning to pre-cutover state.`
2. Re-apply read-only mode:
   ```bash
   kubectl -n fleetops set env deploy/fleetops-web READ_ONLY_MODE=true
   kubectl -n fleetops rollout status deploy/fleetops-web --timeout=120s
   ```
3. Restore the `.bak` taken in step 4 (see section 4, MSSQL restore block).
4. Restart the app:
   ```bash
   kubectl -n fleetops rollout restart deploy/fleetops-web
   kubectl -n fleetops rollout status deploy/fleetops-web --timeout=180s
   ```
5. Ops Comms re-opens the Google Sheets to editor mode.
6. Post-mortem scheduled for Monday 10:00 SGT.

### 7.3 Partial rollback (one importer)

Each importer tags every row with its `import_batches.id`. To undo a single importer's effects:

```sql
DECLARE @batch UNIQUEIDENTIFIER = 'REPLACE-WITH-BATCH-UUID-FROM-IMPORT-SUMMARY';

BEGIN TRAN;

-- remove child rows first to satisfy FKs
DELETE FROM import_rows WHERE batch_id = @batch;
DELETE FROM vehicle_statuses     WHERE source_batch_id = @batch;
DELETE FROM vehicle_servicing    WHERE source_batch_id = @batch;
DELETE FROM workshop_jobs        WHERE source_batch_id = @batch;
DELETE FROM fc_replacement_assignments WHERE source_batch_id = @batch;
DELETE FROM vehicles             WHERE source_batch_id = @batch;
DELETE FROM import_batches       WHERE id = @batch;

-- inspect before commit
SELECT @@ROWCOUNT AS last_delete_count;

-- COMMIT only after a visual review in the Zoom bridge
-- COMMIT TRAN;
-- ROLLBACK TRAN;  -- if anything looks wrong
```

The Cutover Lead must `COMMIT` or `ROLLBACK` explicitly. Do not leave a transaction open. After the partial rollback, re-run only the fixed importer with `--commit` and re-execute section 5 validations.

---

## 8. Go / No-Go checklist (T-1d 16:00 SGT)

All of these must be true before proceeding. Any single `No` is a No-Go.

- [ ] Staging schema deployed cleanly (`migrate status` clean)
- [ ] All four importers dry-run with `errors = 0` on staging
- [ ] Staging rehearsal `--commit` ran clean and validation queries all passed
- [ ] CCE signed off in `#fleetops-cutover` with `+1`
- [ ] Prod backup from the previous night verified by restore test
- [ ] User comms email sent, Slack pinned
- [ ] PagerDuty on-call schedule active, Cutover Lead + Fallback Engineer confirmed
- [ ] Zoom bridge link works, all roles can join
- [ ] No blocking production incidents open
- [ ] This runbook reviewed by DBA and Engineering Manager within the last 24 h

The Go decision is made on the Zoom bridge by the Cutover Lead. Recorded in `#fleetops-cutover` with the message `DECISION: GO` or `DECISION: NO-GO — reason: ...`.

---

## 9. Post-cutover (T+0 to T+14d)

### Hypercare on-call rotation

| Day | Primary | Secondary |
|-----|---------|-----------|
| T+0 (Fri eve) – T+2 (Sun) | Cutover Lead | Fallback Engineer |
| T+3 – T+7 (first week) | Fallback Engineer | TBD Engineer 2 |
| T+8 – T+14 | TBD Engineer 2 | TBD Engineer 3 |

Primary carries the `#fleetops-oncall` pager. Response SLA during hypercare: 15 min acknowledge, 60 min first response.

### Issue intake

- Users report in `#fleet-ops-users`. Ops Comms triages and tags `@fleetops-oncall` for anything above MED.
- Every report creates a ticket in the `FLEETOPS` Jira project (TBD URL). Ticket labels: `cutover`, `hypercare`.
- **Daily standup at 09:15 SGT** on the Zoom bridge for the first 7 days. Cutover Lead chairs. Agenda: new tickets, in-flight, blockers, data anomalies.

### Metrics tracked daily during hypercare

Post the following into `#fleetops-cutover` at 17:00 SGT each day:

```sql
-- errors per day (application logs counterpart)
SELECT CAST(created_at AS DATE) AS day, COUNT(*) AS errors
FROM exception_items
WHERE created_at >= DATEADD(day, -14, GETDATE())
GROUP BY CAST(created_at AS DATE)
ORDER BY day;

-- data quality probes
SELECT COUNT(*) AS vehicles_missing_servicing
FROM vehicles v
WHERE NOT EXISTS (SELECT 1 FROM vehicle_servicing s WHERE s.vehicle_id = v.id);

SELECT COUNT(*) AS jobs_without_owner FROM jobs WHERE assigned_user_id IS NULL;
```

Also track: CCE support tickets opened/closed per day, Sentry error rate vs. 14-day baseline, P95 page-load latency from the app's RUM dashboard.

### Archive the Sheets

Once T+7 has passed with no CRIT/HIGH unresolved issues, Ops Comms moves each workbook under `docs/Google Sheets/` to the Google Drive folder `FleetOps / Archive / Cutover-YYYY-MM` (TBD: Drive link). Folder permissions: CCE group = viewer, fleetops-admins = editor. Leave a README.md in the original location pointing to the archive.

### Two-week retrospective (T+14d)

Cutover Lead schedules a 90-minute retro. Participants: all roles from section 1 plus one CCE user. Agenda:

1. Timeline review (what happened when)
2. What went well
3. What hurt
4. Tickets opened during hypercare, by severity
5. Action items with owners and due dates
6. Update this runbook with lessons learned

Retro notes committed to `docs/retrospectives/cutover-YYYY-MM-DD.md` (TBD: create folder).

---

## 10. Reference — file and command map

| Artefact | Path / Command |
|----------|----------------|
| Source workbooks | `docs/Google Sheets/*.xlsx` |
| Importers | `scripts/import/import-fleet-listing.ts`, `scripts/import/import-availability.ts`, `scripts/import/import-replacement-pool.ts`, `scripts/import/import-detailing.ts` |
| Schema | `prisma/schema.prisma` |
| Migrations | `prisma/migrations/` |
| Cutover log (created at runtime) | `./cutover.log` |
| Related runbooks | `docs/BACKUP_RUNBOOK.md`, `docs/INCIDENT_PLAYBOOK.md`, `docs/DATA_GOVERNANCE.md` |

**Note on importer names.** The script filenames in `scripts/import/` use slightly different names in the repo today (for example `import-fleet-listing.ts` exists as-is; the Availability importer is tracked under TBD owner Engineering Lead and must be finalised before T-5d — it supersedes the previous FMS Forklifts importer which has been retired for this cutover). The Cutover Lead confirms each script path resolves before the T-1d Go/No-Go call.

**Note on VLOOKUP cascade.** `docs/VLOOKUP_MAP.md` is generated by a sister analysis agent and must be checked into the repo before T-7d. See T-7d item 2 for the review protocol. Derived columns (most importantly **Days Out** and **Expiry Warning** flags) must be recomputed in-app after import — they are not persisted from the workbook.
