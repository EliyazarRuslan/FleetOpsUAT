# FleetOps — Integration & Data-Layer Audit Report

Reliability/consistency review of the FleetOps integration surface: the three data sources
(GBCR_Platform MSSQL dual pool + Prisma, Microsoft Fabric MX/AX, Redis), and the side-effect
integrations (FCM, SMTP, geocode, offline sync, runner tokens, public API).

**Scope:** `src/lib/db.ts`, `src/server/*` (workflow, incentives, claims/charges/bills, status,
geocode, fcm, mailer, events), `src/app/api/*` integration routes, `src/lib/offline/*`,
`src/lib/mobile/*`.
**Date:** 2026-06-23 · **Pass:** first-pass (session-level review; deeper verification flagged
per finding).

---

## Summary by Severity

| Severity | Count | Categories |
|----------|-------|-----------|
| Critical | 1 | cross-store consistency (Phase-2 latent) |
| High | 3 | silent failure, ref collisions, offline data loss |
| Medium | 4 | master-data drift, cascade edge cases, token lifetime |
| Low | 2 | silent-disabled integrations, link sharing |
| Resolved | 2 | photo XSS guard, CI lockfile drift |

Phase 1 is **read-only to Fabric**, so the classic distributed-commit failure modes are mostly
latent until the Phase 2 two-way Maximo upgrade. Today's real risks are silent side-effect
failure and per-day reference-key collisions under concurrency.

---

## Critical

### C1 — No cross-store transaction (MSSQL ↔ Fabric); latent until Phase 2
- **File(s):** `src/lib/db.ts`, Fabric access layer
- **Severity:** Critical (Phase 2) / N/A (Phase 1)
- **Root Cause:** FleetOps writes to GBCR_Platform; Fabric (Maximo/AX) is read-only in Phase 1,
  so there is no two-phase commit and none is needed yet. The Phase 2 two-way Maximo upgrade
  introduces a distributed write with no transaction boundary across stores.
- **Evidence:** `.env.example` marks Fabric MX/AX read-only; no write path to Fabric exists.
- **Recommended Fix:** Before Phase 2, design an outbox/reconciliation pattern (write intent to
  GBCR_Platform, async-push to Maximo, reconcile) rather than a synchronous dual write.
- **Tests Exist?** ❌ — n/a until Phase 2.

---

## High

### H1 — Geocode side-effect swallows errors
- **File(s):** `src/app/api/detailing/route.ts` (`recordGeocodedPing(...).catch(() => {})`),
  `src/server/geocode.ts`
- **Severity:** High
- **Root Cause:** Address geocoding is fire-and-forget with an empty catch, so a failing geocode
  provider or bad input silently drops the location ping with no log or metric.
- **Evidence:** `void recordGeocodedPing({...}).catch(() => {})`.
- **Recommended Fix:** Replace empty catch with `.catch((e) => console.error('[geocode]', e))`;
  consider a failure counter. (Pattern already used by the workshop/replacement sync catches.)
- **Tests Exist?** ❌ — confirm during fix.

### H2 — Per-day reference keys not concurrency-safe
- **File(s):** `src/server/customerCharges.ts` (`CC-YYYYMMDD-NNNN`),
  `src/server/customerBills.ts` (`CB-`), `src/server/customerClaims.ts` (`CLM-`),
  `src/server/voucherIssue.ts`
- **Severity:** High
- **Root Cause:** Daily sequence refs are computed by counting today's rows then incrementing.
  Two concurrent inserts can compute the same `NNNN` → unique-violation or duplicate ref.
- **Evidence:** code comments note "not collision-proof under concurrency (callers must retry on
  unique violation)" — the retry wrapper is not uniformly present.
- **Recommended Fix:** Wrap mint+insert in a retry-on-unique loop, or move sequence generation to
  a DB sequence / atomic `OUTPUT` insert. Voucher issue already mints atomically — mirror it.
- **Tests Exist?** ⚠ Partial — add a concurrency test.

### H3 — Permanently-failed offline writes can silently drop field data
- **File(s):** `src/lib/offline/queue.ts`, `src/lib/offline/useOfflineQueue.ts`,
  `src/components/mobile/OfflineBanner.tsx`
- **Severity:** High
- **Root Cause:** After 3× `422`, a queued item is marked `failed` and skipped on future flushes.
  It remains listable but the only surfaced signal is a banner pending-count; a permanently
  failed breakdown report / claim can be invisibly lost.
- **Evidence:** `MAX_RETRIES=3`, item set `failed:true` then skipped.
- **Recommended Fix:** Surface failed items explicitly (a "needs attention" list + retry/edit
  action); optionally report failures to the server for ops visibility.
- **Tests Exist?** ⚠ Partial — queue replay tested; failure-surfacing not.

---

## Medium

