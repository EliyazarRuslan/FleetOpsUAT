# Pre-Open Readiness & QC Sign-off (Phase 2E) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Field staff file a **pre-open check** on the phone (voucher template `pre-open-check`). The office works the derived **prep actions** on `/pre-open`. A **QC Lead** verifies them and signs the vehicle off as **Ready for Delivery** (typed signature, QC Log PDF). Until then every rental handover is warned about or blocked (manager override, audited). The signed check is consumed by the handover and becomes the baseline for the rental's open leg.

**Spec:** `docs/superpowers/specs/2026-11-02-preopen-qc-design.md`. Read it fully before your first task.

**User decisions (confirmed 2026-11-04). These are binding:**
- **E1** One QC sign-off covers one handover. The rental check-out, exchange-out or Open Rental **Delivered** consumes it. A rental `CHECK_IN` of the plate lapses any unconsumed passed check.
- **E2** The setting `preopen.enforcement` is `warn` | `block`, **default `warn`**.
- **E3** Stage 1 is the voucher template `pre-open-check`. Its condition uses role **`CHECKLIST`**; the live CHECK constraint does not change.
- **E4** Stage 1 is edited only on the phone. The web shows it read-only.
- **E5** QC sign-off is a typed signature.
- **E6** Replacement assigns are **not** blocked. Exchange-out is.

**Architecture:**
- **Pure rules** live in `src/lib/preopen/` and are 100% unit tested, with no I/O: vocabulary, ref format, tyre flags, action derivation, lifecycle, guard classification.
- **Server modules** live in `src/server/preopen/`:
  - schema probe
  - transactions and errors
  - ref allocator
  - events
  - create-from-voucher
  - action, workshop, vehicle-status and QC services
  - the QC PDF
  - guard, consumption and lapse
  - the HTTP wrapper
- **Routes:** staff routes are under `src/app/api/pre-open/**`; mobile routes are under `src/app/api/mobile/pre-open/**`.
- **Hooks into existing flows:** the voucher generate route, six enforcement routes, two check-in routes, the condition baseline lookup and vehicle history.
- **UI:**
  - the `/pre-open` page
  - the `src/components/preopen/*` override UI
  - mobile tyre grid and gates under `src/app/m/(app)/voucher-forms/_components/preopen/`

**Tech stack:** Next.js 16 App Router (read `node_modules/next/dist/docs/` before route or layout work), React 19, MSSQL raw SQL via `getPool()` / `getReadPool()` (`src/lib/db.ts`), zod, pdf-lib, sharp, TanStack Query, vitest + Testing Library, Playwright.

## HARD RULES (every task; a violation fails review)

1. **No database connections from implementers. None.**
   - Do not run `scripts/add-preopen-qc.ts` in any mode except `--print-tsql`, which never imports `@/lib/db`. That includes the default dry run, which opens the read pool.
   - Do not run any seed script. Do not run E2E against a database.
   - **DDL is never executed**. Not "just a syntax check", not `SET PARSEONLY ON`, not `SET NOEXEC ON`, not inside a rolled-back transaction, and not through an MCP SQL tool. A past incident applied DDL exactly that way.
   - Tests mock `@/lib/db`. Schema correctness is proven by string assertions on `PREOPEN_QC_DDL`, nothing else.
   - The user applies migrations and seeds per environment, with explicit sign-off (AGENTS.md → Migrations).
2. **No push.** Never `git push`, never open a PR.
3. **Commit per task inside this worktree only** (`/Users/eliyazar/Documents/MX Project/FleetOps/fleetops-preopen-qc`, branch `feat/preopen-qc`).
   - Use explicit pathspecs: `git add <file> <file>`, never `git add -A` / `.`.
   - **Never** use `git stash`, `git checkout <path>`, `git restore`, `git reset` or `git clean`. The stash stack is shared with other worktrees.
   - Never combine `git commit` with `sed -n` / `grep -n` in one shell call (the block-no-verify hook reads `-n`).
   - Commit messages use `feat(preopen): …`, `test(preopen): …` or `docs(preopen): …`. End every message with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
4. **Off means no-op.** With `PREOPEN_QC_ENABLED` off, **or** with the schema absent, every touched surface behaves byte-for-byte as before:
   - no extra DB reads, no new response keys, no new nav item;
   - the template is not offered;
   - the guard returns clear before any read or settings lookup;
   - the baseline lookup and history are unchanged.

   Each wiring task carries a flag-off regression test.
