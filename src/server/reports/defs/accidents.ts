// Accident analytics (spec 2026-10-23 §8) — incident cases only (legacy
// register rows have no typed dates, driver or location). Registered only
// while accident management is on; see ../index.ts.
import type { ReportDef } from '../types';
import { fmtDate, fmtMonth } from '../range';
import { cols } from '../sheets';
import { TOP_N, statChart, topNTitle } from '../viz';
import {
  accidentKpis, averageDowntime, costTrend, downtimeRows, frequencyByMonth, highRiskDrivers, hotspots, last12Months,
  loadWindow,
} from '@/lib/accidents/analytics';
import { COST_CLAIM_TYPES } from '@/lib/accidents/vocabulary';
import { loadIncidentFacts } from '@/server/accidents/analytics';

const BASIS_NOTE = 'Incident cases (ACC- numbers) by accident date, Singapore time. Register cases from before incident numbers are not included.';

const CLAIM_LABEL: Record<(typeof COST_CLAIM_TYPES)[number], string> = {
  OD: 'Own damage', TP: 'Third party', CASH: 'Cash', PRIVATE: 'Private settlement', WINDSCREEN: 'Windscreen',
};

const summarySheet = (rows: Array<[string, number | string]>) => ({
  name: 'Summary',
  columns: cols(['metric', 'Metric'], ['value', 'Value']),
  rows: rows.map(([metric, value]) => ({ metric, value })),
});

const frequency: ReportDef = {
  key: 'accident-frequency',
  group: 'management',
  label: 'Accident Frequency',
  description: 'Incident cases per month, split by severity.',
  viz: {
    kpis: [
      { label: 'Incidents', sheet: 'By Month', agg: 'sum', column: 'incidents', format: 'int' },
      { label: 'Major', sheet: 'By Month', agg: 'sum', column: 'major', format: 'int' },
    ],
    charts: [
      { type: 'bar', title: 'Incidents by Month', sheet: 'By Month', x: 'label', y: ['major', 'minor', 'unrated'], format: 'int', stacked: true },
      statChart('Summary', 'Summary'),
    ],
    tableSheet: 'By Month',
  },
  async build(range) {
    const facts = await loadIncidentFacts(range);
    const kpis = accidentKpis(facts, range);
    return {
      sheets: [
        {
          name: 'By Month',
          note: BASIS_NOTE,
          columns: cols(['label', 'Month'], ['incidents', 'Incidents'], ['major', 'Major'], ['minor', 'Minor'], ['unrated', 'Severity not set']),
          rows: frequencyByMonth(facts, range).map((r) => ({ label: fmtMonth(r.month), ...r })),
        },
        summarySheet([['Incidents', kpis.incidents], ['Major', kpis.major], ['Still open', kpis.open]]),
      ],
    };
  },
};

const drivers: ReportDef = {
  key: 'accident-high-risk-drivers',
  group: 'management',
  label: 'High-Risk Drivers',
  description: 'Incidents per driver over the 12 months ending on the range end date.',
  viz: {
    kpis: [{ label: 'Drivers with Incidents', sheet: 'Drivers', agg: 'count', format: 'int' }],
    charts: [{ type: 'hbar', title: topNTitle('Incidents per Driver'), sheet: 'Drivers', x: 'driver', y: 'incidents', format: 'int', limit: TOP_N }],
    tableSheet: 'Drivers',
  },
  async build(range) {
    const year = last12Months(range.to);
    const facts = await loadIncidentFacts(loadWindow(range));
    return {
      sheets: [{
        name: 'Drivers',
        note: `${BASIS_NOTE} Window: ${fmtDate(year.from)} to ${fmtDate(year.to)}. Driver names as typed on the case.`,
        columns: cols(['driver', 'Driver'], ['incidents', 'Incidents'], ['major', 'Major'], ['vehicles', 'Vehicles'], ['lastIncident', 'Last Incident']),
        rows: highRiskDrivers(facts, range.to).map((r) => ({ ...r, lastIncident: fmtDate(r.lastIncident) })),
      }],
    };
  },
};

