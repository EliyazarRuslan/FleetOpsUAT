# Multi-Root Replacement Cover (one cover vehicle, many contract vehicles)

**Date:** 2026-09-28
**Status:** Approved design, awaiting implementation plan
**Branch:** feat/preventive-maintenance (or a dedicated `feat/multi-root-cover` branch)

## Problem

Today the replacement chain models **one root, many covers over time**: contract
vehicle A is covered by B, then C swaps in for B, and so on. `fc_replacement_events`
is the hop history and `fc_replacement_pool.replacement_for` always points at the
root.

Operations also need the inverse: **one cover, many roots at once**. Customer ABC
runs Veh 1, Veh 2, Veh 3 and has been issued spare VEH12. Veh 1 goes to workshop and
VEH12 covers it. Before Veh 1 returns, Veh 2 also goes in and VEH12 must now cover
Veh 2 as well. Later Veh 3 too. FleetOps must record that VEH12 covers all three,
track days per contract vehicle, and release each cover independently as the contract
vehicles return.

Today this breaks in four places:

| Assumption | Where |
|---|---|
| One root per cover row | `fc_replacement_pool.replacement_for` is a single plate |
| One root per availability row | `fc_vehicle_availability.replacement_info` = `Replacement for X` |
| Releasing a cover closes everything | `releasePreviousCover()` closes all open events for the cover, any root |
| A cover has one parent | `resolveRootVehicle()` walks a single `replacement_for` |

`fc_replacement_events` itself already permits many open rows per `covering_vehicle`
(no unique constraint), so the events table can hold the new state without change.

## Decision

**Approach A: events table is the truth; the pool row holds only a primary root.**
No new tables, no migration. Two distinct operations:

- **Swap** (existing): C takes over root A from B. B is released.
- **Extend** (new): a cover that is already out adds another root. Nothing is released.

Rejected: a junction table (duplicates open events, two sources of truth) and
customer-level cover (bigger model change; user rejected).

## Invariants

1. **Per root, at most one active cover.** Unchanged. Enforced by `recordAssignment`
   (closes any open event for the root) and `releaseOtherCovers`.
2. **Per cover, N active roots.** New. One open event per root it covers.
3. **A cover is "out" while it has at least one open event.** Pool status and the
   availability mirror only return when the last open event closes.
4. `fc_replacement_pool.replacement_for` = **primary root** = the earliest
   still-open root for that cover. Repointed on partial release. UI derives the full
   list from events, never from this column.
5. `fc_vehicle_availability.replacement_info` = derived
   `Replacement for VEH1, VEH2` (roots sorted by `assigned_at`, 255-char cap).

## 1. Data model

No schema change. Existing rows where one cover already has two open events (data
drift from the old model) become a legitimate state and need no backfill.

## 2. Chain helpers (`src/server/replacements/chain.ts`)

New:

- `getOpenCoversOf(pool, cover)` → `{ eventId, rootVehicle, assignedAt }[]`
  (open events where `covering_vehicle = cover`, ordered by `assigned_at`).
- `releaseCoverForRoot(pool, cover, root, { releasedBy, releasedStatus })`
  - closes the single open event `(cover, root)`;
  - then `reconcileCoverRow(pool, cover, ...)`:
    - other open events remain → set `replacement_for` to the earliest open root,
      re-derive `replacement_info`, leave status untouched;
    - none remain → delegate to `releasePreviousCover` (full release: pool status,
      events, availability mirror).
  - Never throws; logs with `console.error` (matches sibling helpers).
- `deriveReplacementInfo(roots: string[])` (pure, in `src/lib/replacementChain.ts`)
  → `Replacement for A, B`.

Changed:

- `resolveRootVehicle(pool, target)` reads **open events first** (target as
  `covering_vehicle`), pool column as fallback. Result type becomes
  `{ kind: 'root', root } | { kind: 'ambiguous', roots }`. A target covering more
  than one root is ambiguous; callers return HTTP 400
  `"<target> covers A, B — pick which one"` and the UI resubmits with an explicit
  root. Cycle guard unchanged.

Unchanged: `getActiveCover`, `recordAssignment`, `releaseOtherCovers`,
`getChainSummaries`, `releaseCoverEvents`. `releasePreviousCover` keeps its meaning
of **full release** and keeps serving unassign, SRT replacement-rejected and swap.

## 3. Assign flow

Applies to all three assign sources:

- `PATCH /api/fleet/replacements` (pool, `source: 'POOL'`)
- `POST /api/vehicle-availability/assign-replacement` (`source: 'AVAILABILITY'`)
- SRT form path (`source: 'SRT_FORM'`)

New optional body field `coverMode: 'swap' | 'extend'`.

Resolution rule when the **candidate cover already has open events**:

