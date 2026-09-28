# Multi-Root Replacement Cover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let one cover vehicle (VEH12) actively cover several contract vehicles (Veh 1, Veh 2, Veh 3) at once, with per-root tracking and per-root release.

**Architecture:** `fc_replacement_events` (one open row per root a cover holds) is the truth. `fc_replacement_pool.replacement_for` becomes the *primary* (earliest open) root; `fc_vehicle_availability.replacement_info` becomes a derived list. Assign endpoints gain `coverMode: 'extend' | 'swap'`. A new `release-root` endpoint closes one root; the last root closing performs the existing full release.

**Tech Stack:** Next.js 16 App Router, React 19, mssql raw SQL (`getPool` / `getReadPool`), zod, vitest + @testing-library/react, TanStack Query.

**Spec:** `docs/superpowers/specs/2026-09-28-multi-root-replacement-cover-design.md`

**Spec amendments locked in here (found while planning):**
- There is no separate SRT-form assign endpoint. `source: 'SRT_FORM'` is only a type literal; the SRT form goes through `AssignReplacementModal` → the two existing endpoints. Only two assign routes change.
- The modal only lists candidates with status Available / Interim, so a vehicle already on cover is never offered. Task 10 adds an **On cover** tab so VEH12 can be picked for Veh 2. The modal already learns the candidate's open roots from that tab's data, so the `candidate=` query param on `/cover` (spec §4) is not needed and is not built. `/chains?covers=` (spec §6) serves both the tab and the chips.
- `release-root` reuses the existing `unassign-replacement` access action; no catalog change.

---

## File map

| File | Change |
|---|---|
| `src/lib/replacementChain.ts` | + `CoverLoad` types, `deriveReplacementInfo`, `replacementInfoRoots`, `coverLoadChipLabel` |
| `src/lib/replacementChain.test.ts` | new — pure helper tests |
| `src/server/replacements/chain.ts` | + `getOpenCoversOf`, `resolveRoot`, `closeCoverEvents`, `reconcileCoverRow`, `releaseCoverForRoot`, `getCoverLoads`; `resolveRootVehicle` becomes events-first wrapper |
| `src/server/replacements/chain.test.ts` | + tests for the above |
| `src/app/api/fleet/replacements/route.ts` | PATCH: `coverMode`, ambiguous 400, cycle 400, duplicate 409, extend keeps primary |
| `src/app/api/fleet/replacements/route.test.ts` | + PATCH extend/swap tests |
| `src/app/api/vehicle-availability/assign-replacement/route.ts` | same as PATCH |
| `src/app/api/vehicle-availability/assign-replacement/route.test.ts` | new |
| `src/app/api/fleet/replacements/cover/route.ts` | ambiguous → `roots` in response |
| `src/app/api/fleet/replacements/chains/route.ts` | + `covers=` param |
| `src/app/api/fleet/replacements/chains/route.test.ts` | new |
| `src/app/api/fleet/replacements/release-root/route.ts` | new |
| `src/app/api/fleet/replacements/release-root/route.test.ts` | new |
| `src/app/api/__contract__/vehicle-ops.authz.contract.test.ts` | + release-root row |
| `src/app/api/fleet/replacements/move-to-availability/route.ts` | guard on open events |
| `src/hooks/useCoverLoads.ts` | new |
| `src/components/replacements/CoverLoadChip.tsx` | new |
| `src/components/replacements/CoverLoadChip.test.tsx` | new |
| `src/components/replacements/OpenCoversList.tsx` | new — roots + Release buttons |
| `src/components/replacements/OpenCoversList.test.tsx` | new |
| `src/app/(dashboard)/replacements/_components/ExpandedDetail.tsx` | render `OpenCoversList` |
| `src/app/(dashboard)/replacements/_components/PoolTableLg.tsx`, `PoolTableMd.tsx` | render `CoverLoadChip` |
| `src/app/(dashboard)/replacements/page.tsx` | `useCoverLoads` for page plates, pass `loadFor` |
| `src/components/vehicle-availability/AvailabilityRowDetail.tsx` | multi-root chips + `OpenCoversList` |
| `src/app/(dashboard)/command-center/_components/AssignReplacementModal.tsx` | On cover tab, `ExtendPanel`, `coverMode` |
| `src/app/(dashboard)/command-center/_components/AssignReplacementModal.test.tsx` | new (or extend if exists) |
| `src/server/utilization.ts` | `covers` joins roots |

---

### Task 1: Pure helpers in `src/lib/replacementChain.ts`

**Files:**
- Modify: `src/lib/replacementChain.ts`
- Create: `src/lib/replacementChain.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/replacementChain.test.ts
import { describe, it, expect } from 'vitest';
import {
  deriveReplacementInfo,
  replacementInfoRoots,
  coverLoadChipLabel,
  type CoverLoad,
} from './replacementChain';

describe('deriveReplacementInfo', () => {
  it('joins roots in order with the shared prefix', () => {
    expect(deriveReplacementInfo(['SGA1A', 'SGB2B'])).toBe('Replacement for SGA1A, SGB2B');
  });
  it('is null for no roots', () => {
    expect(deriveReplacementInfo([])).toBeNull();
  });
  it('uppercases and dedupes', () => {
    expect(deriveReplacementInfo(['sga1a', 'SGA1A', ' sgb2b '])).toBe('Replacement for SGA1A, SGB2B');
  });
});

describe('replacementInfoRoots', () => {
  it('parses a single root', () => {
    expect(replacementInfoRoots('Replacement for SGA1A')).toEqual(['SGA1A']);
  });
  it('parses a comma list', () => {
    expect(replacementInfoRoots('Replacement for SGA1A, SGB2B')).toEqual(['SGA1A', 'SGB2B']);
  });
  it('returns [] for anything else', () => {
    expect(replacementInfoRoots(null)).toEqual([]);
    expect(replacementInfoRoots('Short term')).toEqual([]);
  });
});

describe('coverLoadChipLabel', () => {
  const load = (n: number): CoverLoad => ({
    coveringVehicle: 'SGZ9Z',
    roots: Array.from({ length: n }, (_, i) => ({
      eventId: i + 1, rootVehicle: `R${i}`, assignedAt: null, days: null,
    })),
  });
  it('is null for zero or one root', () => {
    expect(coverLoadChipLabel(undefined)).toBeNull();
    expect(coverLoadChipLabel(load(1))).toBeNull();
  });
  it('reads "Covers N" from two roots', () => {
    expect(coverLoadChipLabel(load(3))).toBe('Covers 3');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/replacementChain.test.ts`
Expected: FAIL — `deriveReplacementInfo` is not exported.

- [ ] **Step 3: Implement**

Append to `src/lib/replacementChain.ts`:

```ts
/** One root a cover vehicle is currently out for. */
export interface CoverLoadEntry {
  eventId: number;
  rootVehicle: string;
  assignedAt: string | null;
  /** Whole days on cover for this root, counted to now. */
  days: number | null;
}

/** Everything one cover vehicle is holding right now — the inverse of ChainSummary. */
export interface CoverLoad {
  coveringVehicle: string;
  roots: CoverLoadEntry[];
}

export const REPLACEMENT_INFO_PREFIX = 'Replacement for ';

/** Derived fc_vehicle_availability.replacement_info — `Replacement for A, B`; null when empty. */
export function deriveReplacementInfo(roots: readonly string[]): string | null {
  const plates = normalizeRootPlates(roots);
  return plates.length === 0 ? null : `${REPLACEMENT_INFO_PREFIX}${plates.join(', ')}`;
}

/** Inverse of deriveReplacementInfo. `Replacement for A, B` → ['A','B']; anything else → []. */
export function replacementInfoRoots(info: string | null | undefined): string[] {
  const match = /^replacement for\s+(.+)$/i.exec(info?.trim() ?? '');
  return match ? normalizeRootPlates(match[1].split(',')) : [];
}

/** "Covers 3" once a cover holds two or more roots; null otherwise (single cover is normal). */
export function coverLoadChipLabel(load: CoverLoad | undefined): string | null {
  if (!load || load.roots.length < 2) return null;
  return `Covers ${load.roots.length}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/replacementChain.test.ts`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add src/lib/replacementChain.ts src/lib/replacementChain.test.ts
git commit -m "feat(replacements): pure helpers for multi-root cover info"
```

---

### Task 2: Server chain helpers

**Files:**
- Modify: `src/server/replacements/chain.ts`
- Modify: `src/server/replacements/chain.test.ts`

- [ ] **Step 1: Write the failing tests** (append to `chain.test.ts`; `makePool` and `iso` already exist there)

