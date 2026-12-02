import { describe, expect, it } from 'vitest';
import { REPORTS, getReport, reportCatalog } from './index';
import { MANAGEMENT_REPORTS } from './management';
import { MANAGER_REPORTS } from './manager';

/**
 * The registry is the contract the API route validates against and the page
 * renders from, so its shape is pinned here: unique kebab-case keys, valid
 * groups, and the full list of reports the Reports page ships with. A report
 * renamed or dropped by accident fails this test rather than 404-ing in
 * production.
 */

const EXPECTED_MANAGEMENT = [
  'total-jobs-created',
  'total-jobs-completed',
  'total-jobs-failed',
  'total-jobs-rescheduled',
  'total-jobs-outstanding',
  'completion-percentage',
  'failure-percentage',
  'jobs-by-scope',
  'median-completion-time-by-scope',
  'longest-completion-time-by-scope',
  'vehicles-repeat-jobs',
  'vehicles-most-jobs',
  'jobs-with-replacement',
  'replacement-percentage',
  'replacement-usage-by-company',
  'replacement-chains-by-vehicle',
  'replacement-hops',
  'total-incentives-paid',
  'incentives-by-driver',
  'avg-incentive-per-completed-job',
  'monthly-trends',
];

const EXPECTED_MANAGER = [
  'todays-jobs-by-status',
  'unassigned-jobs',
  'jobs-by-time-slot',
  'time-slot-utilisation',
  'jobs-by-driver',
  'completed-by-driver',
  'outstanding-by-driver',
  'failed-by-driver',
  'driver-completion-percentage',
  'driver-failure-percentage',
  'driver-incentives-earned',
  'total-failed-jobs',
  'failed-by-company',
  'failure-reasons',
  'total-outstanding-jobs',
  'oldest-outstanding-jobs',
  'back-to-back',
];

describe('reports registry', () => {
  it('has a unique, kebab-case key for every report', () => {
    const keys = REPORTS.map((report) => report.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('only uses the two known groups, and both are populated', () => {
    for (const report of REPORTS) expect(['management', 'manager']).toContain(report.group);
    expect(MANAGEMENT_REPORTS.length).toBeGreaterThan(0);
    expect(MANAGER_REPORTS.length).toBeGreaterThan(0);
  });

  it('gives every report a label, a description and a builder', () => {
    for (const report of REPORTS) {
      expect(report.label.trim()).not.toBe('');
      expect(report.description.trim()).not.toBe('');
      expect(typeof report.build).toBe('function');
    }
  });

  it('lists exactly the reports the Reports page ships with', () => {
    expect(MANAGEMENT_REPORTS.map((r) => r.key)).toEqual(EXPECTED_MANAGEMENT);
    expect(MANAGER_REPORTS.map((r) => r.key)).toEqual(EXPECTED_MANAGER);
    expect(REPORTS).toHaveLength(EXPECTED_MANAGEMENT.length + EXPECTED_MANAGER.length);
  });

  /**
   * Two reports must never read as the same name: "Total Jobs Failed" beside
   * "Total Failed Jobs" left managers guessing which one to open. Labels are
   * compared as a bag of words with "total" dropped, so a reordering is caught.
   */
  it('keeps report names distinct once word order and "Total" are ignored', () => {
    const signature = (label: string) =>
      label.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && w !== 'total').sort().join(' ');
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const report of REPORTS) {
      const sig = signature(report.label);
      const other = seen.get(sig);
      if (other) clashes.push(`${other} ~ ${report.key}`);
      seen.set(sig, report.key);
    }
    expect(clashes).toEqual([]);
  });

  it('names each report after the figure its headline KPI shows', () => {
    expect(getReport('total-jobs-created')?.label).toBe('Total Jobs Scheduled');
    expect(getReport('total-jobs-created')?.viz?.kpis?.[0].label).toBe('Jobs Scheduled (planner date)');
  });

  it('resolves known keys and rejects unknown ones', () => {
    expect(getReport('monthly-trends')?.group).toBe('management');
    expect(getReport('failure-reasons')?.group).toBe('manager');
    expect(getReport('../../etc/passwd')).toBeUndefined();
    expect(getReport('')).toBeUndefined();
  });

  it('exposes metadata without builders', () => {
    const catalog = reportCatalog();
    expect(catalog).toHaveLength(REPORTS.length);
    for (const entry of catalog) {
      expect(Object.keys(entry).sort()).toEqual(['description', 'group', 'hasDashboard', 'key', 'label']);
    }
  });

  /**
   * Every report ships a dashboard. There is no table-only allowlist: a report
   * whose data genuinely has nothing to chart still carries a viz with an empty
   * `charts` array and a `tableSheet`, so the dashboard offer is never missing —
   * only ever quieter. A new report added without a viz fails here.
   */
  it('gives every report a viz, so every report has a dashboard', () => {
    const missing = REPORTS.filter((report) => report.viz === undefined).map((r) => r.key);
    expect(missing).toEqual([]);
    expect(reportCatalog().every((entry) => entry.hasDashboard)).toBe(true);
  });

  it('describes each viz with a table sheet and well-formed kpis and charts', () => {
    for (const { key, viz } of REPORTS) {
      if (!viz) throw new Error(`${key} has no viz`);

      expect(viz.tableSheet, `${key} must offer a table view`).toBeTruthy();
      expect(Array.isArray(viz.charts), `${key} charts must be an array`).toBe(true);

      for (const kpi of viz.kpis ?? []) {
        expect(kpi.label.trim(), `${key} kpi label`).not.toBe('');
        expect(['count', 'sum', 'first']).toContain(kpi.agg);
        // count needs no column; sum and first read one.
        if (kpi.agg === 'count') expect(kpi.column).toBeUndefined();
        else expect(kpi.column, `${key} kpi "${kpi.label}" needs a column`).toBeTruthy();
      }

      for (const chart of viz.charts) {
        expect(chart.title.trim(), `${key} chart title`).not.toBe('');
        expect(['bar', 'hbar', 'line', 'donut', 'stat']).toContain(chart.type);
        expect(chart.x.trim(), `${key} chart "${chart.title}" needs an x`).not.toBe('');
        const ys = Array.isArray(chart.y) ? chart.y : [chart.y];
        expect(ys.length, `${key} chart "${chart.title}" needs at least one y`).toBeGreaterThan(0);
        // `stacked` is a bar-only affordance.
        if (chart.stacked) expect(chart.type, `${key} chart "${chart.title}"`).toBe('bar');
      }
    }
  });

  it('only uses the four known value formats', () => {
    const formats = REPORTS.flatMap(({ viz }) => [
      ...(viz?.kpis ?? []).map((kpi) => kpi.format),
      ...(viz?.charts ?? []).map((chart) => chart.format),
    ]).filter((format) => format !== undefined);

    for (const format of formats) expect(['int', 'pct', 'sgd', 'hours']).toContain(format);
  });
});
