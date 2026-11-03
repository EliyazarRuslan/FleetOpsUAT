/**
 * Accidents tab — KPI strip, chart series and the a11y summaries, kept out of
 * the components so they stay presentational.
 */
import type { StatStripItem } from '@/components/ui/stat/StatStrip';
import { CAT_PALETTE, CHART, type ChartSeries } from '@/components/charts';
import type { AccidentsPayload } from '@/lib/managementDashboard/types';
import { COST_CLAIM_TYPES } from '@/lib/accidents/vocabulary';
import { dec1, int, money } from './format';

export function accidentsHero(payload: AccidentsPayload): StatStripItem[] {
  const { kpis } = payload;
  return [
    { label: 'Incidents', value: int(kpis.incidents), sub: `${int(kpis.major)} major` },
    { label: 'Still open', value: int(kpis.open), sub: 'Not yet repaired & cleared' },
    { label: 'Avg days down', value: dec1(kpis.avgDowntimeDays), sub: 'Accident → vehicle back, finished repairs' },
    { label: 'Accident cost', value: money(kpis.totalCost), sub: 'Cost lines, by accident date' },
  ];
}

/** Severity is semantic: major = danger, minor = the brand warning, unrated neutral. */
export const SEVERITY_SERIES: readonly ChartSeries[] = [
  { key: 'major', label: 'Major', color: CHART.red },
  { key: 'minor', label: 'Minor', color: CHART.amber },
  { key: 'unrated', label: 'Severity not set', color: CHART.neutral },
];

const CLAIM_LABEL: Record<(typeof COST_CLAIM_TYPES)[number], string> = {
  OD: 'Own damage', TP: 'Third party', CASH: 'Cash', PRIVATE: 'Private', WINDSCREEN: 'Windscreen',
};

/** Claim types keep fixed palette slots (colour follows the entity). */
export const CLAIM_SERIES: readonly ChartSeries[] = COST_CLAIM_TYPES.map((key, i) => ({
  key, label: CLAIM_LABEL[key], color: CAT_PALETTE[i],
}));

/** "Incidents by month: Aug 26 2, Sep 26 0, Oct 26 5" — the chart's text alternative. */
export function monthAria<R extends { label: string }>(
  title: string, rows: readonly R[], valueOf: (row: R) => number, fmt: (n: number) => string = int,
): string {
  return `${title}: ${rows.map((r) => `${r.label} ${fmt(valueOf(r))}`).join(', ')}`;
}