```ts
import {
  getOpenCoversOf, resolveRoot, releaseCoverForRoot, reconcileCoverRow, getCoverLoads,
} from './chain';

describe('getOpenCoversOf', () => {
  it('returns open roots for a cover, oldest first', async () => {
    const { pool, queries } = makePool([[
      { id: 7, root_vehicle: 'SGA1A', assigned_at: iso(5) },
      { id: 9, root_vehicle: 'SGB2B', assigned_at: iso(2) },
    ]]);
    const open = await getOpenCoversOf(pool as never, ' sgz9z ');
    expect(queries[0].inputs).toEqual({ cover: 'SGZ9Z' });
    expect(queries[0].sql).toContain('released_at IS NULL');
    expect(open.map((o) => o.rootVehicle)).toEqual(['SGA1A', 'SGB2B']);
  });
});

describe('resolveRoot', () => {
  it('is the target itself when it covers nothing (events and pool empty)', async () => {
    const { pool } = makePool([[], []]);
    expect(await resolveRoot(pool as never, 'SGA1A')).toEqual({ kind: 'root', root: 'SGA1A' });
  });

  it('walks one open event up to the contract vehicle', async () => {
    // hop 1: SGZ9Z has one open event for SGA1A; hop 2: SGA1A covers nothing.
    const { pool } = makePool([
      [{ id: 1, root_vehicle: 'SGA1A', assigned_at: iso(1) }],
      [], [],
    ]);
    expect(await resolveRoot(pool as never, 'SGZ9Z')).toEqual({ kind: 'root', root: 'SGA1A' });
  });

  it('falls back to the pool column when no events exist', async () => {
    const { pool } = makePool([
      [], [{ replacement_for: 'SGA1A' }],
      [], [],
    ]);
    expect(await resolveRoot(pool as never, 'SGZ9Z')).toEqual({ kind: 'root', root: 'SGA1A' });
  });

  it('is ambiguous when the target covers several roots', async () => {
    const { pool } = makePool([[
      { id: 1, root_vehicle: 'SGA1A', assigned_at: iso(3) },
      { id: 2, root_vehicle: 'SGB2B', assigned_at: iso(1) },
    ]]);
    expect(await resolveRoot(pool as never, 'SGZ9Z')).toEqual({ kind: 'ambiguous', roots: ['SGA1A', 'SGB2B'] });
  });

  it('stops on a cycle', async () => {
    const { pool } = makePool([
      [{ id: 1, root_vehicle: 'SGB2B', assigned_at: iso(1) }],
      [{ id: 2, root_vehicle: 'SGA1A', assigned_at: iso(1) }],
    ]);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await resolveRoot(pool as never, 'SGA1A')).toEqual({ kind: 'root', root: 'SGB2B' });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('releaseCoverForRoot', () => {
  it('closes one event and repoints the primary when other roots remain', async () => {
    // q0: UPDATE close event; q1: remaining open covers; q2: pool repoint; q3: availability mirror
    const { pool, queries } = makePool([
      [], [{ id: 9, root_vehicle: 'SGB2B', assigned_at: iso(2) }], [], [],
    ]);
    const result = await releaseCoverForRoot(pool as never, 'SGZ9Z', 'SGA1A', { releasedBy: 'u@x', releasedStatus: 'Available' });
    expect(result.remainingRoots).toEqual(['SGB2B']);
    expect(queries[0].sql).toMatch(/UPDATE fc_replacement_events[\s\S]*root_vehicle = @root/);
    expect(queries[0].inputs).toMatchObject({ cover: 'SGZ9Z', root: 'SGA1A', by: 'u@x', st: 'Available' });
    expect(queries[2].sql).toContain('UPDATE fc_replacement_pool');
    expect(queries[2].inputs).toMatchObject({ primary: 'SGB2B' });
    expect(queries[3].sql).toContain('UPDATE fc_vehicle_availability');
    expect(queries[3].inputs).toMatchObject({ info: 'Replacement for SGB2B' });
  });

  it('performs the full release when the last root closes', async () => {
    // q0: close; q1: remaining = none; then releasePreviousCover: q2 pool, q3 events, q4 availability
    const { pool, queries } = makePool([[], [], [], [], []]);
    const result = await releaseCoverForRoot(pool as never, 'SGZ9Z', 'SGA1A', { releasedBy: 'u@x', releasedStatus: 'Workshop' });
    expect(result.remainingRoots).toEqual([]);
    expect(queries[2].sql).toMatch(/UPDATE fc_replacement_pool[\s\S]*replacement_for = NULL/);
    expect(queries[2].inputs).toMatchObject({ st: 'Workshop' });
  });
});

describe('reconcileCoverRow', () => {
  it('re-derives primary and replacement_info from open events', async () => {
    const { pool, queries } = makePool([
      [{ id: 1, root_vehicle: 'SGA1A', assigned_at: iso(3) }, { id: 2, root_vehicle: 'SGB2B', assigned_at: iso(1) }],
      [], [],
    ]);
    await reconcileCoverRow(pool as never, 'SGZ9Z');
    expect(queries[1].inputs).toMatchObject({ primary: 'SGA1A' });
    expect(queries[2].inputs).toMatchObject({ info: 'Replacement for SGA1A, SGB2B' });
  });

  it('is a no-op when there are no open events', async () => {
    const { pool, queries } = makePool([[]]);
    await reconcileCoverRow(pool as never, 'SGZ9Z');
    expect(queries).toHaveLength(1);
  });
});

describe('getCoverLoads', () => {
  it('groups open events by cover in one query', async () => {
    const { pool, queries } = makePool([[
      { id: 1, covering_vehicle: 'SGZ9Z', root_vehicle: 'SGA1A', assigned_at: iso(3) },
      { id: 2, covering_vehicle: 'SGZ9Z', root_vehicle: 'SGB2B', assigned_at: iso(1) },
      { id: 3, covering_vehicle: 'SGY8Y', root_vehicle: 'SGC3C', assigned_at: iso(1) },
    ]]);
    const loads = await getCoverLoads(pool as never, ['sgz9z', 'SGY8Y', 'SGX7X']);
    expect(queries).toHaveLength(1);
    expect(loads.get('SGZ9Z')!.roots.map((r) => r.rootVehicle)).toEqual(['SGA1A', 'SGB2B']);
    expect(loads.get('SGZ9Z')!.roots[0].days).toBe(3);
    expect(loads.get('SGY8Y')!.roots).toHaveLength(1);
    expect(loads.has('SGX7X')).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/server/replacements/chain.test.ts`
Expected: FAIL — named exports missing.

- [ ] **Step 3: Implement in `chain.ts`**

Add imports at top:

```ts
import { normalizeRootPlates, deriveReplacementInfo, type ChainSummary, type CoverLoad } from '@/lib/replacementChain';
```

Add after `MAX_SUMMARY_HOPS`:

```ts
export interface OpenCover {
  eventId: number;
  rootVehicle: string;
  assignedAt: Date | string | null;
}

/** Every root a cover vehicle currently holds (open events), oldest first. */
export async function getOpenCoversOf(pool: ConnectionPool, coveringVehicle: string): Promise<OpenCover[]> {
  const res = await pool.request()
    .input('cover', sql.NVarChar(20), coveringVehicle.trim().toUpperCase())
    .query(`
      SELECT id, root_vehicle, assigned_at FROM fc_replacement_events
      WHERE covering_vehicle = @cover AND released_at IS NULL
      ORDER BY assigned_at ASC, id ASC
    `);
  return (res.recordset as Array<{ id: number; root_vehicle: string; assigned_at: Date | string | null }>)
    .map((r) => ({ eventId: r.id, rootVehicle: String(r.root_vehicle).trim().toUpperCase(), assignedAt: r.assigned_at }))
    .filter((r) => r.rootVehicle.length > 0);
}

export type RootResolution =
  | { kind: 'root'; root: string }
  | { kind: 'ambiguous'; roots: string[] };

/**
 * Resolve the root contract vehicle for an assignment target, open events
 * first (system of record), pool column as the legacy fallback. A target that
 * itself covers more than one root is ambiguous — the caller must be told
 * which root the new cover is for.
 */
export async function resolveRoot(pool: ConnectionPool, target: string): Promise<RootResolution> {
  let current = target.trim().toUpperCase();
  const seen = new Set<string>([current]);
  for (let hop = 0; hop < MAX_CHAIN_HOPS; hop++) {
    const open = await getOpenCoversOf(pool, current);
    if (open.length > 1) return { kind: 'ambiguous', roots: open.map((o) => o.rootVehicle) };
    let parent: string | null = open[0]?.rootVehicle ?? null;
    if (!parent) {
      const res = await pool.request()
        .input('veh', sql.NVarChar(50), current)
        .query(`
          SELECT TOP 1 replacement_for FROM fc_replacement_pool
          WHERE UPPER(vehicle) = @veh
            AND replacement_for IS NOT NULL AND replacement_for <> ''
        `);
      const legacy = res.recordset[0]?.replacement_for as string | undefined;
      parent = legacy ? String(legacy).trim().toUpperCase() : null;
    }
    if (!parent) return { kind: 'root', root: current };
    if (seen.has(parent)) {
      console.error(`[replacement chain] cycle detected at ${parent} (from ${target}) — stopping`);
      return { kind: 'root', root: current };
    }
    seen.add(parent);
    current = parent;
  }
  return { kind: 'root', root: current };
}
```

Replace the body of the existing `resolveRootVehicle` with a wrapper (keep its export for the chat tools and tests):

```ts
/** String-only view of resolveRoot(); an ambiguous target resolves to its primary (earliest) root. */
export async function resolveRootVehicle(pool: ConnectionPool, target: string): Promise<string> {
  const r = await resolveRoot(pool, target);
  return r.kind === 'root' ? r.root : r.roots[0];
}
```

Add after `releaseCoverEvents`:

