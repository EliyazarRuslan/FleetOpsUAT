# FleetOps Command Center — Incident Response Playbook

> **Version:** 1.0 | **Date:** 2026-04-18 | **Owner:** FleetOps Engineering

---

## 1. Detection

Incidents are detected through three channels:

| Channel | Examples | Expected Response |
|---------|----------|-------------------|
| **Automated alerts** | SLO burn-rate alert, Fabric sync failure, health-check timeout | Immediate triage |
| **User reports** | Operations staff reports wallboard freeze, dispatch board not updating | Triage within 15 min |
| **Monitoring dashboards** | Elevated error rates, latency spikes, socket disconnection count | On-call review within 30 min |

### Key signals to watch

- Structured log error rate spike (filter `level: "error"` in log aggregator)
- Socket.IO `connection_error` or `disconnect` event count exceeding 10/minute
- `withMetrics()` duration logs showing p95 > SLO threshold
- Fabric sync returning `success: false` in `FabricSyncResult`
- MSSQL connection pool errors (`writePool` or `readPool` failures in `src/lib/db.ts`)

---

## 2. Triage

### Severity classification

Refer to the severity table in `docs/SLO.md`. Quick decision tree:

```
Is the entire platform unreachable or is there a data breach?
  YES → Sev-1
  NO  → Is an SLO actively being breached or is service visibly degraded?
    YES → Sev-2
    NO  → Is there a non-trivial issue that affects a subset of users?
      YES → Sev-3
      NO  → Sev-4
```

### First responder checklist (first 5 minutes)

1. **Acknowledge** the alert in the alerting system
2. **Classify** severity using the decision tree above
3. **Open** an incident channel (Slack: `#fleetops-incidents`)
4. **Assign** roles: Incident Commander, Technical Lead, Communications Lead
5. **Begin** investigation (see scenario-specific steps below)

---

## 3. Response Roles

| Role | Responsibility | Filled By |
|------|---------------|-----------|
| **Incident Commander (IC)** | Owns the incident end-to-end. Makes escalation decisions. Coordinates between roles. | On-call engineer or engineering lead |
| **Technical Lead** | Diagnoses root cause, implements fixes, validates recovery | Senior engineer with system access |
| **Communications Lead** | Posts status updates to internal channels and stakeholders | Product manager or designated engineer |

### Escalation path

```
On-call engineer (15 min) → Engineering Lead (30 min) → CTO / IT Director (1 hr)
```

For Sev-1 incidents, escalate to Engineering Lead immediately.

---

## 4. Communication Templates

### Sev-1 / Sev-2 — Initial notification (Slack / Email)

```
[INCIDENT] FleetOps Command Center — {Severity}

Status: INVESTIGATING
Impact: {Brief description of what users are experiencing}
Start time: {ISO timestamp}
Incident commander: {Name}

We are actively investigating. Next update in 15 minutes.
```

### Status update (every 15 min for Sev-1, every 30 min for Sev-2)

```
[UPDATE] FleetOps Incident — {Severity}

Status: {INVESTIGATING | IDENTIFIED | MITIGATING | RESOLVED}
Summary: {What we know so far}
Current action: {What we are doing right now}
ETA to resolution: {Estimate or "unknown"}

Next update in {15 | 30} minutes.
```

### Resolution notification

```
[RESOLVED] FleetOps Incident — {Severity}

Resolved at: {ISO timestamp}
Duration: {X hours Y minutes}
Impact: {Summary of affected users/services}
Root cause: {One-line summary}

Post-mortem will be published within 48 hours.
```

---

## 5. Common Scenarios

### Scenario 1: Database Connection Failure

**Symptoms:** All API endpoints return 500. Structured logs show `DB_SERVER` or `PLATFORM_SERVER` connection errors. Both `writePool` and `readPool` fail to connect.

**Investigation steps:**

1. Check MSSQL server status on `GBITR01V.goldbell.com.sg`:
   ```sql
   -- From any SQL client with admin access
   SELECT @@SERVERNAME, @@VERSION;
   ```
2. Verify network connectivity from the app server:
   ```bash
   telnet GBITR01V.goldbell.com.sg 1433
   ```
3. Check environment variables are set: `DB_SERVER`, `DB_PASSWORD`, `PLATFORM_SERVER`, `PLATFORM_PASSWORD`
4. Check connection pool health in logs — look for `pool.on('error')` events
5. Check if the SQL Server has reached max connections

**Resolution:**

