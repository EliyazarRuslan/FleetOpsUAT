# FleetOps Command Center — SQL Server Backup & Restore Runbook

> **Version:** 1.0 | **Date:** 2026-04-18 | **Owner:** FleetOps Engineering + DBA Team

---

## Overview

FleetOps Command Center relies on **Microsoft SQL Server** hosted on `GBITR01V.goldbell.com.sg` (server name alias: `GBSC01V`). This runbook covers backup strategy, execution commands, verification procedures, and restore workflows for the FleetOps database.

### Recovery Objectives

| Metric | Target | Rationale |
|--------|--------|-----------|
| **RPO** (Recovery Point Objective) | 15 minutes | Maximum acceptable data loss — matches transaction log backup interval |
| **RTO** (Recovery Time Objective) | 1 hour | Maximum time from failure detection to service restoration |

### Databases in Scope

| Database | Purpose | Backup Priority |
|----------|---------|----------------|
| `FleetOps` | Primary application database (Prisma-managed tables + raw MSSQL tables) | **Critical** |
| `GBCR_Platform` | Shared platform database (users table, cross-application data) | **Critical** — shared with GBCR Platform; coordinate with that team |

---

## 1. Backup Strategy

### Schedule

| Backup Type | Frequency | Retention | Window |
|-------------|-----------|-----------|--------|
| **Full** | Nightly at 01:00 SGT | 30 days | ~15-30 min depending on DB size |
| **Differential** | Every 6 hours (07:00, 13:00, 19:00 SGT) | 7 days | ~5-10 min |
| **Transaction Log** | Every 15 minutes | 3 days | ~1-2 min |

### Storage