```ts
/** Close the open events for specific roots of a cover — no pool / mirror side effects. */
export async function closeCoverEvents(
  pool: ConnectionPool,
  coveringVehicle: string,
  roots: readonly string[],
  releasedBy: string | null,
  releasedStatus: string | null,
): Promise<void> {
  const cover = coveringVehicle.trim().toUpperCase();
  for (const root of normalizeRootPlates(roots)) {
    await pool.request()
      .input('cover', sql.NVarChar(20), cover)
      .input('root', sql.NVarChar(20), root)
      .input('by', sql.NVarChar(200), releasedBy)
      .input('st', sql.NVarChar(50), releasedStatus)
      .query(`
        UPDATE fc_replacement_events
        SET released_at = GETDATE(), released_by = @by, released_status = @st
        WHERE covering_vehicle = @cover AND root_vehicle = @root AND released_at IS NULL
      `);
  }
}

/**
 * Re-derive the cover's pool primary root (earliest open) and the availability
 * register's replacement_info from its open events. No-op when nothing is
 * open — full release is releasePreviousCover's job. Never throws.
 */
export async function reconcileCoverRow(pool: ConnectionPool, coveringVehicle: string): Promise<string[]> {
  const cover = coveringVehicle.trim().toUpperCase();
  try {
    const roots = (await getOpenCoversOf(pool, cover)).map((o) => o.rootVehicle);
    if (roots.length === 0) return [];
    await pool.request()
      .input('cover', sql.NVarChar(50), cover)
      .input('primary', sql.NVarChar(20), roots[0])
      .query(`
        UPDATE fc_replacement_pool
        SET replacement_for = @primary, updated_at = GETDATE()
        WHERE UPPER(vehicle) = @cover
      `);
    await pool.request()
      .input('cover', sql.NVarChar(20), cover)
      .input('info', sql.NVarChar(255), deriveReplacementInfo(roots))
      .query(`
        UPDATE fc_vehicle_availability
        SET replacement_info = @info, updated_at = GETDATE()
        WHERE vehicle_no = @cover AND status IN ('Replacement', 'Reserved For Replacement')
      `);
    return roots;
  } catch (err) {
    console.error(`[replacement chain] reconcile of ${cover} failed:`, err);
    return [];
  }
}

/**
 * Release one root from a cover. Other roots stay open and the cover stays
 * out; when the last root closes this is a full release (releasePreviousCover).
 * Never throws.
 */
export async function releaseCoverForRoot(
  pool: ConnectionPool,
  coveringVehicle: string,
  rootVehicle: string,
  opts: { releasedBy: string | null; releasedStatus?: string | null },
): Promise<{ remainingRoots: string[] }> {
  const cover = coveringVehicle.trim().toUpperCase();
  const root = rootVehicle.trim().toUpperCase();
  const status = opts.releasedStatus?.trim() || 'Workshop';
  try {
    await closeCoverEvents(pool, cover, [root], opts.releasedBy, status);
    const remaining = await getOpenCoversOf(pool, cover);
    if (remaining.length === 0) {
      await releasePreviousCover(pool, cover, { releasedBy: opts.releasedBy, releasedStatus: status });
      return { remainingRoots: [] };
    }
    return { remainingRoots: await reconcileCoverRow(pool, cover) };
  } catch (err) {
    console.error(`[replacement chain] release of ${cover} for ${root} failed:`, err);
    return { remainingRoots: [] };
  }
}

/** Open roots per cover for a page of plates — one query. Covers holding nothing are absent. */
export async function getCoverLoads(
  pool: ConnectionPool,
  coveringVehicles: readonly string[],
): Promise<Map<string, CoverLoad>> {
  const covers = normalizeRootPlates(coveringVehicles).slice(0, MAX_CHAIN_SUMMARY_ROOTS);
  const loads = new Map<string, CoverLoad>();
  if (covers.length === 0) return loads;

  const req = pool.request();
  const placeholders = covers.map((v, i) => { req.input(`c${i}`, sql.NVarChar(20), v); return `@c${i}`; }).join(',');
  const res = await req.query(`
    SELECT id, covering_vehicle, root_vehicle, assigned_at
    FROM fc_replacement_events
    WHERE released_at IS NULL AND covering_vehicle IN (${placeholders})
    ORDER BY covering_vehicle, assigned_at ASC, id ASC
  `);
  const now = new Date();
  for (const row of res.recordset as Array<{ id: number; covering_vehicle: string; root_vehicle: string; assigned_at: Date | string | null }>) {
    const cover = String(row.covering_vehicle ?? '').trim().toUpperCase();
    const root = String(row.root_vehicle ?? '').trim().toUpperCase();
    if (!cover || !root || cover === root) continue;
    let load = loads.get(cover);
    if (!load) { load = { coveringVehicle: cover, roots: [] }; loads.set(cover, load); }
    load.roots.push({
      eventId: row.id,
      rootVehicle: root,
      assignedAt: toIsoOrNull(row.assigned_at),
      days: coverDays(row.assigned_at, null, now),
    });
  }
  return loads;
}
```

Note `releaseCoverForRoot` calls `releasePreviousCover`, which is defined later in the file — function declarations hoist, so order is fine.

- [ ] **Step 4: Run tests**

Run: `npx vitest run src/server/replacements/chain.test.ts`
Expected: PASS. If `resolveRootVehicle` tests in the same file break because the mock now sees an events query before the pool query, update their `makePool` recordsets to `[[] /* events */, [{ replacement_for: ... }] /* pool */, ...]`.

- [ ] **Step 5: Commit**

```bash
git add src/server/replacements/chain.ts src/server/replacements/chain.test.ts
git commit -m "feat(replacements): multi-root chain helpers (open covers, per-root release, loads)"
```

---

### Task 3: Pool PATCH — `coverMode`

**Files:**
- Modify: `src/app/api/fleet/replacements/route.ts` (PATCH, lines ~252–420)
- Modify: `src/app/api/fleet/replacements/route.test.ts`

- [ ] **Step 1: Write failing tests** (append; the chain mock at the top of the file must gain `resolveRoot`, `getOpenCoversOf`, `closeCoverEvents`, `reconcileCoverRow` as `vi.fn()`; import `PATCH`)

```ts
import * as chain from '@/server/replacements/chain';

function patchReq(body: Record<string, unknown>) {
  return new NextRequest('http://x/api/fleet/replacements', {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

describe('PATCH coverMode', () => {
  beforeEach(() => {
    m.getUserFromRequest.mockResolvedValue({ email: 'cce@x', role: 'cce', roles: ['cce'] });
    vi.mocked(chain.resolveRoot).mockResolvedValue({ kind: 'root', root: 'SGB2B' });
    vi.mocked(chain.getActiveCover).mockResolvedValue(null);
    vi.mocked(chain.reconcileCoverRow).mockResolvedValue(['SGA1A', 'SGB2B']);
  });

  it('extend: keeps replacement_for, records a second open event, reconciles', async () => {
    // q0: self vehicle lookup; q1: UPDATE (skipped — no fields); q1: self lookup for events
    m.getPool.mockResolvedValue(makePool([[{ vehicle: 'SGZ9Z' }], [{ vehicle: 'SGZ9Z' }]]));
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGA1A', assignedAt: null }]);

    const res = await PATCH(patchReq({ id: 'p1', replacementFor: 'SGB2B', reasonCode: 'BREAKDOWN' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, data: { coverMode: 'extend', root: 'SGB2B' } });
    expect(chain.releasePreviousCover).not.toHaveBeenCalled();
    expect(chain.closeCoverEvents).not.toHaveBeenCalled();
    expect(chain.recordAssignment).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      rootVehicle: 'SGB2B', coveringVehicle: 'SGZ9Z', replacedVehicle: null, source: 'POOL',
    }));
    expect(chain.reconcileCoverRow).toHaveBeenCalledWith(expect.anything(), 'SGZ9Z');
  });

  it('swap: closes the cover\'s other roots before assigning', async () => {
    m.getPool.mockResolvedValue(makePool([[{ vehicle: 'SGZ9Z' }], [], [{ vehicle: 'SGZ9Z' }]]));
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGA1A', assignedAt: null }]);

    const res = await PATCH(patchReq({ id: 'p1', replacementFor: 'SGB2B', reasonCode: 'BREAKDOWN', coverMode: 'swap', releasedStatus: 'Workshop' }));
    expect(res.status).toBe(200);
    expect(chain.closeCoverEvents).toHaveBeenCalledWith(expect.anything(), 'SGZ9Z', ['SGA1A'], 'cce@x', 'Workshop');
  });

  it('409 when the cover already holds that root', async () => {
    m.getPool.mockResolvedValue(makePool([[{ vehicle: 'SGZ9Z' }]]));
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGB2B', assignedAt: null }]);
    const res = await PATCH(patchReq({ id: 'p1', replacementFor: 'SGB2B', reasonCode: 'BREAKDOWN' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('SGZ9Z already covers SGB2B');
  });

  it('400 when the target is an ambiguous multi-root cover', async () => {
    m.getPool.mockResolvedValue(makePool([[{ vehicle: 'SGZ9Z' }]]));
    vi.mocked(chain.resolveRoot).mockResolvedValue({ kind: 'ambiguous', roots: ['SGA1A', 'SGB2B'] });
    const res = await PATCH(patchReq({ id: 'p1', replacementFor: 'SGY8Y', reasonCode: 'BREAKDOWN' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('SGY8Y covers SGA1A, SGB2B — pick which one');
  });

  it('400 when a vehicle would cover itself', async () => {
    m.getPool.mockResolvedValue(makePool([[{ vehicle: 'SGB2B' }]]));
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([]);
    const res = await PATCH(patchReq({ id: 'p1', replacementFor: 'SGB2B', reasonCode: 'BREAKDOWN' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('SGB2B cannot cover itself');
  });
});
```

