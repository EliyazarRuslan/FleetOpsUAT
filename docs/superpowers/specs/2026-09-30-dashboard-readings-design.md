# Dashboard readings — mileage + fuel/EV level + dashboard photo

**Date:** 2026-09-30
**Status:** Approved (decisions confirmed with the user)
**Surfaces:** mobile detailing form (Start sheet, Completed Job / Submit,
Return), mobile start route, new vehicle-reading route, mobile photos route,
Command Center job details.

## What is captured

One **dashboard check** = odometer (km) + energy level + one dashboard photo.

- Energy is chosen from the plate's fleet-master fuel type: **ELECTRIC →
  battery %** (0–100); everything else → **fuel gauge, 8 ticks E→F**
  (stored as eighths 0–8).
- Photo: camera **or gallery** (user decision). A photo whose file date is
  more than 12 h before the check is flagged **Old photo** to the CCE (the
  check still saves). The picker now keeps the original file date.
- Odometer floor = the vehicle's fleet-master last servicing mileage; a
  replacement's return reading also cannot be below its handover reading.

## Checkpoints (all mandatory in the app)

| Vehicle | Checkpoint | Gate |
|---|---|---|
| Customer vehicle (USER) | START — every visit Start | Start Job (extends the existing mileage sheet) |
| Replacement | HANDOVER — handing it to the customer | Completed Job / Submit |
| Replacement | RETURN — collecting it back | Return / Submit on the Ready To Return leg — unless the CCR declares the replacement stays with the customer on this visit (recorded on the pair as `replacementKeptAt`/`replacementKeptBy`; the check is asked again on the visit that brings it back) |

Replacement checkpoints apply when the job has a replacement plate and the
replacement decision is not NONE. Exempt (same as the mileage rule):
recovery lane (SRT) and Open / Close Rental legs.

## Storage

- `fc_vehicle_readings` — one row per (job, role, checkpoint, visit seq):
  odometer, energy, fuel_eighths | battery_pct, photo_taken_at, who/when,
  `client_reading_id` (device-minted, idempotent per user).
- `fc_vehicle_reading_photos` — the dashboard photo, keyed by
  `client_reading_id`. The photo uploads after the reading (online or from
  the offline queue) tagged `readingKey`, so either can land first; the
  reading's photo is joined on read. Missing photo shows "Photo pending".
- START readings also keep `fc_detailing_jobs.current_mileage` current.

## Enforcement

The app will not continue a gated action without a complete check. The
server rejects an incomplete check (odometer, energy value, identity). The
gated actions themselves stay lenient server-side (logged) so a queued
offline action never gets stuck behind a reading — same stance as mileage.

## Command Center

Job details list every reading: vehicle/checkpoint, km, fuel/battery,
photo thumbnail (or pending), who/when, Old photo flag, and for the
replacement the handover→return difference (km driven, fuel used).

Cache: persisted query cache buster bumped (card shape changes).
Migration: `scripts/add-vehicle-readings.ts` before deploy, each database.
