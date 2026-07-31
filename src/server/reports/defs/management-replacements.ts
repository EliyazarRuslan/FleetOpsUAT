// Higher Management — how long the replacement chain runs, per contract
// vehicle and per hop.
//
// These two read fc_replacement_events rather than the planner: a chain is not
// a job, and a customer whose vehicle has been off the road across four
// different covers does not show up as anything unusual in the job reports.
//
// There is no money on a hop, so nothing here is priced. The cost dimension is
// DURATION — days on cover and the number of hops it took.
import type { ReportDef } from '../types';
import { fmtDate, fmtDateTime, round1 } from '../range';
import { byCountDesc, countBy, groupBy } from '../aggregate';
import { cols } from '../sheets';
import { TOP_N, statChart } from '../viz';
import { HOP_RANGE_NOTE, NOT_RECORDED, daysOf, loadHops, reasonOf, type HopRow } from '../replacements';

/** Shown for a root whose chain has ended — it is back on its own vehicle. */
const NO_ACTIVE_COVER = '(none — chain closed)';

const METRIC_COLUMNS = cols(['metric', 'Metric'], ['value', 'Value']);

/** "Breakdown ×2 · Accident" — the reasons a root's chain was driven by. */
function reasonsBreakdown(hops: readonly HopRow[]): string {
  return byCountDesc(countBy(hops, reasonOf))
    .map(([reason, count]) => (count > 1 ? `${reason} ×${count}` : reason))
    .join(' · ');
}

/** Roots ordered by how long they spent on cover — the reason to read this. */
function rootRows(hops: readonly HopRow[]): Record<string, unknown>[] {
  const byRoot = [...groupBy(hops, (hop) => hop.rootVehicle).entries()];

  return byRoot
    .map(([rootVehicle, rootHops]) => {
      // Hops arrive oldest-first per root from the loader; the SQL ORDER BY is
      // the only thing that guarantees it, so sort rather than trust it here.
      const ordered = [...rootHops].sort(
        (a, b) => (a.assignedAt?.getTime() ?? 0) - (b.assignedAt?.getTime() ?? 0),
      );
      const first = ordered[0];
      const last = ordered[ordered.length - 1];
      const active = ordered.find((hop) => hop.active);
      const days = ordered.reduce((sum, hop) => sum + daysOf(hop), 0);

      return {
        rootVehicle,
        hops: ordered.length,
        daysCovered: days,
        avgDaysPerHop: ordered.length > 0 ? round1(days / ordered.length) : 0,
        currentCover: active ? active.coveringVehicle : NO_ACTIVE_COVER,
        coversUsed: new Set(ordered.map((hop) => hop.coveringVehicle)).size,
        firstHop: fmtDate(first?.assignedAt),
        lastHop: fmtDate(last?.assignedAt),
        reasons: reasonsBreakdown(ordered),
      };
    })
    .sort(
      (a, b) =>
        (b.daysCovered as number) - (a.daysCovered as number)
        || (b.hops as number) - (a.hops as number)
        || (a.rootVehicle as string).localeCompare(b.rootVehicle as string),
    );
}