- [ ] **Step 2: Run** `npx vitest run src/app/api/fleet/replacements/route.test.ts` — expect FAIL.

- [ ] **Step 3: Implement.** In PATCH:

Destructure `coverMode: rawCoverMode` from `body` alongside `releasedStatus`. Replace the "Replacement chain (assign path)" block through the `chainHop = { root, replaced }` line with:

```ts
    const coverMode: 'swap' | 'extend' | null =
      rawCoverMode === 'swap' ? 'swap' : rawCoverMode === 'extend' ? 'extend' : null;
    let chainHop: { root: string; replaced: string | null; mode: 'swap' | 'extend' | 'none' } | null = null;
    const rawReplacementFor = 'replacementFor' in fields ? String(fields.replacementFor ?? '').trim() : '';
    if (rawReplacementFor) {
      const selfRow = await pool.request()
        .input('rid', sql.NVarChar(100), id)
        .query('SELECT vehicle FROM fc_replacement_pool WHERE id = @rid');
      const selfVehicle: string | null = selfRow.recordset[0]?.vehicle ?? null;
      const self = selfVehicle ? String(selfVehicle).trim().toUpperCase() : null;

      const resolution = await resolveRoot(pool, rawReplacementFor);
      if (resolution.kind === 'ambiguous') {
        return NextResponse.json(
          { success: false, error: `${rawReplacementFor.toUpperCase()} covers ${resolution.roots.join(', ')} — pick which one` },
          { status: 400 },
        );
      }
      const root = resolution.root;
      if (self && self === root) {
        return NextResponse.json({ success: false, error: `${self} cannot cover itself` }, { status: 400 });
      }

      // What this cover already holds — decides extend vs swap.
      const selfOpen = self ? await getOpenCoversOf(pool, self) : [];
      if (selfOpen.some((o) => o.rootVehicle === root)) {
        return NextResponse.json({ success: false, error: `${self} already covers ${root}` }, { status: 409 });
      }
      const otherRoots = selfOpen.map((o) => o.rootVehicle);
      const mode: 'swap' | 'extend' | 'none' = otherRoots.length > 0 ? (coverMode ?? 'extend') : 'none';

      if (mode === 'swap' && self) {
        await closeCoverEvents(pool, self, otherRoots, actorName, typeof releasedStatus === 'string' ? releasedStatus : null);
      }
      if (mode === 'extend') {
        // Keep the primary root and the current status — the cover is already out.
        delete fields.replacementFor;
        if (!('status' in rawFields)) delete fields.status;
      } else {
        fields.replacementFor = root;
      }

      // Root invariant: one active cover per root.
      const prev = await getActiveCover(pool, root);
      const replaced = prev && self && prev.coveringVehicle.toUpperCase() !== self ? prev.coveringVehicle : null;
      if (replaced) {
        await releasePreviousCover(pool, replaced, {
          releasedBy: actorName,
          releasedStatus: typeof releasedStatus === 'string' ? releasedStatus : null,
        });
      }
      chainHop = { root, replaced, mode };
    }
```

Update the import list to add `resolveRoot, getOpenCoversOf, closeCoverEvents, reconcileCoverRow` (remove `resolveRootVehicle` if unused).

Replace the `if (setClauses.length === 0) return ...` and the UPDATE with:

```ts
    if (setClauses.length === 0 && !chainHop) {
      return NextResponse.json({ success: false, error: 'No valid fields' }, { status: 400 });
    }
    if (setClauses.length > 0) {
      setClauses.push('updated_at = GETDATE()');
      await req.query(`UPDATE fc_replacement_pool SET ${setClauses.join(', ')} WHERE id = @id`);
    }
```

In the "Replacement chain: record the hop" block, after `releaseOtherCovers(...)` add:

```ts
        if (chainHop.mode !== 'none') await reconcileCoverRow(pool, String(selfVehicle));
```

Change the final success response of PATCH to:

```ts
    return NextResponse.json({
      success: true,
      data: chainHop ? { id, coverMode: chainHop.mode, root: chainHop.root } : { id },
    });
```

(Find the existing `return NextResponse.json({ success: true ...` at the end of PATCH and replace it.)

- [ ] **Step 4: Run** the test file — expect PASS, including the pre-existing PATCH tests. If an older test mocked `resolveRootVehicle`, switch it to `resolveRoot` returning `{ kind: 'root', root }` and add `getOpenCoversOf: vi.fn(async () => [])`.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/fleet/replacements/route.ts src/app/api/fleet/replacements/route.test.ts
git commit -m "feat(replacements): pool assign supports coverMode extend/swap"
```

---

### Task 4: Availability `assign-replacement` — `coverMode`

**Files:**
- Modify: `src/app/api/vehicle-availability/assign-replacement/route.ts`
- Create: `src/app/api/vehicle-availability/assign-replacement/route.test.ts`

- [ ] **Step 1: Write failing test**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  requireModuleAction: vi.fn(),
  getPool: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ AuthError: class extends Error { status = 403; } }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/lib/db', () => ({
  getPool: m.getPool,
  sql: { NVarChar: () => 'NVarChar', VarChar: () => 'VarChar', Int: 'Int' },
}));
vi.mock('@/lib/sgTime', () => ({ todaySg: () => '2026-09-28' }));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn(async () => {}) }));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: vi.fn(async () => null) } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: vi.fn() }));
vi.mock('@/server/detailing/rentalState', () => ({
  findRentalLaneJobsByCover: vi.fn(async () => []),
  recordRentalStateFlip: vi.fn(async () => {}),
}));
vi.mock('@/server/replacements/chain', () => ({
  resolveRoot: vi.fn(),
  getOpenCoversOf: vi.fn(),
  getActiveCover: vi.fn(),
  releasePreviousCover: vi.fn(),
  releaseOtherCovers: vi.fn(),
  recordAssignment: vi.fn(),
  closeCoverEvents: vi.fn(),
  reconcileCoverRow: vi.fn(),
}));

import * as chain from '@/server/replacements/chain';
import { POST } from './route';

function makePool(rowsList: unknown[][] = []) {
  let i = 0;
  const queries: string[] = [];
  const pool = {
    queries,
    request: vi.fn(() => {
      const c = {
        input: vi.fn(() => c),
        query: vi.fn(async (sqlText: string) => { queries.push(sqlText); return { recordset: rowsList[i++] || [], rowsAffected: [1] }; }),
      };
      return c;
    }),
  };
  return pool;
}
const req = (body: unknown) => new NextRequest('http://x/api/vehicle-availability/assign-replacement', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue({ email: 'cce@x', userId: 'u1', roles: ['cce'] });
  vi.mocked(chain.resolveRoot).mockResolvedValue({ kind: 'root', root: 'SGB2B' });
  vi.mocked(chain.getActiveCover).mockResolvedValue(null);
  vi.mocked(chain.reconcileCoverRow).mockResolvedValue(['SGA1A', 'SGB2B']);
});

describe('POST assign-replacement coverMode', () => {
  it('extend: does not reset the availability row or the pool primary', async () => {
    const pool = makePool([
      [{ vehicle_no: 'SGZ9Z', status: 'Replacement', make_model: 'Hiace', location: 'L1' }], // row
      [{ customer_name: 'ABC' }], // customer
      [], // detailing sync
      [{ id: 'p1' }], // pool row lookup
    ]);
    m.getPool.mockResolvedValue(pool);
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGA1A', assignedAt: null }]);

    const res = await POST(req({ id: 5, replacementFor: 'SGB2B', reasonCode: 'BREAKDOWN' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, data: { coverMode: 'extend', root: 'SGB2B' } });
    expect(pool.queries.some((q) => q.includes("SET status = 'Reserved For Replacement'"))).toBe(false);
    expect(pool.queries.some((q) => q.includes('UPDATE fc_detailing_jobs'))).toBe(true);
    expect(chain.recordAssignment).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ rootVehicle: 'SGB2B', coveringVehicle: 'SGZ9Z', source: 'AVAILABILITY' }));
    expect(chain.reconcileCoverRow).toHaveBeenCalledWith(expect.anything(), 'SGZ9Z');
  });

  it('swap: closes other roots then runs the normal assign', async () => {
    const pool = makePool([
      [{ vehicle_no: 'SGZ9Z', status: 'Replacement', make_model: null, location: null }],
      [{ customer_name: 'ABC' }], [], [], [],
    ]);
    m.getPool.mockResolvedValue(pool);
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGA1A', assignedAt: null }]);

    const res = await POST(req({ id: 5, replacementFor: 'SGB2B', reasonCode: 'BREAKDOWN', coverMode: 'swap', releasedStatus: 'Workshop' }));
    expect(res.status).toBe(200);
    expect(chain.closeCoverEvents).toHaveBeenCalledWith(expect.anything(), 'SGZ9Z', ['SGA1A'], 'cce@x', 'Workshop');
  });

  it('409 on duplicate root, 400 on ambiguous target, 400 on self-cover', async () => {
    m.getPool.mockResolvedValue(makePool([[{ vehicle_no: 'SGZ9Z', status: 'Replacement', make_model: null, location: null }]]));
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGB2B', assignedAt: null }]);
    expect((await POST(req({ id: 5, replacementFor: 'SGB2B' }))).status).toBe(409);

    m.getPool.mockResolvedValue(makePool([[{ vehicle_no: 'SGZ9Z', status: 'Available', make_model: null, location: null }]]));
    vi.mocked(chain.resolveRoot).mockResolvedValue({ kind: 'ambiguous', roots: ['SGA1A', 'SGB2B'] });
    expect((await POST(req({ id: 5, replacementFor: 'SGY8Y' }))).status).toBe(400);

    m.getPool.mockResolvedValue(makePool([[{ vehicle_no: 'SGB2B', status: 'Available', make_model: null, location: null }]]));
    vi.mocked(chain.resolveRoot).mockResolvedValue({ kind: 'root', root: 'SGB2B' });
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([]);
    expect((await POST(req({ id: 5, replacementFor: 'SGB2B' }))).status).toBe(400);
  });
});
```