- Primary backup location: local SQL Server backup directory (e.g., `D:\SQLBackups\FleetOps\`)
- Secondary copy: network share or Azure Blob Storage for offsite redundancy
- Backup files follow naming convention: `FleetOps_{type}_{YYYYMMDD_HHmmss}.bak`

---

## 2. Backup Commands

### Full Backup

```sql
-- Full backup with compression and checksum verification
BACKUP DATABASE [FleetOps]
TO DISK = N'D:\SQLBackups\FleetOps\FleetOps_FULL_$(ESCAPE_NONE(DATE))_$(ESCAPE_NONE(TIME)).bak'
WITH
  COMPRESSION,
  CHECKSUM,
  STATS = 10,
  NAME = N'FleetOps-Full Database Backup',
  DESCRIPTION = N'Nightly full backup of FleetOps database';
GO
```

### Differential Backup

```sql
-- Differential backup (captures changes since last full)
BACKUP DATABASE [FleetOps]
TO DISK = N'D:\SQLBackups\FleetOps\FleetOps_DIFF_$(ESCAPE_NONE(DATE))_$(ESCAPE_NONE(TIME)).bak'
WITH
  DIFFERENTIAL,
  COMPRESSION,
  CHECKSUM,
  STATS = 10,
  NAME = N'FleetOps-Differential Backup';
GO
```

### Transaction Log Backup

```sql
-- Transaction log backup (for point-in-time recovery)
BACKUP LOG [FleetOps]
TO DISK = N'D:\SQLBackups\FleetOps\FleetOps_LOG_$(ESCAPE_NONE(DATE))_$(ESCAPE_NONE(TIME)).trn'
WITH
  COMPRESSION,
  CHECKSUM,
  STATS = 10,
  NAME = N'FleetOps-Transaction Log Backup';
GO
```

### Backup Verification

Always verify immediately after backup:

```sql
-- Verify the most recent backup is readable and intact
RESTORE VERIFYONLY
FROM DISK = N'D:\SQLBackups\FleetOps\FleetOps_FULL_20260418_010000.bak'
WITH CHECKSUM;
GO
```

---

## 3. Restore Procedures

### 3a. Full Restore (Latest State)

Use when restoring to the most recent consistent state using full + differential + logs.

```sql
-- Step 1: Restore the most recent full backup (WITH NORECOVERY to allow further restores)
RESTORE DATABASE [FleetOps]
FROM DISK = N'D:\SQLBackups\FleetOps\FleetOps_FULL_20260418_010000.bak'
WITH
  NORECOVERY,
  REPLACE,
  STATS = 10;
GO

-- Step 2: Restore the most recent differential backup
RESTORE DATABASE [FleetOps]
FROM DISK = N'D:\SQLBackups\FleetOps\FleetOps_DIFF_20260418_130000.bak'
WITH
  NORECOVERY,
  STATS = 10;
GO

-- Step 3: Restore all transaction log backups taken after the differential
RESTORE LOG [FleetOps]
FROM DISK = N'D:\SQLBackups\FleetOps\FleetOps_LOG_20260418_133000.trn'
WITH NORECOVERY;
GO

RESTORE LOG [FleetOps]
FROM DISK = N'D:\SQLBackups\FleetOps\FleetOps_LOG_20260418_134500.trn'
WITH NORECOVERY;
GO

-- ... repeat for each subsequent log backup ...

-- Step 4: Finalize recovery (bring database online)
RESTORE DATABASE [FleetOps]
WITH RECOVERY;
GO
```

### 3b. Point-in-Time Recovery

Use when you need to restore to a specific moment (e.g., just before an accidental data deletion).

```sql
-- Steps 1-2: Same as full restore (restore full + differential with NORECOVERY)

-- Step 3: Restore transaction logs up to the target point in time
RESTORE LOG [FleetOps]
FROM DISK = N'D:\SQLBackups\FleetOps\FleetOps_LOG_20260418_133000.trn'
WITH
  NORECOVERY,
  STOPAT = '2026-04-18T13:42:30';  -- Stop just before the problematic event
GO

-- Step 4: Finalize
RESTORE DATABASE [FleetOps]
WITH RECOVERY;
GO
```

### 3c. Restore to a Different Server (Test/DR)

```sql
-- Restore to a different database name for testing
RESTORE DATABASE [FleetOps_Restored]
FROM DISK = N'\\NetworkShare\SQLBackups\FleetOps\FleetOps_FULL_20260418_010000.bak'
WITH
  MOVE N'FleetOps' TO N'E:\SQLData\FleetOps_Restored.mdf',
  MOVE N'FleetOps_log' TO N'E:\SQLLog\FleetOps_Restored_log.ldf',
  RECOVERY,
  REPLACE,
  STATS = 10;
GO
```

---

## 4. Key Tables to Verify After Restore

After any restore, verify data integrity in these critical tables:

| Table | Verification Query | Expected |
|-------|-------------------|----------|
| `users` | `SELECT COUNT(*) FROM users WHERE status = 'active'` | Matches last known active user count |
| `vehicles` | `SELECT COUNT(*) FROM vehicles` | Matches fleet size (~228+) |
| `vehicle_statuses` | `SELECT COUNT(*) FROM vehicle_statuses WHERE is_current = 1` | One current status per vehicle |
| `jobs` | `SELECT COUNT(*) FROM jobs WHERE status = 'PENDING'` | Non-zero if jobs were in flight |
| `breakdown_cases` | `SELECT COUNT(*) FROM breakdown_cases WHERE status = 'OPEN'` | Compare to pre-failure count |
| `workshop_jobs` | `SELECT COUNT(*) FROM workshop_jobs WHERE status NOT IN ('COMPLETED','CANCELLED')` | Active workshop count |
| `fc_fleet_listing` | `SELECT COUNT(*) FROM fc_fleet_listing` | Matches vehicle import count |
| `fc_customers` | `SELECT COUNT(*) FROM fc_customers` | Customer count is stable |
| `fc_audit_log` | `SELECT TOP 1 * FROM fc_audit_log ORDER BY created_at DESC` | Most recent audit entry is present |

---

## 5. Quarterly Restore Drill

Perform a restore drill every quarter to validate backup integrity and practice the recovery process.

### Drill Checklist

- [ ] Select a backup set (full + differential + logs) from the previous week
- [ ] Run `RESTORE VERIFYONLY` on the full backup file
- [ ] Restore to a test database on a non-production server (see section 3c)
- [ ] Run the verification queries from section 4
- [ ] Connect the FleetOps application to the restored database and verify:
  - [ ] Login works (users table is intact)
  - [ ] Fleet listing loads (fc_fleet_listing is readable)
  - [ ] Command center wallboard renders (all aggregate queries succeed)
  - [ ] Audit log shows historical entries
- [ ] Measure total restore time and compare against 1-hour RTO target
- [ ] Document results: restore duration, any issues found, pass/fail
- [ ] File the drill report in the engineering shared drive

### Drill Schedule

| Quarter | Target Week | Responsible |
|---------|-------------|-------------|
| Q1 | Week 4 of January | DBA + On-call engineer |
| Q2 | Week 4 of April | DBA + On-call engineer |
| Q3 | Week 4 of July | DBA + On-call engineer |
| Q4 | Week 4 of October | DBA + On-call engineer |

---

## 6. Monitoring and Alerts

### Backup Job Monitoring

| Check | Alert Condition | Action |
|-------|----------------|--------|
| Full backup completion | Job does not complete by 02:00 SGT | Page DBA |
| Differential backup completion | Job does not complete within 15 min of schedule | Warn DBA |
| Transaction log backup | Any single failure | Warn DBA |
| Transaction log backup | 2 consecutive failures | Page DBA (RPO at risk) |
| Backup disk space | Below 20% free | Warn DBA — archive old backups |
| `RESTORE VERIFYONLY` | Verification fails | Page DBA — backup may be corrupt |

### SQL Server Agent Job Setup

Configure SQL Server Agent jobs for each backup type:

```sql
-- Check last backup time for all databases
SELECT
  d.name AS database_name,
  MAX(b.backup_finish_date) AS last_backup,
  DATEDIFF(HOUR, MAX(b.backup_finish_date), GETDATE()) AS hours_since_backup,
  CASE b.type
    WHEN 'D' THEN 'Full'
    WHEN 'I' THEN 'Differential'
    WHEN 'L' THEN 'Transaction Log'
  END AS backup_type
FROM sys.databases d
LEFT JOIN msdb.dbo.backupset b ON d.name = b.database_name
WHERE d.name IN ('FleetOps', 'GBCR_Platform')
GROUP BY d.name, b.type
ORDER BY d.name, b.type;
```

---

## 7. Retention Cleanup

Automate cleanup of expired backup files:

```sql
-- Delete backup files older than retention period
-- Run this in a SQL Agent maintenance plan

-- Full backups: retain 30 days
EXECUTE master.dbo.xp_delete_file
  0, N'D:\SQLBackups\FleetOps', N'bak', @OldestDate;

-- Transaction log backups: retain 3 days
EXECUTE master.dbo.xp_delete_file
  0, N'D:\SQLBackups\FleetOps', N'trn', @LogOldestDate;
```

**Retention summary:**

| Type | Retention | Approximate Storage |
|------|-----------|-------------------|
| Full | 30 days | ~30 files |
| Differential | 7 days | ~28 files |
| Transaction log | 3 days | ~288 files |

---

## 8. Emergency Contacts

| Role | Contact | When |
|------|---------|------|
| Primary DBA | {Name / Slack handle} | Backup failures, restore operations |
| Infrastructure | {Name / Slack handle} | Server outages, disk issues |
| FleetOps Engineering Lead | {Name / Slack handle} | Application-level decisions during restore |
| CTO / IT Director | {Name / Slack handle} | Sev-1 escalation |
