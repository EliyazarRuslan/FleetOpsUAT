import { getMaxPool } from '@/lib/maxdb';
import { getReadPool, getPool, sql } from '@/lib/db';
import { todaySg } from '@/lib/sgTime';
import { gbcrHiredAssetsCte } from '@/lib/fleet-stats';
import { eligibleFleetAssetWhereWithAlias } from '@/lib/fleet-filters';

/**
 * Combined MX + FleetOps vehicle utilization.
 *
 * MX side reproduces sp_CalcDailyUtilization exactly (per-vehicle, not
 * aggregate): eligible GBCR assets (parent IS NULL, gb_fixedasset set, status
 * NOT IN PDI/SOLD/DECOMMISSIONED) with hired-out = on an ACTIVE
 * pluspagreement CA (agreement NOT LIKE '%~%'); NULL/'NULL' subgroup folds
 * into OTHERS.
 *
 * FleetOps overlay, per plate, three categories:
 *   - 'replacement': out covering a contract vehicle — MX sees IDLE. Sources:
 *     fc_replacement_events released_at IS NULL (system of record) union
 *     fc_replacement_pool status 'Replacement' + replacement_for (legacy).
 *   - 'short-term': pool status 'Short Term' — physically with a customer on
 *     a short rental that has no MX CA. Counts as UTILIZED.
 *   - 'committed': pool status 'Reserved For Replacement' / 'Reserved For
 *     Short Term' — held for a booking, NOT physically out. Reported as its
 *     own band, never folded into utilization.
 *
 * A vehicle is UTILIZED when MX-hired OR replacement-out OR short-term-out.
 * The OR at vehicle level makes double counting impossible. Divergences are
 * reported explicitly rather than silently merged:
 *   - adjustments: MX not-hired + FleetOps out (the uplift, with category)
 *   - conflicts:   MX hired AND FleetOps out/committed (double state)
 *   - unknownPlates: FleetOps overlay plates missing from the MX universe
 */

export type FoCategory = 'replacement' | 'short-term' | 'committed';

export interface UtilizationVehicle {
  plate: string;
  subgroup: string;
  product: string;
  mxStatus: string;
  mxHired: boolean;
  /** FleetOps overlay category, when the plate is in the overlay. */
  foCategory: FoCategory | null;
  utilized: boolean;
  /** Root contract vehicle this plate covers, when replacement-out. */
  covers: string | null;
}

export interface UtilizationGroup {
  subgroup: string;
  product: string;
  total: number;
  mxHired: number;
  /** Utilized only via FleetOps replacement overlay. */
  foReplacement: number;
  /** Utilized only via FleetOps short-term overlay. */
  foShortTerm: number;
  /** Reserved (committed) — held, not out; excluded from utilization. */
  committed: number;
  utilized: number;
  mxRate: number;
  combinedRate: number;
}

export interface UtilizationReport {
  asOf: string;
  /** 'maximo-live' = Fabric mirror queried now; 'fleet-listing-mirror' =
   *  nightly fc_fleet_listing fallback (Fabric unreachable). */
  source: 'maximo-live' | 'fleet-listing-mirror';
  /** For the mirror fallback: when fc_fleet_listing last synced from Maximo. */
  mirrorSyncedAt: string | null;
  products: string[];
  groups: UtilizationGroup[];
  totals: UtilizationGroup;
  /** Utilized via FleetOps only (replacement / short-term) — the uplift. */
  adjustments: UtilizationVehicle[];
  /** Reserved vehicles (committed) — held, excluded from utilization. */
  committed: UtilizationVehicle[];
  conflicts: UtilizationVehicle[];
  /** FleetOps overlay plates not present in the MX eligible universe. */
  unknownPlates: { plate: string; covers: string | null }[];
}

interface FoOverlay {
  category: FoCategory;
  covers: string | null;
}

const rate = (num: number, den: number): number =>
  den > 0 ? parseFloat(((num / den) * 100).toFixed(1)) : 0;

/**
 * Active FleetOps overlay, keyed by plate (uppercased). Category precedence
 * when a plate matches several sources: replacement > short-term > committed
 * (an open cover event outranks a stale pool status).
 */