- [ ] **Step 2: Run** — expect FAIL (`coverMode` ignored, `resolveRoot` not imported).

- [ ] **Step 3: Implement.**

Schema: add `coverMode: z.enum(['swap', 'extend']).optional(),`. Destructure `coverMode` from `parsed.data`.

Imports: replace `resolveRootVehicle` with `resolveRoot, getOpenCoversOf, closeCoverEvents, reconcileCoverRow`.

Reorder the top of the handler so the availability row is read **before** root resolution (the self-cover check needs `vehicleNo`), then:

```ts
    const resolution = await resolveRoot(pool, requestedFor);
    if (resolution.kind === 'ambiguous') {
      return NextResponse.json(
        { success: false, error: `${requestedFor} covers ${resolution.roots.join(', ')} — pick which one` },
        { status: 400 },
      );
    }
    const replacementFor = resolution.root;
    if (replacementFor === vehicleNo) {
      return NextResponse.json({ success: false, error: `${vehicleNo} cannot cover itself` }, { status: 400 });
    }
    const selfOpen = await getOpenCoversOf(pool, vehicleNo);
    if (selfOpen.some((o) => o.rootVehicle === replacementFor)) {
      return NextResponse.json({ success: false, error: `${vehicleNo} already covers ${replacementFor}` }, { status: 409 });
    }
    const otherRoots = selfOpen.map((o) => o.rootVehicle);
    const mode: 'swap' | 'extend' | 'none' = otherRoots.length > 0 ? (coverMode ?? 'extend') : 'none';
    if (mode === 'swap') {
      await closeCoverEvents(pool, vehicleNo, otherRoots, user.email, releasedStatus ?? null);
    }
    const prevCover = await getActiveCover(pool, replacementFor);
```

Wrap the availability-row UPDATE (`SET status = 'Reserved For Replacement' ...`) and its audit in `if (mode !== 'extend') { ... }`. In the chain block, after `releaseOtherCovers(...)` add `if (mode !== 'none') await reconcileCoverRow(pool, vehicleNo);`. Wrap the pool-row sync (`SET status = 'Reserved For Replacement', replacement_for = @rf`) and the canonical `RESERVED` cascade in `if (mode !== 'extend') { ... }`. Detailing job sync runs in every mode.

Final response: `return NextResponse.json({ success: true, data: { coverMode: mode, root: replacementFor } });`

- [ ] **Step 4: Run** `npx vitest run src/app/api/vehicle-availability/assign-replacement/route.test.ts` — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/vehicle-availability/assign-replacement/
git commit -m "feat(availability): assign-replacement supports coverMode extend/swap"
```

---

### Task 5: `/cover` and `/chains` endpoints + hook

**Files:**
- Modify: `src/app/api/fleet/replacements/cover/route.ts`
- Modify: `src/app/api/fleet/replacements/chains/route.ts`
- Create: `src/app/api/fleet/replacements/chains/route.test.ts`
- Create: `src/hooks/useCoverLoads.ts`

- [ ] **Step 1: Failing test for chains `covers=`**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ getUserFromRequest: vi.fn(), getReadPool: vi.fn() }));
vi.mock('@/lib/auth', () => ({ getUserFromRequest: m.getUserFromRequest }));
vi.mock('@/lib/db', () => ({ getReadPool: m.getReadPool }));
vi.mock('@/server/replacements/chain', () => ({
  getChainSummaries: vi.fn(async () => new Map()),
  getCoverLoads: vi.fn(async () => new Map([['SGZ9Z', { coveringVehicle: 'SGZ9Z', roots: [] }]])),
  MAX_CHAIN_SUMMARY_ROOTS: 200,
}));
import * as chain from '@/server/replacements/chain';
import { GET } from './route';

beforeEach(() => { m.getUserFromRequest.mockResolvedValue({ email: 'u' }); m.getReadPool.mockResolvedValue({}); });

describe('GET /chains', () => {
  it('returns loads for covers= without requiring roots', async () => {
    const res = await GET(new NextRequest('http://x/api/fleet/replacements/chains?covers=sgz9z'));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.chains).toEqual({});
    expect(json.data.loads).toHaveProperty('SGZ9Z');
    expect(chain.getCoverLoads).toHaveBeenCalledWith(expect.anything(), ['SGZ9Z']);
    expect(chain.getChainSummaries).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run** — FAIL.

- [ ] **Step 3: Implement chains route.** Parse both params with the same `rootsSchema` (rename to `platesSchema`); when both empty return `{ chains: {}, loads: {} }`; call `getChainSummaries` only if roots non-empty and `getCoverLoads` only if covers non-empty; respond `{ success: true, data: { chains, loads } }` where `loads = Object.fromEntries(loadMap)`.

Cover route: replace `resolveRootVehicle` with `resolveRoot`; on ambiguous respond

```ts
      return NextResponse.json({
        success: true,
        data: { requested: vehicle.toUpperCase(), root: null, activeCover: null, ambiguousRoots: resolution.roots },
      });
```

Hook `src/hooks/useCoverLoads.ts`:

```ts
'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { normalizeRootPlates, type CoverLoad } from '@/lib/replacementChain';

interface LoadsResponse { success: boolean; data: { loads: Record<string, CoverLoad> } }

/** Open roots per cover for a page of plates, one request. Empty map on failure. */
export function useCoverLoads(coveringVehicles: readonly (string | null | undefined)[]) {
  const covers = useMemo(() => normalizeRootPlates(coveringVehicles).sort(), [coveringVehicles]);
  const { data } = useQuery<LoadsResponse>({
    queryKey: ['replacement-cover-loads', covers],
    enabled: covers.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await fetch(`/api/fleet/replacements/chains?covers=${encodeURIComponent(covers.join(','))}`);
      if (!res.ok) throw new Error('Failed to load cover loads');
      return res.json();
    },
  });
  return useMemo(() => new Map<string, CoverLoad>(Object.entries(data?.data?.loads ?? {})), [data]);
}
```

- [ ] **Step 4: Run** the chains test — PASS. Run `npx tsc --noEmit`.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/fleet/replacements/cover src/app/api/fleet/replacements/chains src/hooks/useCoverLoads.ts
git commit -m "feat(replacements): cover loads endpoint + hook; cover lookup reports ambiguity"
```

---

### Task 6: `release-root` endpoint + guards

**Files:**
- Create: `src/app/api/fleet/replacements/release-root/route.ts`
- Create: `src/app/api/fleet/replacements/release-root/route.test.ts`
- Modify: `src/app/api/__contract__/vehicle-ops.authz.contract.test.ts`
- Modify: `src/app/api/fleet/replacements/move-to-availability/route.ts`

- [ ] **Step 1: Failing test**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({ requireModuleAction: vi.fn(), getPool: vi.fn(), changeVehicleStatus: vi.fn(), findUnique: vi.fn() }));
vi.mock('@/lib/auth', () => ({ AuthError: class extends Error { status = 403; } }));
vi.mock('@/server/accessControl', () => ({ requireModuleAction: m.requireModuleAction }));
vi.mock('@/lib/db', () => ({ getPool: m.getPool, sql: { NVarChar: () => 'NVarChar' } }));
vi.mock('@/server/audit', () => ({ logPatchAudit: vi.fn(async () => {}) }));
vi.mock('@/server/db', () => ({ db: { vehicle: { findUnique: m.findUnique } } }));
vi.mock('@/server/mutations/vehicleStatusChange', () => ({ changeVehicleStatus: m.changeVehicleStatus }));
vi.mock('@/server/replacements/chain', () => ({ releaseCoverForRoot: vi.fn(), getOpenCoversOf: vi.fn() }));
import * as chain from '@/server/replacements/chain';
import { POST } from './route';

function makePool() {
  const queries: string[] = [];
  return { queries, request: vi.fn(() => { const c = { input: vi.fn(() => c), query: vi.fn(async (s: string) => { queries.push(s); return { recordset: [], rowsAffected: [1] }; }) }; return c; }) };
}
const req = (body: unknown) => new NextRequest('http://x/api/fleet/replacements/release-root', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.clearAllMocks();
  m.requireModuleAction.mockResolvedValue({ email: 'cce@x', userId: 'u1' });
  m.findUnique.mockResolvedValue({ id: 'v1' });
});

