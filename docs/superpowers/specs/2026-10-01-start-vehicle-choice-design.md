# Start check — choose customer or replacement vehicle

**Date:** 2026-10-01
**Status:** Approved (option A confirmed with the user)
**Extends:** `2026-09-30-dashboard-readings-design.md`
**Surfaces:** mobile detailing form (Start flow), mobile start route,
Command Center job details.

## Problem

The visit Start check is hard-wired to the customer vehicle. On some visits
the CCR is physically with the **replacement** vehicle at Start (e.g. driving
it out to the customer) and has no way to record its reading, so the check
is filed against the wrong plate or skipped.

## Change

When the job has a tracked replacement (plate assigned, decision ≠ NONE, not
recovery lane, not a rental leg — the existing `isReplacementTracked` rule),
tapping Start first opens a **vehicle picker**: two cards, *Customer vehicle
<plate>* and *Replacement vehicle <plate>*. The chosen vehicle drives the
existing dashboard check sheet (plate, fuel/EV kind, odometer floor, service
record, eyebrow). The job starts only after that check is filed.

Jobs without a tracked replacement skip the picker — same as today.

## Data

- `POST …/start` body gains `readingRole: 'USER' | 'REPLACEMENT'` (default
  `USER` when absent, so cached app shells and pre-deploy queued starts keep
  working unchanged).
- `REPLACEMENT` → reading stored as `role = REPLACEMENT, stage = START`,
  `vehicle_no` = the job's replacement plate, `visit_seq` = the started
  pair. Odometer floor = the **replacement's** fleet-master last servicing
  mileage. `fc_detailing_jobs.current_mileage` is **not** touched — that
  column is the customer vehicle's reading.
- `USER` → unchanged behaviour.
- A `REPLACEMENT` reading on a job whose replacement plate is gone (cleared
  between an offline Start and its replay) → the start still goes through
  **without** the reading, logged with `console.error`. A queued start must
  never be stranded behind a reading (same stance as the mileage gate). A
  `readingRole` without a `reading` is ignored.
- **Option A (decided):** the replacement's START reading is a separate
  checkpoint. The HANDOVER and RETURN gates are unchanged and still fire
  later; handover→return usage stays accurate.

## Mobile

- New `StartVehiclePicker` (bottom sheet) → sets the chosen role → opens
  `DashboardCheckSheet` with that vehicle's props. "Not now" closes both.
- The page's Start footer button and the once-per-load auto-open both go
  through the picker when a replacement is tracked.
- Only a `USER` reading updates the vehicle section's current-mileage view.
- The dashboard photo uploads tagged with the chosen plate.
- No card shape change → no query-cache buster bump.

## Command Center

Job details list the new row as *Replacement · Start · visit NN* (visit
number shown for every START reading). Progress timeline remark names the
plate when the reading is for the replacement.

## Tests

startPayload role field; offline start body carries `readingRole`; picker
renders both plates and reports the choice; start route: REPLACEMENT saves
the right role/plate/floor and leaves `current_mileage` null, 409 without a
plate, starts without the reading when the plate is gone, ignores a role
without a reading; panel label for a replacement START row.