5. **Protected areas.**
   - **The workflow engine** (`src/server/workflow/**`): do not touch it.
   - **The dual vehicle master** (`vehicles` / `vehicle_statuses` versus the availability register / `fc_fleet_listing`): do not write either directly.
   - Any status change goes **only** through `changeVehicleStatus` (`src/server/mutations/vehicleStatusChange.ts`) or `patchVehicleAvailability` (`src/server/vehicleAvailability/patchRow.ts`).
   - "Pending QC" already exists in the availability vocabulary (`src/lib/availabilityStatus.ts`), so no new status is added. The pre-open sets it through `patchVehicleAvailability`, exactly as damage billing's `confirmVehicleStatus` does (`src/server/damageBilling/vehicleFollowUp.ts`).
   - The plan never calls `changeVehicleStatus` itself. The canonical `AVAILABLE → PENDING_QC` transition is invalid (`src/server/status/transitions.ts`), and existing Pending QC writers skip the canonical mirror on purpose. See open question 10.
   - Never nest `changeVehicleStatus`, `checkInWorkshopJob` or `assignVendor` inside a pre-open transaction. Use claim → act → stamp.
6. **Money** (none expected) is `DECIMAL(12,2)`. **zod** (`z.strictObject`) validates every route body, query and param. Ids are `z.uuid()`. The row version is `ROW_VERSION` from `src/lib/damageBilling/assessmentSchemas.ts`.
7. **Private files.** The QC Log PDF lives only in private bucket **`preopen-qc`**:
   - add the bucket to `PRIVATE_UPLOAD_BUCKETS`;
   - add the case-insensitive rewrite in `next.config.ts`;
   - never send it to SharePoint;
   - never serve it from `/uploads` or `/api/media`;
   - staff fetch it only through `GET /api/pre-open/[id]/pdf`.
8. **Dark mode.**
   - All UI under `src/app/(dashboard)` and `src/components` passes `tests/design/dark-mode-guards.test.ts`. Use `text-ink`, `bg-surface-raised`, `bg-[var(--status-{tone}-bg)]`, `text-[var(--status-{tone}-fg)]`, `border-[var(--status-{tone}-border)]` and `bg-inverse text-on-inverse` for selected or toggled fills.
   - Never use `text-charcoal`, opaque `bg-white`, raw pastel `bg-red-50`, `text-red-600` or hex classes.
   - Follow `DESIGN_SYSTEM.md`: `.card`, the radius ladder, `.interactive`, `type="button"`, a 12px text floor.
9. **Lock order:**
   - The voucher and condition engine: voucher row → condition row → photos → marks → any `fc_preopen_*` row.
   - The pre-open: counter (create only) → check row → action rows → event insert.
   - **User-driven writes** (actions, workshop claim, vehicle-status claim, QC pass/fail) take the check row `WITH (UPDLOCK, HOLDLOCK)` and compare `row_version`.
   - **System writes** (create, consume, lapse, override and warn events) have no client version: they take the same lock and re-check the **status predicate** in the `UPDATE … WHERE` instead (e.g. `WHERE status='QC_PASSED' AND consumed_at IS NULL`), and check `@@ROWCOUNT`.
   - **No cross-domain nesting.** No pre-open transaction ever reads a voucher or condition row with a lock, or runs inside `inConditionTransaction`, `inDamageTransaction` or `inAccidentTransaction` (and vice versa). The accident override audit and the pre-open override audit are two **separate, sequential** transactions (accident first). So pre-open shares no lock with damage billing or accidents and cannot join a deadlock cycle with them. If the accident audit commits and the pre-open audit then fails, the route returns 503 and books nothing; the orphan accident `BOOKING_OVERRIDE` event is acceptable (it records an attempt) and must be mentioned in the runbook.
10. **Audit.** Override, QC pass and fail, consumption, lapse and warn go to `fc_preopen_events`, written **in the same transaction** as the state change. The override event is written **before** the booking; if it fails, return 503 and book nothing. `logActionAudit` is used only for Settings changes, fire-and-forget with `.catch((e) => console.error('[preopen] …', e))`.

## Conventions (every task)

- **Reads and writes.**
  - Lists, counts, history and schema probes use `getReadPool()`.
  - Mutations, the detail read-back (fresh `rowVersion`) and the PDF header read use `getPool()`.
