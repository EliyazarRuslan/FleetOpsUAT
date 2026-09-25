# Fleet Listing → assign vehicle to Vehicle Availability & Replacement

**Date:** 2026-09-25  **Status:** approved (chat)

## Goal
From any Fleet Listing row (CCE Fleet Listing, Active, IDLE), a user can place the
vehicle into one of the Vehicle Availability & Replacement registers because some
vehicles must be flagged as replacement / availability stock.

## Targets
| Register | Table | Create endpoint |
|---|---|---|
| Replacement Pool | `fc_replacement_pool` | `POST /api/fleet/replacements` |
| Close Rental | `fc_vehicle_availability` (`CLOSE_RENTAL`) | `POST /api/vehicle-availability` |
| Available / ST / TD / Workshop | `fc_vehicle_availability` (`AVAILABLE`) | same |
| LOUST | `fc_vehicle_availability` (`LOUST`) | same |
| Long Term | `fc_vehicle_availability` (`LONG_TERM`) | same |

Standby Vehicle is excluded: it is a pointer list over the registers above and is
managed from the module page.

## UI
- `DispatchCell` fleet mode: Dispatch menu gains option **"Availability / Replacement"**.
- `DispatchCell` idle mode: secondary text button with the same label next to Open Rental.
- Both open `AssignRegisterModal`:
  - Register select (5 targets, default Replacement Pool).
  - Category select, loaded from `GET /api/pool-categories?scope=<pool|CLOSE_RENTAL|AVAILABLE|LOUST>`;
    hidden for Long Term (flat register). Default "Unallocated" (= null).
  - Remarks (optional textarea).
  - Confirm → one POST; success toast names the register; invalidates
    `replacements`, `vehicle-availability`, `pool-categories` queries.
- Existing 409 guards ("already in Replacement Pool / Vehicle Availability register")
  surface as error toasts.

## API changes
- `POST /api/fleet/replacements`: accept optional `category` (max 60) and persist it.
- `POST /api/vehicle-availability`: accept optional `category` (max 60) and persist it;
  when `sourceTab = CLOSE_RENTAL` and no status supplied, default status to
  `Pending Close Rental` (mirrors `/move`).

## Out of scope
- Vehicle master status is not changed (no dual-master cascade).
- Fleet row stays in the listing.

## Tests
- Route tests: category bound + present in INSERT; CLOSE_RENTAL status default.
- `DispatchCell.test.tsx`: new option / idle button present.
- `AssignRegisterModal.test.tsx`: confirm emits `{ target, category, remarks }`.
