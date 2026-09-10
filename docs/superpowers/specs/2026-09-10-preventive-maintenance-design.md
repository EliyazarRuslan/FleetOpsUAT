# Vehicle preventive maintenance

Approved in conversation on 10 September 2026. Extend FleetOps with routine servicing and tyre, brake and battery inspections. Replacement is a completion outcome, not an automatic age-based mandate.

## Scope
- Desktop `/maintenance`: searchable vehicle dashboard, category/status filters, vehicle detail with four plans, CCE mileage entry, scheduling and completion history.
- Reuse dated rental, submitted inspection, workshop and servicing mileage where attributable to the canonical vehicle. Undated inventory values must not be presented as fresh readings. Manual entries preserve actor and reading date.
- Configurable month/km intervals and warning windows per vehicle/category; no invented maintenance intervals. Existing routine servicing thresholds can be presented as imported baselines, without mutating upstream records.
- Date or mileage, whichever comes first. Due exactly on threshold, overdue beyond it. Missing/stale mileage shown independently, never concealing a known due/overdue threshold. Use Singapore calendar dates and clamp month additions at month end.
- Completion records action (service/inspection/replacement), date, mileage and notes; transactionally advances the selected plan and clears its appointment. Other plans and vehicle/workshop status are unaffected.
- New mileage entries reject decreases against dated readings; historical completion readings may be older but must fit the odometer timeline. No automatic workshop jobs, notifications, Maximo writes or blanket vehicle status changes.

## Storage and security
Add idempotent SQL migration for plans, mileage readings and completion ledger. Use canonical `vehicles.id` with unique vehicle/category plans. Missing schema produces a useful service-unavailable response. New module `maintenance` with explicit view and sensitive configure/mileage/schedule/complete actions; no automatic role grants. UI and API use existing access control. All writes validated and parameterised, completion/update protected from duplicate submissions and stale concurrent edits. Reads use read pool; authoritative mutation checks and transactional writes use write pool.

## Verification and rollout
Test calendar/mileage boundaries, missing/stale data, validation, permission gates, transactional/retry behavior and user flows. Run lint, TypeScript, Vitest, production build and React Doctor. Prepare migration and operational instructions, but do not execute a live migration, commit, push or deploy without the respective authorization.