const spots: ReportDef = {
  key: 'accident-hotspots',
  group: 'management',
  label: 'Accident Hotspots',
  description: 'Where accidents happen — locations from signed statements, grouped by normalised text.',
  viz: {
    kpis: [{ label: 'Locations', sheet: 'Hotspots', agg: 'count', format: 'int' }],
    charts: [{ type: 'hbar', title: topNTitle('Incidents per Location'), sheet: 'Hotspots', x: 'location', y: 'incidents', format: 'int', limit: TOP_N }],
    tableSheet: 'Hotspots',
  },
  async build(range) {
    const facts = await loadIncidentFacts(range);
    return {
      sheets: [{
        name: 'Hotspots',
        note: `${BASIS_NOTE} Only cases with a signed statement carry a location; spellings are grouped (case, punctuation, postcode, St/Street).`,
        columns: cols(['location', 'Location'], ['incidents', 'Incidents'], ['major', 'Major'], ['vehicles', 'Vehicles']),
        rows: hotspots(facts, range).map((r) => ({ ...r })),
      }],
    };
  },
};

const downtime: ReportDef = {
  key: 'accident-repair-downtime',
  group: 'management',
  label: 'Accident Repair Downtime',
  description: 'Days from accident to the vehicle coming back (or the case clearing), per finished repair.',
  viz: {
    kpis: [
      { label: 'Finished Repairs', sheet: 'Repairs', agg: 'count', format: 'int' },
      { label: 'Average Days Down', sheet: 'Summary', agg: 'first', column: 'value' },
    ],
    charts: [{ type: 'hbar', title: topNTitle('Longest Repairs (days)'), sheet: 'Repairs', x: 'incidentNo', y: 'days', format: 'int', limit: TOP_N }],
    tableSheet: 'Repairs',
  },
  async build(range) {
    const rows = downtimeRows(await loadIncidentFacts(range), range);
    return {
      sheets: [
        summarySheet([['Average days down', averageDowntime(rows)], ['Finished repairs', rows.length]]),
        {
          name: 'Repairs',
          note: `${BASIS_NOTE} Open repairs are left out until the vehicle is back or the case is cleared.`,
          columns: cols(['incidentNo', 'Incident'], ['vehicle', 'Vehicle'], ['severity', 'Severity'], ['startedOn', 'Accident'], ['endedOn', 'Back / Cleared'], ['days', 'Days Down']),
          rows: rows.map((r) => ({ ...r, startedOn: fmtDate(r.startedOn), endedOn: fmtDate(r.endedOn) })),
        },
      ],
    };
  },
};

const cost: ReportDef = {
  key: 'accident-cost-by-claim-type',
  group: 'management',
  label: 'Accident Cost by Claim Type',
  description: 'Accident cost lines per month (by accident date), split by claim type.',
  viz: {
    kpis: [{ label: 'Accident Cost', sheet: 'By Month', agg: 'sum', column: 'total', format: 'sgd' }],
    charts: [{ type: 'bar', title: 'Cost by Month', sheet: 'By Month', x: 'label', y: [...COST_CLAIM_TYPES], format: 'sgd', stacked: true }],
    tableSheet: 'By Month',
  },
  async build(range) {
    const rows = costTrend(await loadIncidentFacts(range), range);
    return {
      sheets: [{
        name: 'By Month',
        note: `${BASIS_NOTE} SGD; deleted cost lines excluded.`,
        columns: cols(['label', 'Month'], ...COST_CLAIM_TYPES.map((c): [string, string] => [c, CLAIM_LABEL[c]]), ['total', 'Total']),
        rows: rows.map((r) => ({ label: fmtMonth(r.month), ...r })),
      }],
    };
  },
};

export const ACCIDENT_REPORTS: ReportDef[] = [frequency, drivers, spots, downtime, cost];
