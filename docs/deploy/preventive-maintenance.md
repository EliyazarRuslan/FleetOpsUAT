# Preventive maintenance rollout

## User workflow

Open **Operations → Preventive Maintenance** (`/maintenance`). Search by vehicle, model or CCE; filter by maintenance item and due status. Select **Manage** to see routine servicing, tyre, brake and battery plans.

1. **Configure** a plan using GBCR-approved month and/or kilometre intervals. Nothing is assumed for an unconfigured vehicle. Supply a prior maintenance baseline or explicit next due thresholds. Explicit next due values take precedence; clear them to recalculate from the baseline.
2. **Update mileage** with the date the odometer was observed. Date and actor are recorded. Backdated readings must fit both earlier and later readings; same-day readings cannot reduce an already recorded value.
3. **Schedule** an appointment and workshop. Clear the date to cancel the appointment. Scheduling does not remove a due alert or create a workshop job.
4. **Complete** the chosen maintenance item. Routine service records a service; tyres, brakes and batteries record inspection or replacement. Completion appends history, advances that plan using its configured intervals, and clears its appointment atomically. It does not change vehicle status.

Calendar calculations use Singapore dates. The first date or mileage threshold reached makes a plan due; exceeding it makes it overdue. Warning windows are configurable. A dated mileage reading older than 30 calendar days, or a missing reading, is flagged independently. Missing information never hides a known due/overdue threshold. End-of-month schedules clamp to the last day of the destination month.

## Data reused

Vehicles come from the canonical `vehicles` master. Routine baselines first use `vehicle_servicing` for `SERVICING`, `ROUTINE SERVICING`, or `ROUTINE_SERVICING` types. Confirm actual imported type labels before rollout; unknown types are never silently classified as routine servicing. Where no recognized typed record exists, a uniquely matched `fc_fleet_listing` row supplies the existing servicing intervals and thresholds as a whole snapshot. Dates must be ISO calendar dates and numerics must parse as bounded integers; invalid fields remain unset.

Dated mileage comes from rental movements, submitted/reviewed/approved inspections, workshop check-in/completion, imported servicing baselines, and the new CCE/maintenance readings. The latest calendar date wins, then the highest mileage on that day. Rental/inspection records matching multiple canonical vehicles (shared external identifiers or conflicting registration/asset pairs) are excluded until corrected or replaced by a verified reading. Undated vehicle-availability/replacement values are not treated as current readings. Existing upstream rows are not overwritten. Vehicles present only in the legacy fleet listing need their canonical vehicle identity reconciled through the existing master-data process.

The history section shows completions recorded in this module; historical imports are displayed as plan baselines, not fabricated completion events. A historical completion cannot precede that plan's latest maintenance baseline. Corrections to an erroneous existing odometer source need review outside this initial module.

## Database activation

Applied with explicit user approval on 10 September 2026 to `GBCR_Platform` on `GBWH03V.goldbell.com.sg`. The real maintenance read queries returned 1,610 vehicles; search and detail for EVS88L succeeded using the configured read principal. No operational maintenance records were created during verification. Application deployment and end-to-end write verification are separate from this database activation.

The additive migration creates `fc_maintenance_plans`, `fc_maintenance_readings`, `fc_maintenance_history`, and `fc_maintenance_requests` with vehicle foreign keys, unique plan/request keys, and lookup indexes. Existing vehicle/workshop/workflow tables are unchanged. Migration and production activation require database-owner approval under AGENTS.md.

Preview SQL without connecting:

```sh
npx tsx scripts/add-preventive-maintenance.ts
```

After approval, apply to the intended environment:

```sh
npx tsx --env-file=.env.local scripts/add-preventive-maintenance.ts --apply
```

Ensure the configured read principal has SELECT on the four new tables and existing mileage sources. The write principal needs SELECT/INSERT/UPDATE for the new tables and permission to use `sys.sp_getapplock`. Requests use a serializable transaction and vehicle/request locks; lock waits and conflicting edits return a retry/reload message. Submitted operation IDs are bound to the actor, vehicle and payload, so network retries cannot advance a plan twice.

Until the migration is present, APIs return 503 with an administrator-facing setup message. No runtime schema creation or automatic role grants occur.

## Permissions

In **Settings → Access Control**, grant the **Preventive Maintenance** module to appropriate staff and explicitly grant actions:

- **Record Mileage** for CCE and other designated staff.
- **Configure Maintenance Plans** for policy owners.
- **Schedule Maintenance** and **Record Completion** for assigned operational staff.

All four actions are sensitive and require explicit grants in policy v2; super-admin retains existing bypass. API routes use an empty legacy role allowlist, so unconfigured roles are denied. On legacy installations, move to the existing policy-v2 setup for consistent sidebar and action visibility before granting this new module.

## Verification limits

Browser checks use sample records and intercept API calls, so they verify rendering and form flows without database writes. API/persistence mutation tests mock the SQL driver. A read-only schema check and source-query preview succeeded against GBWH03V.goldbell.com.sg / GBCR_Platform using empty session table variables for the new storage: 1,610 vehicles, 1,601 matched servicing baselines and 8 dated mileage records in 766 ms. No persistent tables or records were changed. The migration and transactional write flow still need an approved integration check before activation. The initial list implementation loads matching vehicles and dated readings before applying status filters and pagination; benchmark with production-sized data before a large-fleet rollout.
