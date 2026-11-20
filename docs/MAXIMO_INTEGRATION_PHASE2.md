> **Note (2026-11-20):** the work-order sync is specified in
> `docs/superpowers/specs/2026-11-20-maximo-wo-sync-design.md` and rolled out per
> `docs/ops/maximo-sync-rollout.md`. The inbound stubs and `queueOutbound` described below are not used by it.

# Maximo ↔ FleetOps Integration — Phase 2 Preparation

Status: **scaffolding in place, integration disabled** (no `MAXIMO_WEBHOOK_SECRET` set,
`fc_integration_messages` migration not yet run, no Maximo-side config created).

## Background — how Pitstop integrates with Maximo today

Researched 2026-08-07 on MAXDB76 (Maximo 7.6, `GBITR01V`). Maximo Integration Framework
external system `GB_MX_PS`:

| Direction | Interface | Object structure | Transport | Activity |
|---|---|---|---|---|
| MX → PS | `MX_PS_ASSET` | ASSET | Event-driven publish channel → JMS queue `pssqout` → XSLT → SOAP `/updateVehicle` at `goldbell.getpitstop.com` | ~2k msgs/day, active |
| MX → PS | `GB_MX_PS_CUSTOMER` | PLUSPCUSTOMER (+billing addr, contact) | Same, SOAP `/updateCustomer` | Active, low volume |
| MX → PS | `GB_MX_PS_COMPANY` | COMPANIES | Same, SOAP `/updateVendor` | Idle |
| PS → MX | `GB_PS_MX_WO_Create` / `GB_PS_MX_WO` | WORKORDER | HTTP POST XML → `sqin` queue → cron | **Dormant** (0 msgs in tracking window, PS users INACTIVE) |

Lessons applied here: give the integration its own queue (poison message on a sequential
queue blocks everything behind it), never let a leg die silently (the Pitstop inbound did),
and skip the SOAP+XSLT layer — Maximo 7.6 publishes JSON.

## FleetOps-side scaffolding (this repo)

- `scripts/add-integration-messages-table.ts` — idempotent migration for
  `fc_integration_messages`: durable inbound log + outbound outbox in one table
  (mirrors Maximo's MAXINTMSGTRK; implements the outbox direction of
  INTEGRATION_AUDIT_REPORT.md C1). **Not yet run — needs sign-off.**
- `src/server/integrations/maximo/` — `schemas.ts` (zod payload contracts +
  envelope unwrap), `auth.ts` (timing-safe shared-secret check), `messages.ts`
  (record/dedupe/mark, `queueOutbound`, stats).
- Routes (all fail closed with 503 until `MAXIMO_WEBHOOK_SECRET` is set):
  - `POST /api/integrations/maximo/asset` — asset push landing zone
  - `POST /api/integrations/maximo/wo-status` — WO status push landing zone
  - `GET  /api/integrations/maximo/status` — per-interface counts/last-seen for monitoring

Inbound messages are authenticated, validated, deduped on `meamsgid`, and stored.
**Domain apply is deliberately not wired yet**: cascading into the dual vehicle master
(`fc_fleet_listing` + `Vehicle`) is protected and ships with the Phase 2 build once the
outbox/reconciliation design is approved. Fabric sync stays the vehicle-master authority.

## Maximo-side work (config, mostly cloning Pitstop objects — not started)

1. External system `GB_MX_FO`, own sequential out queue (e.g. `fosqout`) + own
   `JMSQSEQCONSUMER` cron instance (clone of `PSSEQQOUT`).
2. Publish channels `GB_MX_FO_ASSET` (clone `MX_PS_ASSET`) and `GB_MX_FO_WOSTATUS`,
   JSON enabled, HTTP endpoint → FleetOps routes with the `x-integration-key` header.
3. Enterprise services `GB_FO_MX_WO_CREATE` / `GB_FO_MX_WO` (clone the dormant
   Pitstop ones) for FleetOps-created WOs; dedicated active integration user.
4. `WORKORDER.EXTERNALREFID` carries the FleetOps record id (verified unused today) —
   the correlation key both directions.

## Go-live / cutover checklist for the integration itself

- [ ] Sign-off + run `scripts/add-integration-messages-table.ts` against live DB
- [ ] Generate and set `MAXIMO_WEBHOOK_SECRET` (both sides)
- [ ] Maximo config (items 1–4 above) in staging first
- [ ] Wire monitoring to `GET /api/integrations/maximo/status` (staleness + ERROR alerts)
- [ ] Build outbound dispatcher draining the `OUT`/`QUEUED` outbox rows
- [ ] Design review: domain apply for inbound asset/WO messages (dual-master cascade)
