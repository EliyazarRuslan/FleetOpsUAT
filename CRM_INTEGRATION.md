# FleetOps ↔ CRM Integration

Design + contract for integrating FleetOps with the GBCR CRM (`CRMAPP01V_DEV` — React/Vite +
Express + SQL, Freshsales upstream). Draft for review, not yet implemented.

_Date: 2026-06-23 · Status: proposal_

## 1. Ecosystem Position

```
Freshsales ─▶ CRM ─▶ FleetOps ─▶ Maximo ─▶ AX
            (customer/    (vehicle ops    (work     (finance)
             contract     hub)            orders)
             system of
             record)
```

CRM is **upstream** of FleetOps for customer + contract context. FleetOps consumes; it never
becomes the customer/contract master.

## 2. Ownership Boundary (single source of truth per dataset)

| Domain | Owner | FleetOps role |
|--------|-------|---------------|
| Customer, contract, lead, quote, order | **CRM** | read-only operational copy (keyed by `customer_code`) |
| Vehicle ops, jobs, recovery, workshop, replacement | **FleetOps** | owner |
| Claims, customer bills/charges, incentives | **FleetOps** | owner |
| Vehicle master, customer agreement | **Maximo (MX)** | read-only (Fabric, Phase 1) |
| Finance postings | **AX** | read-only (Fabric, Phase 1) |

**Rule:** exactly one writer per dataset. FleetOps keeps an operational copy of customer/contract
refreshed from CRM, never writes back to the CRM master.

## 3. What FleetOps Needs From CRM

- Customer lookup by `customer_code` (name, phone, email, status).
- Active contract / agreement context (for intake, rental, billing linkage).
- Salesperson / account owner (for routing + incentive attribution).

FleetOps already stores an operational customer copy (`fc_customers`, `customer_code` on
`CustomerCharge` / `CustomerClaim`). This integration **feeds** that copy.

## 4. Integration Patterns (reuse existing infra)

### 4.1 Read via shared staging (primary — Phase 1)
Goldbell already runs StagingDB pipelines (`AX-CRM`, `MX-CRM`, `MX-AX` via SSIS). FleetOps
already reads MX/AX through Fabric + a read pool (`getReadPool()`). Pull CRM customer/contract
context through the **MX-CRM / AX-CRM staging**, not point-to-point.

- Batch refresh into `fc_customers` (+ a `crm_synced_at` freshness stamp).
- Reuse the read-pool + import-script pattern (`src/server/imports/*`).
- Lowest coupling; no live dependency on CRM uptime.

### 4.2 Thin REST lookup (real-time — Phase 2)
For cases where staging is too stale (e.g. live call intake), CRM's Express backend exposes a
small read contract; FleetOps consumes via its existing `fetch` + API-key client
(`GBCR_API_KEYS_JSON`, rate-limited).

Proposed endpoints (CRM-side, read-only):
```
GET /api/customers/{customerCode}            -> { code, name, phone, email, status, salesperson }
GET /api/customers/{customerCode}/contracts  -> [{ contractNo, status, startDate, endDate }]
```
FleetOps wraps these in `src/server/crm/*` with a short cache; falls back to the staging copy on
error (never blocks intake on CRM availability).

### 4.3 Shared identity (do early)
Both apps already use Azure AD / Entra. Unify on one SSO app registration + shared role mapping
→ single sign-on across CRM and FleetOps. Removes duplicate auth and aligns user identity for
audit/attribution.

### 4.4 Event invalidation (optional — Phase 2/3)
CRM has a webhook processor. Emit `customer.updated` / `contract.updated` → FleetOps invalidates
the affected operational-copy rows. Avoids polling; keeps the copy near-fresh between batches.

## 5. Consistency & Security

- **One writer per dataset** — no cross-writes, no shared mutable tables, no distributed
  transaction across CRM ⇄ FleetOps (same risk class as the Phase-2 Maximo two-way; see
  `INTEGRATION_AUDIT_REPORT.md` C1).
- **Reconciliation** — scheduled CRM→FleetOps refresh + `crm_synced_at` freshness surface;
  alert on staleness (addresses audit M1).
- **Secrets** — CRM API keys/creds stay server-side (`src/server/crm/*`), never in client bundle.
- **Validate** at the boundary (`zod`); parameterise all SQL; respect the `^/uploads/` URL guard
  if any CRM-sourced media is rendered.
- **Failure mode** — live lookups degrade to the staging copy; intake never blocks on CRM.

## 6. Phasing

| Phase | Scope | Risk |
|-------|-------|------|
| **P1** | Staging-fed customer/contract operational copy + shared Entra SSO | Low — read-only, no live coupling |
| **P2** | Thin CRM REST lookup (live, cached, staging fallback) + webhook invalidation | Medium |
| **P3** | Any two-way flow (only if a real need emerges) — design outbox/reconciliation first | High |

**Recommendation:** start P1. Real CRM context now, near-zero coupling, reuses staging + read
pool + Entra that both apps already have. Defer all write-coupling.

## 7. Open Questions (resolve before build)

- Which staging table(s) carry the canonical CRM customer/contract feed (MX-CRM vs AX-CRM)?
- Join key alignment: is FleetOps `customer_code` identical to the CRM/Maximo customer code?
- Refresh cadence + acceptable staleness for intake/billing.
- Does CRM's Express backend already expose (or can it expose) the read endpoints in §4.2?
- One shared Entra app registration, or per-app with shared role claims?

*Draft — confirm the staging schema + join keys with the data-platform team before implementing.*
