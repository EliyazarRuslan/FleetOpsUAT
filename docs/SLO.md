# FleetOps Command Center — Service Level Objectives

> **Version:** 1.0 | **Date:** 2026-04-18 | **Owner:** FleetOps Engineering

## Overview

These SLOs define the reliability and performance targets for the FleetOps Command Center platform operated by Goldbell Commercial Rental (GBCR). All measurements use a **rolling 28-day window** unless otherwise noted. Targets apply to the production environment only.

---

## SLO Definitions

### SLO-1: API Availability

| Field | Value |
|-------|-------|
| **Target** | 99.9% of authenticated API requests return non-5xx responses |
| **Measurement** | `1 - (count of 5xx responses / total authenticated requests)` |
| **Error budget** | 0.1% = ~43 minutes/month of equivalent downtime |
| **Scope** | All `/api/*` endpoints behind `getUserFromRequest()` |
| **Excluded** | Health-check endpoints, static assets, unauthenticated routes |

**Alert thresholds:**

- **Warn:** Burn rate exceeds 6x over a 6-hour window
- **Page:** Burn rate exceeds 14.4x over a 1-hour window

### SLO-2: Dashboard Latency (Command Center)

| Field | Value |
|-------|-------|
| **Target** | p95 < 700ms for `GET /api/command-center` |
| **Measurement** | Server-side duration from request entry to response write |
| **Rationale** | The wallboard is the primary operational surface; slow loads degrade situational awareness |

**Alert thresholds:**

- **Warn:** p95 > 500ms over a 5-minute window
- **Page:** p95 > 700ms over a 5-minute window

### SLO-3: Mutation Latency

| Field | Value |
|-------|-------|
| **Target** | p95 < 500ms for all POST/PATCH/PUT endpoints |
| **Measurement** | Server-side duration from request entry to response write |
| **Scope** | Job creation, breakdown reporting, workshop check-in, fleet PATCH, booking creation |

**Alert thresholds:**

- **Warn:** p95 > 400ms over a 5-minute window
- **Page:** p95 > 500ms over a 5-minute window

### SLO-4: Socket Event Delivery

| Field | Value |
|-------|-------|
| **Target** | 99% of socket events delivered within 2 seconds of server emission |
| **Measurement** | Time delta between `server.emit()` and client ACK callback |
| **Scope** | All `pushJobCreated`, `pushBreakdownNew`, and vehicle status change events |

**Alert thresholds:**

- **Warn:** Delivery success rate drops below 99.5% over a 10-minute window
- **Page:** Delivery success rate drops below 98% over a 5-minute window

### SLO-5: Data Freshness

| Field | Value |
|-------|-------|
| **Target** | Command center data is no more than 60 seconds stale |
| **Measurement** | `now() - refreshedAt` timestamp from the most recent `/api/command-center` response or socket push |
| **Rationale** | Dispatchers make real-time decisions; stale data leads to double-dispatch or missed breakdowns |

**Alert thresholds:**

- **Warn:** Any client instance shows data older than 90 seconds
- **Page:** Socket disconnection for any client exceeds 2 minutes without reconnection

### SLO-6: Fabric Sync Completion

| Field | Value |
|-------|-------|
| **Target** | 99% of Fabric sync jobs complete successfully |
| **Measurement** | `successful_syncs / total_sync_attempts` over the rolling window |
| **Scope** | `POST /api/fabric/sync` — Maximo vehicle master pull via Fabric SQL analytics endpoint |

**Alert thresholds:**

- **Warn:** Single sync failure
- **Page:** 2 consecutive sync failures

---

## Incident Severity Levels

| Severity | Criteria | Response Time | Resolution Target |
|----------|----------|---------------|-------------------|
| **Sev-1** | Full service outage, data breach, or total loss of command center visibility | 15 minutes | 1 hour |
| **Sev-2** | Degraded service (e.g., socket disconnects, slow dashboards) or active SLO breach | 30 minutes | 4 hours |
| **Sev-3** | Minor degradation with no SLO breach (e.g., one API endpoint slow, non-critical export failure) | 2 hours | 24 hours |
| **Sev-4** | Cosmetic issue, low-impact bug, or feature request misclassified as incident | Next business day | 1 week |

---

## Error Budget Policy

The error budget is the inverse of each SLO target. For SLO-1 (99.9%), the monthly error budget is approximately 43 minutes of equivalent failure time.

| Budget Remaining | Policy |
|-----------------|--------|
| **> 50%** | Normal development velocity. Ship new features, run experiments, perform maintenance windows. |
| **25% -- 50%** | Reduce risky deployments. Increase pre-deploy testing. Require manual approval for schema changes. No new Fabric sync schedule changes. |
| **< 25%** | Freeze non-critical changes. All engineering effort focuses on reliability. Only ship bug fixes and performance improvements. |
| **Exhausted (0%)** | All-hands reliability sprint. No feature work until budget recovers. Daily incident review stand-ups. Post-mortem for every remaining failure. |

---

## SLO Review Cadence

- **Weekly:** Review burn-rate dashboards during engineering stand-up
- **Monthly:** Calculate budget consumption, update trend charts, adjust alert thresholds if needed
- **Quarterly:** Re-evaluate SLO targets based on user feedback, traffic growth, and operational changes
- **On breach:** Trigger incident process (see `INCIDENT_PLAYBOOK.md`), conduct post-mortem within 48 hours

---

## Measurement Implementation Notes

### Where metrics originate

| Metric | Source |
|--------|--------|
| API response status | `withMetrics()` wrapper in `src/lib/api-metrics.ts` — logs status and duration per request |
| Request duration | `performance.now()` delta inside `withMetrics()` |
| Socket delivery | Server-side ACK callback on `io.emit()` in `src/server/socket.ts` |
| Data freshness | `refreshedAt` field in command center response |
| Fabric sync result | `FabricSyncResult` return value from `src/server/fabric/sync.ts` |

### Structured log format

All metrics flow through the structured logger (`src/lib/logger.ts`), which outputs JSON in production:

```json
{
  "level": "info",
  "message": "GET /api/command-center",
  "timestamp": "2026-04-18T08:30:00.000Z",
  "module": "api",
  "status": 200,
  "duration": 342,
  "method": "GET"
}
```

Log aggregators (Datadog, Grafana Loki, AWS CloudWatch) can parse these fields directly for dashboarding and alerting.