- **Plates.** Store `fc_preopen_checks.vehicle_number` normalised with `normalizePlate` from `src/server/vehicleCondition/rows.ts` (upper case, no spaces), the same as `fc_vehicle_conditions.vehicle_number`. Compare client-typed plates through `normalizeVehiclePlate` (`src/lib/vehiclePlate.ts`), then `normalizePlate`.
- **Size and style.** Files ≤ 400 lines (800 hard max), functions ≤ 50 lines, no mutation of inputs, no `console.log`.
- **Per task:**
  - write the failing test first;
  - run `npx vitest run <files>`; expect FAIL, then PASS;
  - commit.
- **Per milestone:** `npm run lint`, `npx tsc --noEmit`, `npm test`, `npx vitest run tests/design/dark-mode-guards.test.ts`, then `npx react-doctor` (score must stay **100**).

## Milestones

| File | Milestone | Ships |
|---|---|---|
| `01-foundation.md` | M1 Foundation | flag, vocabulary, DDL + probe + script, `qc_lead` role, catalog + grants + seed, settings (enum + numbers, API, pane), template + gated accessor, tyre / derivation / lifecycle rules, txn + errors + ref allocator + events |
| `02-mobile-stage1.md` | M2 Mobile Stage 1 | walk-around generalised to `CHECKLIST`, tyre grid + DOT input + advisory flags, pre-open sign gate, action-item photos, check row + derived actions created at generate (idempotent, offline-safe) |
| `03-web-prep-qc.md` | M3 Web Stage 2 + 3 | HTTP wrapper, read model, action + workshop + vehicle-status + QC services and routes, private `preopen-qc` bucket, QC Log PDF, `/pre-open` page (Prep / QC / All), nav item |
| `04-block-consumption-baseline.md` | M4 Block + consumption + baseline | guard rules, server guard, override and warn, wiring at six enforcement points, web + mobile UI, consume + lapse, baseline carry into the open leg, vehicle history |
| `05-hardening.md` | M5 Hardening | flag-off contract test, concurrency tests, security review, correctness review, dark-mode guard + react-doctor 100, E2E (spec written, run only on user go-ahead), runbook `docs/ops/preopen-qc-rollout.md` |

The milestones run in order. Inside M3, Task 3.12 (data layer) runs after 3.1 to 3.11; tasks 3.13 to 3.18 can then run in parallel; Task 3.19 (composition) runs last. Inside M4, tasks 4.4 to 4.8 can run in parallel once 4.1 to 4.3 are committed (they touch disjoint files).

## File map (new unless marked Modify)