describe('POST release-root', () => {
  it('404 when the cover does not hold that root', async () => {
    m.getPool.mockResolvedValue(makePool());
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([]);
    const res = await POST(req({ vehicle: 'SGZ9Z', root: 'SGA1A' }));
    expect(res.status).toBe(404);
  });

  it('partial release: closes the root, clears that root\'s job, no canonical sync', async () => {
    const pool = makePool();
    m.getPool.mockResolvedValue(pool);
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGA1A', assignedAt: null }, { eventId: 2, rootVehicle: 'SGB2B', assignedAt: null }]);
    vi.mocked(chain.releaseCoverForRoot).mockResolvedValue({ remainingRoots: ['SGB2B'] });
    const res = await POST(req({ vehicle: 'sgz9z', root: 'sga1a', releasedStatus: 'Available' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { remainingRoots: ['SGB2B'], fullyReleased: false } });
    expect(chain.releaseCoverForRoot).toHaveBeenCalledWith(expect.anything(), 'SGZ9Z', 'SGA1A', { releasedBy: 'cce@x', releasedStatus: 'Available' });
    expect(pool.queries.some((q) => q.includes('UPDATE fc_detailing_jobs') && q.includes('vehicle_number'))).toBe(true);
    expect(m.changeVehicleStatus).not.toHaveBeenCalled();
  });

  it('last root: canonical status syncs like unassign', async () => {
    m.getPool.mockResolvedValue(makePool());
    vi.mocked(chain.getOpenCoversOf).mockResolvedValue([{ eventId: 1, rootVehicle: 'SGA1A', assignedAt: null }]);
    vi.mocked(chain.releaseCoverForRoot).mockResolvedValue({ remainingRoots: [] });
    const res = await POST(req({ vehicle: 'SGZ9Z', root: 'SGA1A', releasedStatus: 'Workshop' }));
    expect(await res.json()).toEqual({ success: true, data: { remainingRoots: [], fullyReleased: true } });
    expect(m.changeVehicleStatus).toHaveBeenCalledWith(expect.objectContaining({ vehicleId: 'v1', newCode: 'WORKSHOP', source: 'REPLACEMENT_POOL' }));
  });
});
```

- [ ] **Step 2: Run** — FAIL (module missing).

- [ ] **Step 3: Implement `release-root/route.ts`**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthError } from '@/lib/auth';
import { requireModuleAction } from '@/server/accessControl';
import { getPool, sql } from '@/lib/db';
import { logPatchAudit } from '@/server/audit';
import { db } from '@/server/db';
import { changeVehicleStatus } from '@/server/mutations/vehicleStatusChange';
import { getOpenCoversOf, releaseCoverForRoot } from '@/server/replacements/chain';

/**
 * POST /api/fleet/replacements/release-root
 *
 * Release ONE contract vehicle from a cover that may be holding several
 * (VEH12 covers Veh 1 + Veh 2; Veh 1 is back). Other roots stay open and the
 * cover stays out. When the last root closes this is the full release —
 * identical end state to /unassign, including the canonical status cascade.
 */

const STATUS_TO_CANONICAL: Record<string, string> = { Available: 'AVAILABLE', Workshop: 'WORKSHOP' };

const bodySchema = z.object({
  vehicle: z.string().trim().min(1).max(20),
  root: z.string().trim().min(1).max(20),
  releasedStatus: z.enum(['Available', 'Workshop', 'Pending QC']).default('Available'),
});

export async function POST(request: NextRequest) {
  try {
    const user = await requireModuleAction(request, 'vehicle-availability', 'unassign-replacement', {
      legacyRoles: ['super_admin', 'branch_manager', 'rental_officer', 'customer_service', 'cce', 'traffic_controller'],
    });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ success: false, error: 'Invalid body' }, { status: 400 });
    const vehicle = parsed.data.vehicle.toUpperCase();
    const root = parsed.data.root.toUpperCase();
    const { releasedStatus } = parsed.data;

    const pool = await getPool();
    const open = await getOpenCoversOf(pool, vehicle);
    if (!open.some((o) => o.rootVehicle === root)) {
      return NextResponse.json({ success: false, error: `${vehicle} is not covering ${root}` }, { status: 404 });
    }

    const { remainingRoots } = await releaseCoverForRoot(pool, vehicle, root, {
      releasedBy: user.email,
      releasedStatus,
    });
    const fullyReleased = remainingRoots.length === 0;

    // Command Center: only the released root's job goes back to undecided.
    await pool.request()
      .input('veh', sql.NVarChar(50), vehicle)
      .input('root', sql.NVarChar(50), root)
      .query(`
        UPDATE fc_detailing_jobs
        SET replacement_vehicle = NULL, replacement_vehicle_model = NULL,
            rpl_veh_location = NULL, replacement_decision = NULL, updated_at = GETDATE()
        WHERE UPPER(replacement_vehicle) = @veh AND UPPER(vehicle_number) = @root
      `);

    logPatchAudit(
      user, 'replacements', 'fc_replacement_pool', vehicle,
      { replacementFor: remainingRoots[0] ?? '', status: fullyReleased ? releasedStatus : '' },
      { replacementFor: 'replacement_for', status: 'status' },
    ).catch((e) => console.error('[replacements release-root] audit failed:', e));

    if (fullyReleased) {
      const canonicalCode = STATUS_TO_CANONICAL[releasedStatus];
      if (canonicalCode) {
        try {
          const vehicleRow = await db.vehicle.findUnique({ where: { vehicleNumber: vehicle }, select: { id: true } });
          if (vehicleRow) {
            await changeVehicleStatus({ vehicleId: vehicleRow.id, newCode: canonicalCode, source: 'REPLACEMENT_POOL', actorUserId: user.userId });
          } else {
            console.error(`[replacements release-root] No vehicles row for "${vehicle}" — skipped canonical sync`);
          }
        } catch (statusSyncErr) {
          console.error('[replacements release-root] canonical sync failed:', statusSyncErr);
        }
      }
    }

    return NextResponse.json({ success: true, data: { remainingRoots, fullyReleased } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('[replacements release-root] failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to release cover' }, { status: 500 });
  }
}
```

Contract test: import `POST as releaseRootPost from '../fleet/replacements/release-root/route'` and add after the unassign row:

```ts
  {
    method: 'POST', path: '/api/fleet/replacements/release-root', handler: releaseRootPost, gate: 'role',
    body: { vehicle: 'SBA1234X', root: 'SBB5678Y' }, correctRole: 'cce',
  },
```

move-to-availability: replace the `row.replacement_for` guard with

```ts
    const openRoots = (await getOpenCoversOf(pool, vehicleNo)).map((o) => o.rootVehicle);
    const legacyRoot = row.replacement_for != null ? String(row.replacement_for).trim() : '';
    const covering = openRoots.length > 0 ? openRoots : legacyRoot ? [legacyRoot] : [];
    if (covering.length > 0) {
      return NextResponse.json(
        { success: false, error: `${vehicleNo} is currently covering ${covering.join(', ')} — release or swap it first` },
        { status: 409 },
      );
    }
```

(import `getOpenCoversOf`; add `getOpenCoversOf: vi.fn(async () => [])` to any test that mocks the chain module for this route.)

- [ ] **Step 4: Run** `npx vitest run src/app/api/fleet/replacements src/app/api/__contract__` — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/fleet/replacements/release-root src/app/api/fleet/replacements/move-to-availability src/app/api/__contract__/vehicle-ops.authz.contract.test.ts
git commit -m "feat(replacements): release-root endpoint; move-to-availability guards on open events"
```

---

### Task 7: `CoverLoadChip` + `OpenCoversList` components

**Files:**
- Create: `src/components/replacements/CoverLoadChip.tsx`, `.test.tsx`
- Create: `src/components/replacements/OpenCoversList.tsx`, `.test.tsx`

- [ ] **Step 1: Failing tests**

```tsx
// CoverLoadChip.test.tsx
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import CoverLoadChip from './CoverLoadChip';

const load = { coveringVehicle: 'SGZ9Z', roots: [
  { eventId: 1, rootVehicle: 'SGA1A', assignedAt: null, days: 4 },
  { eventId: 2, rootVehicle: 'SGB2B', assignedAt: null, days: 1 },
] };

describe('CoverLoadChip', () => {
  it('renders nothing for a single root', () => {
    const { container } = render(<CoverLoadChip load={{ coveringVehicle: 'SGZ9Z', roots: [load.roots[0]] }} />);
    expect(container).toBeEmptyDOMElement();
  });
  it('shows Covers N with a title listing the roots', () => {
    render(<CoverLoadChip load={load} />);
    const chip = screen.getByText('Covers 2');
    expect(chip.closest('span')?.getAttribute('title')).toBe('SGZ9Z covers SGA1A (4d), SGB2B (1d)');
  });
});
```

```tsx
// OpenCoversList.test.tsx
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import OpenCoversList from './OpenCoversList';

const load = { coveringVehicle: 'SGZ9Z', roots: [
  { eventId: 1, rootVehicle: 'SGA1A', assignedAt: null, days: 4 },
  { eventId: 2, rootVehicle: 'SGB2B', assignedAt: null, days: 1 },
] };

describe('OpenCoversList', () => {
  it('lists every open root with days and a Release button', () => {
    render(<OpenCoversList load={load} onRelease={vi.fn()} />);
    expect(screen.getByText('SGA1A')).toBeInTheDocument();
    expect(screen.getByText('4d')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /release/i })).toHaveLength(2);
  });
  it('calls onRelease with the root and status; last root warns it frees the vehicle', () => {
    const onRelease = vi.fn();
    render(<OpenCoversList load={{ ...load, roots: [load.roots[0]] }} onRelease={onRelease} />);
    expect(screen.getByText(/frees SGZ9Z/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/goes to/i), { target: { value: 'Workshop' } });
    fireEvent.click(screen.getByRole('button', { name: /release/i }));
    expect(onRelease).toHaveBeenCalledWith('SGA1A', 'Workshop');
  });
  it('disables Release when canRelease is false', () => {
    render(<OpenCoversList load={load} onRelease={vi.fn()} canRelease={false} />);
    screen.getAllByRole('button', { name: /release/i }).forEach((b) => expect(b).toBeDisabled());
  });
});
```

- [ ] **Step 2: Run** `npx vitest run src/components/replacements` — FAIL.

- [ ] **Step 3: Implement**

```tsx
// CoverLoadChip.tsx
'use client';