- If server is down: coordinate with DBA / infrastructure team to restart
- If credentials expired: rotate `DB_PASSWORD` / `PLATFORM_PASSWORD` in environment config and restart the app
- If connection pool exhausted: restart the Node.js process to clear stale pools
- If network issue: check VPN / firewall rules between app server and `GBITR01V`

---

### Scenario 2: API Latency Spike

**Symptoms:** `withMetrics()` logs show duration > 1000ms. Users report slow page loads. SLO-2 or SLO-3 burn rate increasing.

**Investigation steps:**

1. Check which endpoints are slow — filter structured logs by `duration > 1000`
2. Check MSSQL query performance:
   ```sql
   -- Find long-running queries
   SELECT TOP 10 r.session_id, r.start_time, r.status, r.command,
          t.text AS query_text, r.total_elapsed_time / 1000 AS elapsed_sec
   FROM sys.dm_exec_requests r
   CROSS APPLY sys.dm_exec_sql_text(r.sql_handle) t
   WHERE r.total_elapsed_time > 5000
   ORDER BY r.total_elapsed_time DESC;
   ```
3. Check if Prisma queries are causing N+1 issues (look for repeated `findUnique` in logs)
4. Check Node.js event loop — if blocked, all endpoints degrade simultaneously
5. Check `fc_fleet_listing` view performance (most common slow query source due to no pagination default)

**Resolution:**

- If query slow: add missing indexes, review query plan, add `OFFSET/FETCH` limits
- If N+1: batch queries using `findMany` with `where: { id: { in: [...] } }`
- If event loop blocked: identify synchronous operations (CPU-heavy JSON parsing, crypto) and move to worker threads
- If connection pool saturated: increase `pool.max` in `src/lib/db.ts` config

---

### Scenario 3: Socket.IO Disconnection Storm

**Symptoms:** Multiple clients lose real-time updates simultaneously. Command center wallboard stops refreshing. `socket.disconnect` events spike.

**Investigation steps:**

1. Check Socket.IO server process (runs on port 3001 via `server.ts`):
   ```bash
   lsof -i :3001
   ```
2. Check server memory and CPU — Socket.IO in-memory state grows with connected clients
3. Check if a deploy/restart killed the Socket.IO process without graceful shutdown
4. Check browser console on affected clients for `transport close` or `ping timeout` errors
5. Check reverse proxy / load balancer configuration for WebSocket support

**Resolution:**

- If process crashed: restart via `node server.ts` or the process manager
- If memory exhaustion: increase server memory, add connection limits, implement Redis adapter for horizontal scaling
- If proxy issue: ensure `Upgrade` and `Connection` headers are forwarded for WebSocket handshake
- For immediate relief: clients will auto-reconnect; if not, instruct users to refresh their browser

---

### Scenario 4: AI Endpoint Abuse / Budget Overrun

**Symptoms:** `POST /api/ai/chat`, `GET /api/ai/forecast`, `GET /api/ai/anomalies`, or `GET /api/ai/maintenance` showing elevated request counts. API provider billing spikes.

**Investigation steps:**

1. Check rate limiter state — the `checkRateLimit()` function in `src/lib/rate-limit.ts` should throttle
2. Review structured logs for AI endpoints:
   ```
   filter: module="api" AND message LIKE "%/api/ai/%"
   ```
3. Check if a single user/IP is generating disproportionate traffic
4. Check current API provider usage dashboard (OpenAI/Anthropic billing page)

**Resolution:**

- If rate limiter failing: fix rate limit configuration, restart to clear in-memory state
- If legitimate overuse: tighten per-user limits for AI endpoints
- If abuse: temporarily disable the endpoint by returning 503, block the offending IP/user
- If budget exceeded: disable AI features via environment variable toggle until budget is approved
- Long-term: implement per-user daily/monthly AI request quotas

---

### Scenario 5: Fabric Sync Failure

**Symptoms:** `POST /api/fabric/sync` returns `success: false`. Vehicle master data becomes stale. New vehicles from Maximo do not appear in the fleet listing.

**Investigation steps:**

1. Check the `FabricSyncResult` error details in structured logs
2. Verify Fabric SQL analytics endpoint connectivity:
   ```bash
   # Check FABRIC_SQL_ENDPOINT is reachable
   telnet $FABRIC_SQL_ENDPOINT 1433
   ```
3. Check if the Fabric workspace token / credentials have expired
4. Verify the Maximo mirrored database (`FABRIC_MX_DATABASE`) schema has not changed
5. Check if the source Maximo tables have unexpected NULL/empty data