```
scripts/add-preopen-qc.ts                                M1 DDL runner (dry-run default, --apply, --print-tsql)
scripts/seed-preopen-qc-permissions.ts                   M1 view + action grants (--apply, --no-flip)
src/lib/preopen/flag.ts                                  M1 preopenQcEnabled / …InBrowserBundle
src/lib/preopen/walkaroundFlag.ts                        M2 walkaroundSetEnabled (damage billing OR pre-open)
src/server/bookingAccess.ts                              M4 mayBookVehicles (moved verbatim from the accident hold route)
src/server/preopen/handoverJob.ts                        M4 verifyHandoverJob (job id → same plate, rental job)
src/lib/preopen/types.ts                                 M1 vocabulary (statuses, sources, categories, events, codes)
src/lib/preopen/refNo.ts                                 M1 POC-YYYY-NNNNN format/parse
src/lib/preopen/permissions.ts                           M1 PREOPEN_ACTIONS, grants, view roles
src/lib/preopen/tyres.ts                                 M1 DOT parse, age, tread + sidewall flags
src/lib/preopen/derive.ts                                M1 Stage 1 → derived actions (pure)
src/lib/preopen/lifecycle.ts                             M1 check + action state rules (pure)
src/lib/preopen/guard.ts                                 M4 validity classify, override schema, conflict parse
src/lib/preopen/deliveryPlate.ts                         M4 openRentalDeliveryPlate
src/lib/preopen/holdClient.ts                            M4 client error + override fields + mobile block
src/lib/preopen/vehicleStatus.ts                         M3 PREOPEN_STATUS_CHOICES + suggestedPreopenStatus
src/lib/vehicleVouchers/fieldBuilders.ts                 M1 builders extracted from registry.ts
src/lib/vehicleVouchers/preopenTemplate.ts               M1 PREOPEN_TEMPLATE
src/lib/vehicleVouchers/catalog.ts                       M1 gated template accessor
src/server/preopen/schema.ts                             M1 PREOPEN_QC_DDL + hasPreopenQcSchema
src/server/preopen/{errors,txn}.ts                       M1 PreopenError, inPreopenTransaction
src/server/preopen/refNo.ts                              M1 allocatePreopenRef
src/server/preopen/events.ts                             M1 recordPreopenEvent / listPreopenEvents
src/server/preopen/create.ts                             M2 ensurePreopenCheck (idempotent)
src/server/preopen/{http,rows,list,detail}.ts            M3 route wrapper + read model
src/server/preopen/{actions,workshop,vehicleStatus,qc}.ts M3 services
src/server/preopen/{qcPdfLayout,qcPdf,qcPdfStore}.ts     M3 QC Log PDF
src/server/preopen/{guard,consume}.ts                    M4 guard, override, warn, consume, lapse
src/server/preopen/baseline.ts                           M4 findPreopenBaseline
src/server/vehicleHistory/sources/preopenEvents.ts       M4 history rows (folded into condition source)
src/server/appSettings.ts                                Modify M1 enum settings + setNumberSetting + preopen keys
src/app/api/settings/preopen-qc/route.ts                 M1
src/app/api/mobile/pre-open/config/route.ts              M2
src/app/api/pre-open/**                                  M3/M4 staff routes
src/app/(dashboard)/pre-open/**                          M3 page
src/app/(dashboard)/settings/_components/PreopenQcSection.tsx   M1
src/app/m/(app)/voucher-forms/_components/preopen/**     M2 TyreGrid, gate, action-item photos, config hook
src/components/preopen/**                                M4 alert, dialog, hooks
src/components/mobile/PreOpenBlockedCard.tsx             M4
e2e/preopen.{spec,setup,teardown,state}.ts, e2e/playwright.preopen.config.ts   M5 (run only on user go-ahead)
docs/ops/preopen-qc-rollout.md                           M5
```

## Owner decisions (2026-11-04) — these OVERRIDE the defaults in the open questions below