- `coverMode` omitted → treat as `extend` (the operational default the user asked for).
- `extend`:
  1. Resolve the root for the target as today (target may itself be a cover).
  2. Enforce the root invariant: if the root already has a different active cover,
     release it via the existing swap path (`releasePreviousCover` on that other
     cover). The candidate's own other roots are **not** touched.
  3. Same root already covered by this candidate → HTTP 409 `"already covers"`.
  4. Pool row: keep `replacement_for` (primary) and `status` as-is. Do not overwrite
     with the new root. The PATCH drops `replacementFor` from its SET list in this
     mode.
  5. `recordAssignment({ root, cover, replacedVehicle: null, reason, source })`.
  6. Re-derive `replacement_info` on the cover's availability row.
- `swap`: existing behaviour — release all of the candidate's roots
  (`releasePreviousCover`), then assign as today.

Candidate cover with **no** open events → existing flow, `coverMode` ignored.

## 4. Cover lookup endpoint

`GET /api/fleet/replacements/cover?vehicle=<target>&candidate=<cover>`

Existing response (root + active cover of the target) unchanged. When `candidate` is
supplied, add:

```json
"candidateCovers": [{ "root": "VEH1", "assignedAt": "...", "days": 4 }]
```

Modals (command-center `AssignReplacementModal`, `AssignRegisterModal`, SRT form):

- When `candidateCovers` is non-empty, show a banner
  "VEH12 currently covers Veh 1" with a radio:
  - **Also cover Veh 2** (default) → `coverMode: 'extend'`.
  - **Move to Veh 2** → `coverMode: 'swap'`; reveals the existing released-status
    select for the released roots.
- The existing root-side takeover banner ("B currently covers A") remains and can
  appear alongside.

## 5. Per-root release

New `POST /api/fleet/replacements/release-root`
body `{ vehicle, root, releasedStatus?: 'Available' | 'Workshop' | 'Pending QC' }`
→ `releaseCoverForRoot`. Gated under the `vehicle-availability` module like its
siblings (`unassign`, `move-to-availability`).

UI:

- Pool `ExpandedDetail` and `AvailabilityRowDetail` list the cover's open roots, each
  with days on cover and a **Release** button.
- Releasing the last root is a full release: the same status select as unassign
  appears.
- `unassign` = release all roots (unchanged).
- Mobile SRT `replacement-rejected` = release all (vehicle was driven, goes to
  Pending QC) — unchanged.
- No auto-release on detailing/recovery job completion. None exists today; manual
  release stays the rule.

## 6. Read side

- Per-root chain chips, ordinals and days are unchanged. Veh 1, Veh 2, Veh 3 each
  show VEH12 as their 1st replacement.
- New cover-side badge `CoverLoadChip` ("Covers 3") with a popover listing roots and
  days each. Rendered in `PoolTableLg`/`PoolTableMd` and `AvailabilityRowDetail`.
  Served by `GET /api/fleet/replacements/chains?covers=VEH12,...` (new param,
  same batching and caps as `roots`). Hook: extend `useChainSummaries` or add
  `useCoverLoads`.
- Utilization (`src/server/utilization.ts`): overlay `covers` label joins all roots
  (`VEH1, VEH2`); the vehicle counts as utilized once.
- Reports (`src/server/reports/replacements.ts`): per-root rows unchanged. Any
  per-cover day total must use the union span of its events, not the sum.
- Incentive "Replacement Issued Tier": one issuance per root (three for the example).
  Unchanged.
- `move-to-availability` guard: block while the vehicle has any open event
  (count from `fc_replacement_events`) instead of checking `replacement_for`.

## 7. Errors and consistency

- Chain writes remain best-effort (try/catch + `console.error`), matching the
  codebase. Order inside the assign path: pool UPDATE → event insert → reconcile →
  availability mirror.
- Cycle (assigning Veh 1 to cover VEH12 while VEH12 covers Veh 1) → HTTP 400 with an
  explicit message; the existing cycle guard in `resolveRootVehicle` backs it.
- Ambiguous root → HTTP 400 (section 2). Duplicate root → HTTP 409 (section 3).
- All input validated with `zod` at the boundary; every SQL value parameterised.
- RBAC deny-by-default: new route and new body field go through the existing
  `vehicle-availability` field-permission gates. Add the route to the authz contract
  tests.

## 8. Testing (TDD, vitest)

- `chain.test.ts`: extend keeps other open events; partial release repoints primary
  and re-derives `replacement_info`; last release performs full release; ambiguous
  resolve; cycle guard.
- `replacementChain.test.ts` (lib): `deriveReplacementInfo`.
- Route tests: pool PATCH extend / swap / 409 duplicate / 400 ambiguous;
  `assign-replacement` extend; `release-root` partial and last; `cover` with
  `candidate`.
- Modal tests: banner shows when `candidateCovers` non-empty; default radio =
  extend; swap reveals status select; request body carries `coverMode`.
- `CoverLoadChip` unit test.
- Authz contract tests for `release-root`.

## Out of scope

- Auto-release on job completion.
- Customer-level cover assignment.
- Changing incentive counting rules.
- Any migration or backfill.