import { coverLoadChipLabel, type CoverLoad } from '@/lib/replacementChain';

/** "Covers 3" — a cover vehicle holding more than one contract vehicle at once. */
export default function CoverLoadChip({ load }: { load: CoverLoad | undefined }) {
  const label = coverLoadChipLabel(load);
  if (!label || !load) return null;
  const detail = load.roots.map((r) => `${r.rootVehicle}${r.days != null ? ` (${r.days}d)` : ''}`).join(', ');
  return (
    <span
      title={`${load.coveringVehicle} covers ${detail}`}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--color-charcoal)]/30 bg-[var(--color-charcoal)]/8 px-1.5 py-0.5 text-3xs font-bold uppercase tracking-label text-[var(--color-charcoal)]"
    >
      <svg className="size-2.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
      </svg>
      {label}
    </span>
  );
}
```

```tsx
// OpenCoversList.tsx
'use client';

import { useState } from 'react';
import type { CoverLoad } from '@/lib/replacementChain';

const RELEASE_STATUSES = ['Available', 'Workshop', 'Pending QC'] as const;
export type ReleaseStatus = (typeof RELEASE_STATUSES)[number];

interface Props {
  load: CoverLoad;
  onRelease: (root: string, releasedStatus: ReleaseStatus) => void;
  canRelease?: boolean;
  releasing?: string | null;
}

/**
 * Every contract vehicle a cover is currently out for, each with its own
 * Release. Releasing the last one frees the cover, so the status it returns
 * to is asked for up front.
 */