async function fetchFoOverlay(): Promise<Map<string, FoOverlay>> {
  const pool = await getReadPool();
  const overlay = new Map<string, FoOverlay>();

  // System of record: open chain events → replacement out.
  const events = await pool.request().query(`
    SELECT UPPER(LTRIM(RTRIM(covering_vehicle))) AS plate,
           UPPER(LTRIM(RTRIM(root_vehicle))) AS root
    FROM fc_replacement_events
    WHERE released_at IS NULL
  `);
  // A cover may hold several roots at once (VEH12 for Veh 1 + Veh 2): list
  // them all, but the plate is utilized exactly once.
  for (const r of events.recordset as Array<{ plate: string; root: string | null }>) {
    if (!r.plate) continue;
    const existing = overlay.get(r.plate);
    const roots = [existing?.covers, r.root].filter((x): x is string => Boolean(x));
    overlay.set(r.plate, { category: 'replacement', covers: roots.length ? [...new Set(roots)].join(', ') : null });
  }

  // Pool statuses: legacy replacement rows, short-term rentals, reservations.
  const poolRows = await pool.request().query(`
    SELECT UPPER(LTRIM(RTRIM(vehicle))) AS plate,
           UPPER(LTRIM(RTRIM(replacement_for))) AS root,
           LTRIM(RTRIM(status)) AS status
    FROM fc_replacement_pool
    WHERE vehicle IS NOT NULL AND LTRIM(RTRIM(vehicle)) <> ''
      AND status IN ('Replacement', 'Short Term', 'Reserved For Replacement', 'Reserved For Short Term')
  `);
  for (const r of poolRows.recordset as Array<{ plate: string; root: string | null; status: string }>) {
    if (!r.plate || overlay.has(r.plate)) continue;
    if (r.status === 'Replacement') {
      if (r.root) overlay.set(r.plate, { category: 'replacement', covers: r.root });
    } else if (r.status === 'Short Term') {
      overlay.set(r.plate, { category: 'short-term', covers: null });
    } else {
      overlay.set(r.plate, { category: 'committed', covers: r.root || null });
    }
  }

  return overlay;
}

/** MX eligible fleet with per-asset hired flag — sp_CalcDailyUtilization semantics. */
async function fetchMxFleet(): Promise<
  Array<{ plate: string; subgroup: string; product: string; mxStatus: string; mxHired: boolean }>
> {
  const maxPool = await getMaxPool();
  const result = await maxPool.request().query(`
    ${gbcrHiredAssetsCte}
    SELECT
      UPPER(LTRIM(RTRIM(a.assetnum))) AS plate,
      CASE
        WHEN NULLIF(LTRIM(RTRIM(a.gb_veh_subgroup)), '') IS NULL THEN 'OTHERS'
        WHEN UPPER(LTRIM(RTRIM(a.gb_veh_subgroup))) = 'NULL' THEN 'OTHERS'
        ELSE UPPER(LTRIM(RTRIM(a.gb_veh_subgroup)))
      END AS subgroup,
      COALESCE(NULLIF(LTRIM(RTRIM(a.gb_product)), ''), 'OTH') AS product,
      COALESCE(a.status, '') AS mxStatus,
      CASE WHEN h.vehiclenum IS NOT NULL THEN 1 ELSE 0 END AS mxHired
    FROM asset a
    LEFT JOIN hired_assets h ON h.vehiclenum = a.assetnum
    WHERE ${eligibleFleetAssetWhereWithAlias}
  `);
  return (result.recordset as Array<{ plate: string; subgroup: string; product: string; mxStatus: string; mxHired: number }>)
    .map((r) => ({ ...r, mxHired: r.mxHired === 1 }));
}

/**
 * Fallback fleet when the live Fabric mirror is unreachable: fc_fleet_listing,
 * FleetOps' nightly Maximo sync. Degraded fidelity — no gb_veh_subgroup or
 * gb_product (vehicle_type stands in as the grouping), and hired-out is the
 * customer-name proxy (customer set and not 'IDLE') instead of the ACTIVE-CA
 * join. The report is flagged so the UI shows the degradation honestly.
 */