### M1 — MX → FleetOps master sync is manual, no automatic reconciliation
- **File(s):** `src/server/imports/*`, fleet upload (`settings`)
- **Severity:** Medium
- **Root Cause:** Vehicle/customer master data is brought in via Excel upload / import scripts,
  not a scheduled reconciliation against Fabric MX. Drift accumulates between syncs.
- **Recommended Fix:** Scheduled Fabric MX read → diff → flag/auto-apply, with a `masterSyncedAt`
  freshness surface (the column exists on `Vehicle`).
- **Tests Exist?** ❌.

### M2 — Dual vehicle master divergence depends on every write calling the cascade
- **File(s):** `src/server/mutations/vehicleStatusChange.ts`, all status-writing routes
- **Severity:** Medium
- **Root Cause:** Consistency between `fc_fleet_listing` and `Vehicle`/`vehicle_statuses` relies
  on each write path calling `changeVehicleStatus()`. A new path that updates one store directly
  silently diverges the two masters.
- **Recommended Fix:** Funnel all status writes through one mutation; add a periodic consistency
  check (count/levels mismatch alert). See `docs/fleet-cascade-map.md`.
- **Tests Exist?** ⚠ Partial (`statusResolver.test.ts`).

### M3 — Replacement unassign sync only fires on one branch
- **File(s):** `src/app/api/fleet/replacements/route.ts`
- **Severity:** Medium
- **Root Cause:** The detailing-job sync that clears `replacement_vehicle` runs under
  `selfVehicle && !replacementFor`; some unassign/reassign edge orders could leave a stale
  `replacement_vehicle` on the detailing job.
- **Recommended Fix:** Make the sync idempotent on both assign and clear paths; add a test for
  assign → reassign → clear.
- **Tests Exist?** ❌.

### M4 — Mobile 30-day JWT in localStorage
- **File(s):** `src/lib/mobile/auth.tsx`
- **Severity:** Medium
- **Root Cause:** Long-lived (30-day) token in `localStorage` is exfiltratable via any XSS and
  has no refresh/rotation. The `^/uploads/` photo guard mitigates one XSS vector but not all.
- **Recommended Fix:** Shorten lifetime + refresh-token rotation, or move to an httpOnly cookie
  for the web console path.
- **Tests Exist?** ❌.

---

## Low

### L1 — Disabled integrations fail silently
- **File(s):** `src/server/fcm.ts` (graceful no-op if unconfigured), `src/lib/mailer.ts`
- **Severity:** Low
- **Root Cause:** When FCM/SMTP env is absent, the integration no-ops with no startup warning;
  push/email silently never sends.
- **Recommended Fix:** Log a single startup warning when an integration is unconfigured in
  production.

### L2 — Runner token-only links are shareable
- **File(s):** `src/app/api/runner/link/route.ts`, `src/app/r/[token]`
- **Severity:** Low
- **Root Cause:** New runner links are token-only (no PIN) and delivered over WhatsApp; a
  forwarded link grants access until expiry. Mitigated by 48h expiry + revoke.
- **Recommended Fix:** Optional/default PIN for sensitive job types; shorten expiry where viable.

---

## Resolved

- **Photo URL XSS** — stored URLs validated against `^/uploads/` before insert/render
  (`customerClaims.ts`).
- **CI lockfile drift** — `npm ci` failed on missing linux optional deps; lockfile regenerated
  inside the `node:24` CI image (commit `0d6d0fb`).

---

## Test Coverage Assessment

| Integration path | Unit | Integration | Notes |
|------------------|------|-------------|-------|
| Vehicle status resolver | ✅ | — | `statusResolver.test.ts` |
| Workflow engine | ⚠ | ❌ | projector transactions unverified end-to-end |
| Offline queue replay | ✅ | — | failure-surfacing untested |
| Ref minting (CC/CB/CLM/voucher) | ❌ | ❌ | concurrency untested (H2) |
| Master data sync (Fabric MX) | ❌ | ❌ | manual import (M1) |
| Dual-master cascade | ⚠ | ❌ | resolver only (M2) |

---

## Recommended Priority Actions

1. **H2** — make ref minting concurrency-safe (retry-on-unique or DB sequence).
2. **H3** — surface permanently-failed offline items; stop silent field-data loss.
3. **H1** — stop swallowing geocode errors; log + count.
4. **M2** — single status-write funnel + periodic dual-master consistency check.
5. **M1** — scheduled Fabric MX reconciliation + freshness surface.
6. **M3** — idempotent replacement assign/clear sync + test.
7. **M4** — shorten mobile token lifetime + rotation.
8. **L1/L2** — startup warnings for disabled integrations; optional runner PIN.
9. **C1** — design the Phase-2 Maximo two-way outbox/reconciliation before build.
10. Add the missing integration tests in the coverage table above.

*End of audit report — first pass. Each High/Medium should be confirmed against current code
before scheduling the fix.*