export default function OpenCoversList({ load, onRelease, canRelease = true, releasing = null }: Props) {
  const [status, setStatus] = useState<ReleaseStatus>('Available');
  const isLast = load.roots.length === 1;
  return (
    <div className="mt-3 rounded-lg border border-[var(--color-warm-border)] bg-neutral-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="label-section text-neutral-400">Currently covering</span>
        <label className="flex items-center gap-1.5 text-2xs text-neutral-600">
          {isLast ? `Releasing frees ${load.coveringVehicle} — goes to` : 'On last release, goes to'}
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as ReleaseStatus)}
            className="h-7 rounded-md border border-neutral-200 bg-white px-2 text-xs text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40"
          >
            {RELEASE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      </div>
      <ul className="mt-2 divide-y divide-neutral-200">
        {load.roots.map((r) => (
          <li key={r.eventId} className="flex items-center justify-between gap-3 py-1.5">
            <span className="flex items-baseline gap-2 text-xs">
              <span className="font-semibold tabular-nums text-charcoal">{r.rootVehicle}</span>
              {r.days != null && <span className="text-neutral-500">{r.days}d</span>}
            </span>
            <button
              type="button"
              disabled={!canRelease || releasing != null}
              onClick={() => onRelease(r.rootVehicle, status)}
              className="interactive rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs font-semibold text-charcoal hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/40 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {releasing === r.rootVehicle ? 'Releasing…' : 'Release'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/replacements/CoverLoadChip.tsx src/components/replacements/CoverLoadChip.test.tsx src/components/replacements/OpenCoversList.tsx src/components/replacements/OpenCoversList.test.tsx
git commit -m "feat(replacements): CoverLoadChip and OpenCoversList components"
```

---

### Task 8: Wire chips + release into Pool page and Availability row detail

**Files:**
- Modify: `src/app/(dashboard)/replacements/page.tsx` (~line 197–205)
- Modify: `src/app/(dashboard)/replacements/_components/PoolTableLg.tsx`, `PoolTableMd.tsx`, `PoolMobileCards.tsx`, `ExpandedDetail.tsx`
- Modify: `src/components/vehicle-availability/AvailabilityRowDetail.tsx`

- [ ] **Step 1: Pool page.** Next to `chainFor` add:

```ts
  const coverPlates = useMemo(() => pageVehicles.map((v) => v.vehicle), [pageVehicles]);
  const loads = useCoverLoads(coverPlates);
  const loadFor = useCallback(
    (plate: string | null) => (plate ? loads.get(plate.trim().toUpperCase()) : undefined),
    [loads],
  );
  const queryClientPool = useQueryClient();
  const releaseRootMutation = useMutation({
    mutationFn: async (p: { vehicle: string; root: string; releasedStatus: string }) => {
      const res = await fetch('/api/fleet/replacements/release-root', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Release failed');
      return json.data as { remainingRoots: string[]; fullyReleased: boolean };
    },
    onSuccess: (data, p) => {
      toast.success(data.fullyReleased ? `${p.vehicle} released` : `${p.vehicle} no longer covers ${p.root}`);
      queryClientPool.invalidateQueries({ queryKey: ['replacements'] });
      queryClientPool.invalidateQueries({ queryKey: ['replacement-cover-loads'] });
      queryClientPool.invalidateQueries({ queryKey: ['replacement-chains'] });
      queryClientPool.invalidateQueries({ queryKey: ['vehicle-availability'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const onReleaseRoot = useCallback(
    (vehicle: string, root: string, releasedStatus: string) => releaseRootMutation.mutate({ vehicle, root, releasedStatus }),
    [releaseRootMutation],
  );
```

(`queryClientPool` already exists a few lines lower — reuse it, do not declare twice. `toast` import from `@/components/ui/Toast`.) Pass `loadFor` and `onReleaseRoot` through the same `row` props object that carries `chainFor` (find its type — `PoolRowProps` or similar — and add `loadFor: (plate: string | null) => CoverLoad | undefined; onReleaseRoot: (vehicle: string, root: string, releasedStatus: string) => void;`).

- [ ] **Step 2: Tables.** In `PoolTableLg.tsx` line ~132 and `PoolTableMd.tsx` line ~52, after `<ChainChip .../>` add `<CoverLoadChip load={loadFor(v.vehicle)} />`. Pass `load={loadFor(v.vehicle)}` and `onReleaseRoot={onReleaseRoot}` to every `<ExpandedDetail>` (Lg, Md, MobileCards).

- [ ] **Step 3: ExpandedDetail.** Add props `load?: CoverLoad; onReleaseRoot?: (vehicle: string, root: string, releasedStatus: string) => void;`. Under the "Replacement & Rental" grid append:

```tsx
        {load && load.roots.length > 0 && onReleaseRoot && (
          <OpenCoversList
            load={load}
            canRelease={canEdit('replacementFor') && canAssign}
            onRelease={(root, status) => onReleaseRoot(v.vehicle, root, status)}
          />
        )}
```

- [ ] **Step 4: AvailabilityRowDetail.** Replace the local `replacementInfoRoot` with `replacementInfoRoots` from `@/lib/replacementChain`; `chainRoots = replacementInfoRoots(row.replacementInfo)`; render one `<ChainChip>` per root inside the Replacement Info editor; add `const loads = useCoverLoads(row.vehicleNo ? [row.vehicleNo] : NO_ROOTS)` and render `<CoverLoadChip load={loads.get(...)}/>` next to the chips. (No Release buttons here — the pool page owns release; keep the register read-only for chains.)

- [ ] **Step 5: Verify** `npx tsc --noEmit && npm run lint && npx vitest run src/app/\(dashboard\)/replacements src/components` — clean.

- [ ] **Step 6: Commit**

```bash
git add src/app/\(dashboard\)/replacements src/components/vehicle-availability/AvailabilityRowDetail.tsx
git commit -m "feat(replacements): show cover load and per-root release in pool + availability detail"
```

---

### Task 9: Utilization `covers` joins roots

**Files:**
- Modify: `src/server/utilization.ts` (~line 101–110)

- [ ] **Step 1:** Replace the events loop:

```ts
  for (const r of events.recordset as Array<{ plate: string; root: string | null }>) {
    if (!r.plate) continue;
    const existing = overlay.get(r.plate);
    const roots = [existing?.covers, r.root].filter((x): x is string => Boolean(x));
    overlay.set(r.plate, { category: 'replacement', covers: roots.length ? [...new Set(roots)].join(', ') : null });
  }
```

- [ ] **Step 2:** Run `npx vitest run src/server/utilization` (if a test exists) and `npx tsc --noEmit`.

- [ ] **Step 3: Commit** `git commit -am "fix(utilization): list every root a multi-root cover holds"` (stage only `src/server/utilization.ts`).

---

### Task 10: `AssignReplacementModal` — On cover tab, `ExtendPanel`, `coverMode`

**Files:**
- Modify: `src/app/(dashboard)/command-center/_components/AssignReplacementModal.tsx`
- Create or extend: `src/app/(dashboard)/command-center/_components/AssignReplacementModal.test.tsx`

- [ ] **Step 1: Failing test** (mock `fetch` per URL; wrap in `QueryClientProvider`)

```tsx
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import AssignReplacementModal from './AssignReplacementModal';

vi.mock('@/components/ui/Toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const json = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) } as Response);

function mockFetch(calls: string[]) {
  return vi.fn((url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? 'GET'} ${url}${init?.body ? ' ' + init.body : ''}`);
    if (url.includes('/cover?')) return json({ success: true, data: { requested: 'SGB2B', root: 'SGB2B', activeCover: null } });
    if (url.includes('status=Available')) return json({ success: true, data: [] });
    if (url.includes('status=Replacement') || url.includes('Reserved')) return json({ success: true, data: [{ id: 'p9', vehicle: 'SGZ9Z', makeModel: 'Hiace', colour: null, status: 'Replacement', allocation: null, location: null, ord: null, carParkLocation: null }] });
    if (url.includes('/chains?covers=')) return json({ success: true, data: { chains: {}, loads: { SGZ9Z: { coveringVehicle: 'SGZ9Z', roots: [{ eventId: 1, rootVehicle: 'SGA1A', assignedAt: null, days: 3 }] } } } });
    if (url.includes('tab=')) return json({ success: true, data: [] });
    if (url.includes('/api/fleet/replacements') && init?.method === 'PATCH') return json({ success: true, data: {} });
    return json({ success: true, data: [] });
  });
}

function renderModal() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AssignReplacementModal sourceVehicleNumber="SGB2B" onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe('AssignReplacementModal — on cover tab', () => {
  const calls: string[] = [];
  beforeEach(() => { calls.length = 0; vi.stubGlobal('fetch', mockFetch(calls)); });

  it('offers vehicles already on cover and defaults to extend', async () => {
    renderModal();
    fireEvent.click(await screen.findByRole('tab', { name: /on cover/i }));
    expect(await screen.findByText('SGZ9Z')).toBeInTheDocument();
    expect(screen.getByText(/covers SGA1A/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect(await screen.findByText(/SGZ9Z currently covers SGA1A/)).toBeInTheDocument();
    expect(screen.getByLabelText(/also cover SGB2B/i)).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));
    await waitFor(() => expect(calls.some((c) => c.startsWith('PATCH /api/fleet/replacements') && c.includes('"coverMode":"extend"'))).toBe(true));
  });

  it('move reveals the released-status select and sends swap', async () => {
    renderModal();
    fireEvent.click(await screen.findByRole('tab', { name: /on cover/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Assign' }));
    fireEvent.click(await screen.findByLabelText(/move to SGB2B/i));
    fireEvent.change(screen.getByLabelText(/SGA1A goes to/i), { target: { value: 'Available' } });
    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));
    await waitFor(() => expect(calls.some((c) => c.includes('"coverMode":"swap"') && c.includes('"releasedStatus":"Available"'))).toBe(true));
  });
});
```

- [ ] **Step 2: Run** — FAIL (no On cover tab).

- [ ] **Step 3: Implement.**

1. `SourceTab` gains `'on-cover'`; `SOURCE_TABS` gains `{ key: 'on-cover', label: 'On cover' }`. Counts object gains the key.
2. `Candidate` gains `coverLoad?: CoverLoad` (import type from `@/lib/replacementChain`).
3. `useCandidateSources` adds two pool queries (`?status=Replacement`, `?status=Reserved%20For%20Replacement`) and one availability filter (`tab=available` rows whose status is `Replacement` / `Reserved For Replacement`); merges them to `on-cover` rows with `badge: v.status`. Then `const loads = useCoverLoads(onCoverPlates)` and attach `coverLoad: loads.get(plate)`. Sort by plate.
4. `CandidateList` row: when `v.coverLoad` has roots, render under the meta line `<span>covers {v.coverLoad.roots.map(r => r.rootVehicle).join(', ')}</span>`.
5. New component in the same file:

```tsx
function ExtendPanel({
  candidate, target, coverMode, onCoverMode, releasedStatus, onReleasedStatus, onConfirm, onCancel, busy,
}: {
  candidate: Candidate; target: string; coverMode: 'extend' | 'swap'; onCoverMode: (m: 'extend' | 'swap') => void;
  releasedStatus: string; onReleasedStatus: (v: string) => void; onConfirm: () => void; onCancel: () => void; busy: boolean;
}) {
  const roots = candidate.coverLoad?.roots.map((r) => r.rootVehicle) ?? [];
  const plate = candidate.vehicle ?? '';
  return (
    <div className="px-5 py-4 space-y-3">
      <p className="text-sm font-semibold text-charcoal">{plate} currently covers {roots.join(', ')}.</p>
      <fieldset className="space-y-2">
        <legend className="sr-only">How should {plate} be assigned?</legend>
        <label className="flex items-start gap-2 text-xs text-charcoal">
          <input type="radio" name="cover-mode" value="extend" checked={coverMode === 'extend'} onChange={() => onCoverMode('extend')} className="mt-0.5" />
          <span><span className="font-semibold">Also cover {target}</span> — keeps covering {roots.join(', ')}.</span>
        </label>
        <label className="flex items-start gap-2 text-xs text-charcoal">
          <input type="radio" name="cover-mode" value="swap" checked={coverMode === 'swap'} onChange={() => onCoverMode('swap')} className="mt-0.5" />
          <span><span className="font-semibold">Move to {target}</span> — releases {roots.join(', ')}.</span>
        </label>
      </fieldset>
      {coverMode === 'swap' && (
        <label className="flex items-center gap-1.5 text-xs text-amber-800">
          {roots.join(', ')} goes to
          <select value={releasedStatus} onChange={(e) => onReleasedStatus(e.target.value)} className="h-7 rounded-md border border-amber-200 bg-white px-2 text-xs text-charcoal">
            <option value="Workshop">Workshop</option>
            <option value="Available">Available</option>
            <option value="Pending QC">Pending QC</option>
          </select>
        </label>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onCancel} className="interactive rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50">Back</button>
        <button type="button" onClick={onConfirm} disabled={busy} className="interactive rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:opacity-50">
          {busy ? 'Assigning…' : 'Confirm'}
        </button>
      </div>
    </div>
  );
}
```

6. `AssignRequest` / `useAssignReplacement`: `assign(row, coverMode?: 'extend' | 'swap')`; `postAssign` body adds `...(coverMode ? { coverMode } : {})` and sends `releasedStatus` when `isSwap || coverMode === 'swap'`. Mutations take `{ id, coverMode }`.
7. Modal state: `const [pending, setPending] = useState<Candidate | null>(null); const [coverMode, setCoverMode] = useState<'extend' | 'swap'>('extend');`. `onAssign` handler: `(row) => row.coverLoad && row.coverLoad.roots.length > 0 ? setPending(row) : assign(row)`. When `pending` is set, render `<ExtendPanel …/>` in place of the tab bar + search + list; `onConfirm={() => assign(pending, coverMode)}`, `onCancel={() => setPending(null)}`. Reset `pending` on assign success (in `onAssignSuccess` call a passed `onSettled`).
8. Header hint copy for the on-cover tab: `'already out on cover · pick to extend or move'`.

- [ ] **Step 4: Run** `npx vitest run src/app/\(dashboard\)/command-center/_components/AssignReplacementModal.test.tsx` — PASS. Then `npx react-doctor` per memory (component body complexity ≤ 15 — `ExtendPanel` and the tab wiring are extracted for that reason).

- [ ] **Step 5: Commit**

```bash
git add src/app/\(dashboard\)/command-center/_components/AssignReplacementModal.tsx src/app/\(dashboard\)/command-center/_components/AssignReplacementModal.test.tsx
git commit -m "feat(command-center): assign modal offers vehicles on cover with extend/move choice"
```

---

### Task 11: Full verification

- [ ] `npm run lint`
- [ ] `npx tsc --noEmit`
- [ ] `npm test`
- [ ] `pm2 stop fleetops-web-4010 && npm run build && pm2 restart fleetops-web-4010`
- [ ] Manual on http://localhost:4010: Replacement Pool → assign VEH12 for Veh 1; Command Center job for Veh 2 → Assign → On cover tab → VEH12 → Also cover → confirm. Pool row shows "Covers 2"; expand → both roots with Release. Release Veh 1 → row now primary Veh 2; release Veh 2 → status per select.
- [ ] Commit any fixups; do not push unless asked.

---

## Self-review

- **Spec coverage:** §1 no migration (none added); §2 helpers (Task 2); §3 assign flow both routes (Tasks 3, 4); §4 modal banner/radio (Task 10, via On cover tab — amendment noted); §5 release-root + UI (Tasks 6, 8); §6 read side chips, chains `covers=`, utilization, move-to-availability guard (Tasks 5, 8, 9, 6); §7 errors 400/409/cycle (Tasks 3, 4), contract tests (Task 6); §8 tests in every task. Reports (`src/server/reports/replacements.ts`) already emit per-root rows and do not sum per cover — no change needed.
- **Type consistency:** `CoverLoad { coveringVehicle, roots: CoverLoadEntry[] }` used identically in lib, chain, hook, chip, list, modal. `releaseCoverForRoot` returns `{ remainingRoots }` everywhere. `resolveRoot` → `RootResolution` in both routes and the cover route.