async function fetchMirrorFleet(): Promise<{
  fleet: Array<{ plate: string; subgroup: string; product: string; mxStatus: string; mxHired: boolean }>;
  syncedAt: string | null;
}> {
  const pool = await getReadPool();
  const [rows, sync] = await Promise.all([
    pool.request().query(`
      SELECT UPPER(LTRIM(RTRIM(vehicle_no))) AS plate,
             COALESCE(NULLIF(UPPER(LTRIM(RTRIM(vehicle_type))), ''), 'OTHERS') AS subgroup,
             COALESCE(NULLIF(LTRIM(RTRIM(customer_name)), ''), 'IDLE') AS customer
      FROM fc_fleet_listing
      WHERE vehicle_no IS NOT NULL AND LTRIM(RTRIM(vehicle_no)) <> ''
    `),
    pool.request().query(`
      SELECT TOP 1 last_synced_at FROM fc_sync_state WHERE source = 'fleet_listing'
    `).catch(() => ({ recordset: [] as Array<{ last_synced_at: Date }> })),
  ]);

  const fleet = (rows.recordset as Array<{ plate: string; subgroup: string; customer: string }>).map((r) => {
    const idle = r.customer.toUpperCase() === 'IDLE';
    return {
      plate: r.plate,
      subgroup: r.subgroup,
      product: 'ALL',
      mxStatus: idle ? 'IDLE' : 'HIRED OUT',
      mxHired: !idle,
    };
  });
  const syncedAt = sync.recordset[0]?.last_synced_at
    ? new Date(sync.recordset[0].last_synced_at).toISOString()
    : null;
  return { fleet, syncedAt };
}

export async function buildUtilizationReport(product?: string): Promise<UtilizationReport> {
  const foOverlayPromise = fetchFoOverlay();

  let mxFleet: Array<{ plate: string; subgroup: string; product: string; mxStatus: string; mxHired: boolean }>;
  let source: UtilizationReport['source'] = 'maximo-live';
  let mirrorSyncedAt: string | null = null;
  try {
    mxFleet = await fetchMxFleet();
  } catch (err) {
    console.error('[utilization] live MX mirror unreachable, falling back to fc_fleet_listing:', err);
    const mirror = await fetchMirrorFleet();
    mxFleet = mirror.fleet;
    source = 'fleet-listing-mirror';
    mirrorSyncedAt = mirror.syncedAt;
  }
  const foOverlay = await foOverlayPromise;

  const products = [...new Set(mxFleet.map((v) => v.product))].filter((p) => p !== 'ALL').sort();
  const scoped = product && product !== 'ALL' ? mxFleet.filter((v) => v.product === product) : mxFleet;

  const vehicles: UtilizationVehicle[] = scoped.map((v) => {
    const fo = foOverlay.get(v.plate);
    const foOut = fo?.category === 'replacement' || fo?.category === 'short-term';
    return {
      plate: v.plate,
      subgroup: v.subgroup,
      product: v.product,
      mxStatus: v.mxStatus,
      mxHired: v.mxHired,
      foCategory: fo?.category ?? null,
      utilized: v.mxHired || foOut,
      covers: fo?.covers ?? null,
    };
  });

  // FleetOps overlay plates that never appear in the (unscoped) MX universe —
  // surfaced as data-quality flags, never silently added to any count.
  const allMxPlates = new Set(mxFleet.map((v) => v.plate));
  const unknownPlates = [...foOverlay.entries()].flatMap(([plate, fo]) =>
    allMxPlates.has(plate) ? [] : [{ plate, covers: fo.covers }],
  );

  const emptyGroup = (subgroup: string, prod: string): UtilizationGroup => ({
    subgroup, product: prod, total: 0, mxHired: 0, foReplacement: 0, foShortTerm: 0,
    committed: 0, utilized: 0, mxRate: 0, combinedRate: 0,
  });

  const groupMap = new Map<string, UtilizationGroup>();
  for (const v of vehicles) {
    const key = `${v.product}::${v.subgroup}`;
    let g = groupMap.get(key);
    if (!g) {
      g = emptyGroup(v.subgroup, v.product);
      groupMap.set(key, g);
    }
    g.total += 1;
    if (v.mxHired) g.mxHired += 1;
    if (!v.mxHired && v.foCategory === 'replacement') g.foReplacement += 1;
    if (!v.mxHired && v.foCategory === 'short-term') g.foShortTerm += 1;
    if (!v.mxHired && v.foCategory === 'committed') g.committed += 1;
    if (v.utilized) g.utilized += 1;
  }

  const groups = [...groupMap.values()]
    .map((g) => ({ ...g, mxRate: rate(g.mxHired, g.total), combinedRate: rate(g.utilized, g.total) }))
    .sort((a, b) => a.product.localeCompare(b.product) || a.subgroup.localeCompare(b.subgroup));

  const totals = groups.reduce(
    (acc, g) => ({
      ...acc,
      total: acc.total + g.total,
      mxHired: acc.mxHired + g.mxHired,
      foReplacement: acc.foReplacement + g.foReplacement,
      foShortTerm: acc.foShortTerm + g.foShortTerm,
      committed: acc.committed + g.committed,
      utilized: acc.utilized + g.utilized,
    }),
    emptyGroup('ZZ_TOTAL', product && product !== 'ALL' ? product : 'ALL'),
  );
  totals.mxRate = rate(totals.mxHired, totals.total);
  totals.combinedRate = rate(totals.utilized, totals.total);

  return {
    asOf: new Date().toISOString(),
    source,
    mirrorSyncedAt,
    products,
    groups,
    totals,
    adjustments: vehicles.filter((v) => !v.mxHired && (v.foCategory === 'replacement' || v.foCategory === 'short-term')),
    committed: vehicles.filter((v) => !v.mxHired && v.foCategory === 'committed'),
    conflicts: vehicles.filter((v) => v.mxHired && v.foCategory !== null),
    unknownPlates,
  };
}

