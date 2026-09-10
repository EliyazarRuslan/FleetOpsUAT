# Preventive Maintenance Implementation Plan

> For agentic workers: use superpowers:subagent-driven-development for independent domain/backend work and review. User approved design; continue implementation in this task. Do not commit or run live migrations.

**Goal:** Deliver four configurable per-vehicle maintenance plans, mileage capture, scheduling and history.

**Architecture:** Shared pure TypeScript rules and contracts; parameterised SQL repository with new additive tables; guarded Next.js APIs; React Query dashboard and vehicle detail using FleetOps tokens. Reuse existing dated mileage and imported service baselines without changing protected vehicle/workflow code.

**Tech Stack:** Next.js 16, React 19, TypeScript, Zod, mssql, React Query, Vitest.

## Tasks
- [x] Domain: `src/lib/maintenance/{types,rules,validation}.ts`, tests. First test thresholds, month ends, missing readings, invalid future dates and intervals; run `npm test -- src/lib/maintenance`; implement and rerun.
- [x] Persistence: `scripts/add-preventive-maintenance.ts`, `src/server/maintenance/*`. Add unique vehicle/category plans, immutable mileage/history, revision and idempotency checks. Read existing dated sources with correct vehicle identity. Migration remains unapplied pending live approval.
- [x] APIs: `/api/maintenance` GET list; `/api/maintenance/[vehicleId]` GET detail and POST discriminated mutations. Test unauthorised/forbidden/invalid/conflicting input; use parameterised SQL and write transactions.
- [x] UI: `/maintenance`, shared detail components; React Query states, search/filter, plan editor, schedule/complete and mileage forms, history; add nav and access catalog. Exercise actual user workflows with mocked API responses, including server errors.
- [x] Review: independent plan/code review and fix confirmed issues.
- [x] Verify: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`, `npx -y react-doctor@latest . --verbose`. Document results and deployment prerequisites.

## API contract
Shared types in `src/lib/maintenance/types.ts` are the source of truth. List accepts `q`, `category`, `status`, `page`; response `{success,data: MaintenanceVehicle[],meta:{total,page,pageSize}}`. Detail `{success,data:MaintenanceDetail}`. POST accepts `action` = configure/mileage/schedule/complete, with UUID `requestId` and plan `revision` for plan mutations. Response `{success:true}`; reload detail after success. Vehicle identity is canonical ID, not registration plate. Dates are `YYYY-MM-DD` Singapore dates.

## Verification outcome (10 September 2026)

Implementation and independent review completed. ESLint and production build (including TypeScript) pass. React Doctor: 100/100, no issues across 1,803 files. Full Vitest run: 2,787 passed, 1 skipped, 4 failed in unchanged `src/lib/runtimeRoots.test.ts`; those same Windows-path assumptions fail when run independently on macOS. All maintenance tests pass. Browser list/detail/mileage-save flows pass at 1440px and 390px with mocked APIs; native dialog visually verified above the floating assistant.

Read-only target schema check: GBWH03V.goldbell.com.sg / GBCR_Platform. All required existing source columns present. Actual source-query preview using empty session table variables for new storage returns 1,610 vehicles, 1,601 servicing baselines and 8 dated mileage records in 766 ms. No persistent tables or records changed. Migration, write integration and rollout remain pending explicit approval.

## Approved database activation

10 September 2026: user explicitly approved the live additive migration. Applied successfully to GBCR_Platform on GBWH03V.goldbell.com.sg. Read-only verification through the actual maintenance repository succeeded: 1,610 vehicles, 50 rows on page one, EVS88L with all four items and imported routine servicing assessed overdue. No operational records were inserted for testing.

## UAT publication checks

Before the user-authorized GitHub UAT push, the pre-existing Windows-only runtime-path test fixtures were changed to native absolute paths (test-only change, separate commit). Full suite now passes: 199 test files, 2,791 tests passed and 1 skipped.