- **Q1 Lapse triggers → any physical return.** `CHECK_IN`, `EXCHANGE_IN` and `PICKUP` of the plate all lapse an unconsumed passed check (Task 4.8 wires all three; the guard's defence-in-depth query adds `EXCHANGE_IN` / `PICKUP` too).
- **Q4 Superseding → the new check supersedes.** Creating a check for a plate lapses every older non-terminal check (SUBMITTED, IN_PREP, READY_FOR_QC, QC_FAILED) for that plate in the same create transaction, with a `SUPERSEDED` event naming the new ref; their OPEN / IN_PROGRESS actions close with them (status unchanged, check is terminal). An older QC_PASSED unconsumed check is also lapsed (the new pre-open is the truth).
- **Q5 Separation of duties → block self-verification.** The QC service refuses to verify an action whose `done_by_user_id` is the caller (409 `SELF_VERIFY`, message "Another QC Lead must verify an action you completed"). super_admin does not bypass this. The QC Log PDF and event trail record verifier ≠ doer.
- **Q11 Baseline → carry only unrepaired marks.** Marks whose BODYWORK action ended **DONE** (repaired in prep) are NOT carried; marks with a WAIVED action, or with no action, ARE carried as PRE_EXISTING (Task 4.15: exclude-repaired is the default, not an option).
- Q12 job-keyed handover, Q13 override consumption, Q14 phone-side completeness, Q15 nav/catalog: plan defaults accepted. Q16 screenshots: ask again at M5.

## Open questions / risks (raise with the user; do not decide silently)

1. **Lapse triggers.** E1 says `CHECK_IN`. `EXCHANGE_IN` (the outgoing car comes back) and `PICKUP` are also physical returns. The plan lapses on `CHECK_IN` only (Task 4.8). The guard's validity query adds defence in depth: any later `CHECK_OUT` / `EXCHANGE_OUT` / `CHECK_IN` rental event for the plate makes a passed check invalid (Task 4.2).
2. **Consumption is "right after", not "same transaction".** The rental routes are autocommit and `recordRentalEvent` takes no exec. Consumption runs straight after the event, idempotent on the rental ref. A failed consume is logged and recorded as a `CONSUME_FAILED` event, and the defence-in-depth check above stops a stale pass being reused. Moving `recordRentalEvent` into a transaction is out of scope.
3. **Open-Close Delivered plate.** Task 4.7 must confirm which plate an Open-Close pair hands over (`fc_detailing_jobs.vehicle_number` is assumed) before wiring.
4. **Superseding.** A new pre-open for a plate that already has an un-passed check is not auto-lapsed. Both show in Prep. Should the older one be lapsed?
5. **Separation of duties.** Nothing stops one person who holds both `qc_lead` and `cce` from doing an action and verifying it. The spec does not require a separation.
6. **Walk-around semantics with only the pre-open flag on.** Generalising the walk-around flag to `damageBillingEnabled() || preopenQcEnabled()` also gives the optional SWOP walk-around damage-billing semantics: a retake replaces the photo, and walk-around photos get their own budget of 8. That is strictly better, but it is a change.
7. **QC pass suggests "Available".** Confirming it runs `clearReplacement` (unassigns replacement covers), exactly as damage billing does.
8. **Custom-role collision.** If any environment already has a custom role keyed `qc_lead`, the role picker lists it twice. The runbook checks for it.
9. **Baseline stability.** Once a passed check is consumed, the open leg's later autosaves must still resolve the same baseline. Task 4.14 prefers the condition's stored `baseline_condition_id`; review it carefully.
10. **Dual-master cascade.** AGENTS.md asks for status writes to cascade through `changeVehicleStatus`. Pending QC has no valid canonical path from AVAILABLE, so the plan follows the damage-billing precedent: the availability register only. If the user wants a canonical mirror (for example `PENDING_QC → AVAILABLE` on QC pass when `canTransition` allows it), add it as a best-effort step outside the transaction.
11. **Repaired damage carried as "already there" (§8).** The spec carries **all** of the QC-passed pre-open's marks into the open leg as PRE_EXISTING. A mark whose BODYWORK action was **Done** (the panel was repaired in prep) is then recorded as existing damage, so a customer who later damages the same spot is not billed for it. The plan follows the spec literally (Task 4.15) but adds an `excludeRepaired` seam. The owner must choose: (a) carry all marks (spec as written); (b) carry only marks whose action was WAIVED (left as is); (c) carry repaired marks as RESOLVED.
12. **One handover recorded at two points.** An Open Rental job can be handed over and recorded on the web Open Rentals check-out, on the phone's `/m/rentals?jobId=` check-out **and** with detailing **Delivered**. With "one sign-off = one handover", the second record would see the check as used and, in block mode, stop the CCR. The plan adds a **job-keyed handover** (Tasks 4.1–4.7): when a Command Center job id is known and verified server-side (same plate, rental job), the consume ref is `job:<id>`, and a check consumed by that same job reads as clear for that job only. Confirm this is wanted.
13. **Override consumption (`consumed_by_kind = OVERRIDE`).** The spec lists OVERRIDE as a consumed kind. The plan applies it as: after an overridden booking that physically hands the car over (not Add job), the plate's latest check that is not yet terminal (SUBMITTED, IN_PREP, READY_FOR_QC, QC_FAILED or QC_PASSED) is marked CONSUMED with kind OVERRIDE, so a stale prep record cannot be signed and reused later. Confirm, or say the override should leave the check alone.
14. **Stage 1 answers after the staff signature.** The only signature sits on the bodywork section, so signing locks only the bodywork condition. Tyres, interior, kit and electrical answers stay editable until Issue, and the completeness gate is client-side (Task 2.5 also gates Issue). Server-side, derivation tolerates blanks. Confirm that is acceptable, or require a server-side completeness check at generate (which turns a replayed offline generate into a permanent rejection).
15. **Nav roles and the catalog.** The spec's view roles do not include `branch_manager`, so the plan's nav item omits it (it would otherwise show a page that answers 403). The `pre-open` catalog module also appears in Settings → Access control even with the flag off (permission data, not behaviour). Confirm both.
16. **Visual screenshots need a running app.** Task 5.5 Step 5 needs `next dev`. Starting a dev server reads `.env` and may reach the database through auth or layout code, which HARD RULE 1 forbids. The plan therefore runs that step only on the user's go-ahead, with the DB env pointed at an unreachable host.