/**
 * End-of-day snapshot — one row per (date, product, subgroup) plus a ZZ_TOTAL
 * rollup per product, mirroring the MX report convention. Idempotent per day
 * (MERGE), so a cron re-run only refreshes that day's numbers.
 */
export async function writeUtilizationSnapshot(): Promise<{ rows: number }> {
  const report = await buildUtilizationReport('ALL');
  // Never persist degraded-fidelity numbers — a mirror-fallback snapshot would
  // silently pollute the trend with customer-name-proxy counts.
  if (report.source !== 'maximo-live') {
    console.error('[utilization] snapshot skipped — live MX mirror unreachable (fallback data not persisted)');
    return { rows: 0 };
  }
  const pool = await getPool();
  const today = todaySg();

  const perProductTotals = new Map<string, UtilizationGroup>();
  for (const g of report.groups) {
    let t = perProductTotals.get(g.product);
    if (!t) {
      t = {
        subgroup: 'ZZ_TOTAL', product: g.product, total: 0, mxHired: 0, foReplacement: 0,
        foShortTerm: 0, committed: 0, utilized: 0, mxRate: 0, combinedRate: 0,
      };
      perProductTotals.set(g.product, t);
    }
    t.total += g.total;
    t.mxHired += g.mxHired;
    t.foReplacement += g.foReplacement;
    t.foShortTerm += g.foShortTerm;
    t.committed += g.committed;
    t.utilized += g.utilized;
  }

  const rows = [...report.groups, ...perProductTotals.values()];
  const conflictsByGroup = new Map<string, number>();
  for (const c of report.conflicts) {
    const key = `${c.product}::${c.subgroup}`;
    conflictsByGroup.set(key, (conflictsByGroup.get(key) ?? 0) + 1);
  }

  for (const g of rows) {
    await pool.request()
      .input('d', sql.Date, today)
      .input('product', sql.NVarChar(25), g.product)
      .input('subgroup', sql.NVarChar(50), g.subgroup)
      .input('total', sql.Int, g.total)
      .input('hired', sql.Int, g.mxHired)
      .input('repl', sql.Int, g.foReplacement)
      .input('st', sql.Int, g.foShortTerm)
      .input('cmt', sql.Int, g.committed)
      .input('util', sql.Int, g.utilized)
      .input('conf', sql.Int, conflictsByGroup.get(`${g.product}::${g.subgroup}`) ?? 0)
      .query(`
        MERGE fc_utilization_snapshots AS t
        USING (SELECT @d AS snapshot_date, @product AS product, @subgroup AS subgroup) AS s
        ON t.snapshot_date = s.snapshot_date AND t.product = s.product AND t.subgroup = s.subgroup
        WHEN MATCHED THEN UPDATE SET
          total_count = @total, mx_hired_count = @hired, fo_replacement_count = @repl,
          fo_short_term_count = @st, committed_count = @cmt,
          utilized_count = @util, conflict_count = @conf
        WHEN NOT MATCHED THEN INSERT
          (snapshot_date, product, subgroup, total_count, mx_hired_count, fo_replacement_count,
           fo_short_term_count, committed_count, utilized_count, conflict_count)
          VALUES (@d, @product, @subgroup, @total, @hired, @repl, @st, @cmt, @util, @conf);
      `);
  }

  return { rows: rows.length };
}