**Resolution:**

- If credentials expired: regenerate Fabric workspace token, update `FABRIC_SQL_ENDPOINT` env vars
- If schema changed: update `src/server/fabric/types.ts` (`FabricVehicleRow`) to match new columns
- If transient network failure: re-trigger sync manually via `POST /api/fabric/sync`
- If data quality issue: add validation/fallback in `src/server/fabric/sync.ts` `clean()` function
- Alert SLO-6 fires on 2 consecutive failures — do not ignore even if one sync succeeds

---

### Scenario 6: Upload Storage Full

**Symptoms:** Photo uploads for inspections fail. `POST /api/uploads` returns 500. `POST /api/inspections/{id}/photos` fails.

**Investigation steps:**

1. Check disk usage on the `storage/` directory:
   ```bash
   du -sh storage/
   df -h .
   ```
2. Check if old inspection photos are being retained beyond policy
3. Check file system permissions on the `storage/` directory

**Resolution:**

- If disk full: archive or delete old uploads per the retention policy (see `DATA_GOVERNANCE.md`)
- If permissions issue: fix ownership (`chown`) on the `storage/` directory
- Preventive: set up disk usage monitoring with alert at 80% capacity
- Long-term: migrate to object storage (S3/Azure Blob) to eliminate local disk dependency

---

## 6. Post-mortem Template

After every Sev-1 or Sev-2 incident, publish a post-mortem within 48 hours.

```markdown
# Post-mortem: {Incident Title}

**Date:** {YYYY-MM-DD}
**Severity:** {Sev-1 | Sev-2}
**Duration:** {Start time} — {End time} ({total duration})
**Incident Commander:** {Name}
**Author:** {Name}

## Summary

{2-3 sentence summary of what happened and its impact}

## Timeline (all times SGT)

| Time | Event |
|------|-------|
| HH:MM | {Alert fired / user report received} |
| HH:MM | {Investigation started} |
| HH:MM | {Root cause identified} |
| HH:MM | {Mitigation applied} |
| HH:MM | {Service fully restored} |

## Impact

- **Users affected:** {Number or description}
- **SLOs breached:** {Which SLOs and by how much}
- **Error budget consumed:** {Percentage}
- **Data impact:** {Any data loss or corruption — or "None"}

## Root Cause

{Detailed technical explanation of why the incident occurred}

## Contributing Factors

- {Factor 1 — e.g., missing monitoring for X}
- {Factor 2 — e.g., deployment without canary}
- {Factor 3 — e.g., outdated runbook}

## Resolution

{What was done to resolve the incident}

## Action Items

| Priority | Action | Owner | Due Date | Status |
|----------|--------|-------|----------|--------|
| P0 | {Immediate fix to prevent recurrence} | {Name} | {Date} | {Open/Done} |
| P1 | {Monitoring improvement} | {Name} | {Date} | {Open/Done} |
| P2 | {Process improvement} | {Name} | {Date} | {Open/Done} |

## Lessons Learned

- **What went well:** {e.g., fast detection, good communication}
- **What went poorly:** {e.g., slow diagnosis, missing runbook}
- **Where we got lucky:** {e.g., happened outside peak hours}
```

---

## 7. Appendix: Quick Reference

### Key system paths

| Component | Location |
|-----------|----------|
| API routes | `src/app/api/` |
| Structured logger | `src/lib/logger.ts` |
| API metrics wrapper | `src/lib/api-metrics.ts` |
| Database connections | `src/lib/db.ts` (MSSQL) and `src/server/db.ts` (Prisma) |
| Socket.IO server | `src/server/socket.ts` + `server.ts` |
| Fabric sync | `src/server/fabric/sync.ts` |
| Rate limiter | `src/lib/rate-limit.ts` |
| File storage | `storage/` directory + `src/lib/file-storage.ts` |

### Key environment variables

| Variable | Purpose |
|----------|---------|
| `DB_SERVER` | MSSQL write server (`GBITR01V.goldbell.com.sg`) |
| `DB_PASSWORD` | WriteUser password |
| `PLATFORM_SERVER` | MSSQL read server |
| `PLATFORM_PASSWORD` | ReadUser password |
| `FABRIC_SQL_ENDPOINT` | Fabric lakehouse SQL endpoint |
| `FABRIC_MX_DATABASE` | Maximo mirrored database name |
| `NODE_ENV` | Environment (`production` / `development`) |