export const MANAGEMENT_REPLACEMENT_CHAIN_REPORTS: ReportDef[] = [
  {
    key: 'replacement-chains-by-vehicle',
    group: 'management',
    label: 'Replacement Chains by Vehicle',
    description: 'One row per contract vehicle — hops, total days on cover, and the cover it sits on now.',
    viz: {
      kpis: [
        { label: 'Contract Vehicles Covered', sheet: 'By Root Vehicle', agg: 'count', format: 'int' },
        { label: 'Hops', sheet: 'By Root Vehicle', agg: 'sum', column: 'hops', format: 'int' },
        { label: 'Days on Cover', sheet: 'By Root Vehicle', agg: 'sum', column: 'daysCovered', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: 'Days on Cover by Vehicle', sheet: 'By Root Vehicle', x: 'rootVehicle', y: 'daysCovered', format: 'int', limit: TOP_N },
        { type: 'hbar', title: 'Hops per Vehicle', sheet: 'By Root Vehicle', x: 'rootVehicle', y: 'hops', format: 'int', limit: TOP_N },
        statChart('Summary', 'Summary'),
      ],
      tableSheet: 'By Root Vehicle',
    },
    async build(range) {
      const hops = await loadHops(range);
      const rows = rootRows(hops);
      const totalDays = rows.reduce((sum, row) => sum + (row.daysCovered as number), 0);
      const openChains = rows.filter((row) => row.currentCover !== NO_ACTIVE_COVER).length;

      return {
        sheets: [
          {
            name: 'By Root Vehicle',
            note: HOP_RANGE_NOTE,
            columns: cols(
              ['rootVehicle', 'Contract Vehicle'],
              ['hops', 'Hops'],
              ['daysCovered', 'Days on Cover'],
              ['avgDaysPerHop', 'Avg Days per Hop'],
              ['currentCover', 'Current Cover'],
              ['coversUsed', 'Distinct Covers Used'],
              ['firstHop', 'First Hop'],
              ['lastHop', 'Last Hop'],
              ['reasons', 'Reasons'],
            ),
            rows,
          },
          {
            name: 'Summary',
            columns: METRIC_COLUMNS,
            rows: [
              { metric: 'Contract vehicles covered', value: rows.length },
              { metric: 'Hops in range', value: hops.length },
              { metric: 'Chains still open', value: openChains },
              { metric: 'Total days on cover', value: totalDays },
              { metric: 'Avg days on cover per vehicle', value: rows.length > 0 ? round1(totalDays / rows.length) : 0 },
              { metric: 'Longest chain (hops)', value: rows.length > 0 ? Math.max(...rows.map((row) => row.hops as number)) : 0 },
            ],
          },
        ],
      };
    },
  },
  {
    key: 'replacement-hops',
    group: 'management',
    label: 'Replacement Hops',
    description: 'Every hop in the range — who covered whom, why, and for how many days.',
    viz: {
      kpis: [
        { label: 'Hops', sheet: 'Hops', agg: 'count', format: 'int' },
        { label: 'Days on Cover', sheet: 'Hops', agg: 'sum', column: 'days', format: 'int' },
        { label: 'Still Active', sheet: 'Summary', agg: 'first', column: 'value', format: 'int' },
      ],
      charts: [
        { type: 'hbar', title: 'Hops by Reason', sheet: 'By Reason', x: 'reason', y: 'hops', format: 'int', limit: TOP_N },
        { type: 'hbar', title: 'Days on Cover by Reason', sheet: 'By Reason', x: 'reason', y: 'days', format: 'int', limit: TOP_N },
      ],
      tableSheet: 'Hops',
    },
    async build(range) {
      const hops = await loadHops(range);
      const active = hops.filter((hop) => hop.active).length;
      const totalDays = hops.reduce((sum, hop) => sum + daysOf(hop), 0);

      const byReason = [...groupBy(hops, reasonOf).entries()]
        .map(([reason, reasonHops]) => ({
          reason,
          hops: reasonHops.length,
          days: reasonHops.reduce((sum, hop) => sum + daysOf(hop), 0),
          avgDays: round1(reasonHops.reduce((sum, hop) => sum + daysOf(hop), 0) / reasonHops.length),
          vehicles: new Set(reasonHops.map((hop) => hop.rootVehicle)).size,
        }))
        .sort((a, b) => b.hops - a.hops || a.reason.localeCompare(b.reason));

      return {
        sheets: [
          {
            name: 'Hops',
            note: HOP_RANGE_NOTE,
            columns: cols(
              ['rootVehicle', 'Contract Vehicle'],
              ['coveringVehicle', 'Covering Vehicle'],
              ['replacedVehicle', 'Took Over From'],
              ['reason', 'Reason'],
              ['breakdownCase', 'Breakdown Case'],
              ['source', 'Assigned Via'],
              ['assignedAt', 'Assigned'],
              ['assignedBy', 'Assigned By'],
              ['releasedAt', 'Released'],
              ['releasedBy', 'Released By'],
              ['releasedStatus', 'Released To Status'],
              ['days', 'Days on Cover'],
              ['state', 'State'],
            ),
            // Sparse columns on old rows are stated, never blanked — a reader
            // must be able to tell "no reason given" from "column unread".
            rows: hops.map((hop) => ({
              rootVehicle: hop.rootVehicle,
              coveringVehicle: hop.coveringVehicle,
              replacedVehicle: hop.replacedVehicle || NOT_RECORDED,
              reason: reasonOf(hop),
              breakdownCase: hop.breakdownCaseId || NOT_RECORDED,
              source: hop.source || NOT_RECORDED,
              assignedAt: fmtDateTime(hop.assignedAt),
              assignedBy: hop.assignedBy || NOT_RECORDED,
              releasedAt: hop.releasedAt ? fmtDateTime(hop.releasedAt) : '',
              releasedBy: hop.releasedBy || '',
              releasedStatus: hop.releasedStatus || '',
              days: hop.days ?? NOT_RECORDED,
              state: hop.active ? 'Active' : 'Released',
            })),
          },
          {
            name: 'By Reason',
            columns: cols(
              ['reason', 'Reason'],
              ['hops', 'Hops'],
              ['days', 'Days on Cover'],
              ['avgDays', 'Avg Days per Hop'],
              ['vehicles', 'Contract Vehicles'],
            ),
            rows: byReason,
          },
          {
            name: 'Summary',
            columns: METRIC_COLUMNS,
            rows: [
              { metric: 'Hops still active', value: active },
              { metric: 'Hops in range', value: hops.length },
              { metric: 'Hops released', value: hops.length - active },
              { metric: 'Total days on cover', value: totalDays },
              { metric: 'Avg days per hop', value: hops.length > 0 ? round1(totalDays / hops.length) : 0 },
              { metric: 'Contract vehicles involved', value: new Set(hops.map((hop) => hop.rootVehicle)).size },
              { metric: 'Covering vehicles involved', value: new Set(hops.map((hop) => hop.coveringVehicle)).size },
            ],
          },
        ],
      };
    },
  },
];
