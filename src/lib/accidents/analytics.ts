/**
 * Accident analytics folds (spec 2026-10-23 §8) — pure, shared by the
 * Reports registry (xlsx + dashboard) and the management dashboard's
 * Accidents tab, so both always read the same numbers.
 *
 * Inputs are incident cases only (incident_no set): legacy register rows
 * have free-text dates and no driver / location, so they cannot be placed.
 * A case's date is when the accident happened (else when it was notified),
 * as a Singapore calendar date.
 */
import { COST_CLAIM_TYPES, type AccidentSeverity, type CostClaimType } from './vocabulary';

export interface IncidentFact {
  caseId: string;
  incidentNo: string;
  vehicle: string;
  severity: AccidentSeverity | null;
  status: string | null;
  driver: string | null;
  /** yyyy-mm-dd (SGT) the accident happened, else when it was notified. */
  startedOn: string;
  /** yyyy-mm-dd the vehicle came back / the case cleared; null while open. */
  endedOn: string | null;
  /** Whole days startedOn → endedOn; null while the repair is open. */
  downtimeDays: number | null;
  /** Location text from the latest signed statement. */
  location: string | null;
  /** SGD per cost claim type (live cost lines only). */
  costs: Partial<Record<CostClaimType, number>>;
}

export interface MonthRange {
  from: string;
  to: string;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const round2 = (n: number): number => Math.round(n * 100) / 100;

export const monthOf = (isoDate: string): string => isoDate.slice(0, 7);

/** Every yyyy-mm the range touches, ascending. */
export function monthsBetween(range: MonthRange): string[] {
  const out: string[] = [];
  let [y, m] = range.from.split('-').map(Number);
  const [ty, tm] = range.to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

export const inRange = (f: Pick<IncidentFact, 'startedOn'>, range: MonthRange): boolean =>
  f.startedOn >= range.from && f.startedOn <= range.to;

/** The 12 calendar months ending on `to` (inclusive), as a date range. */
export function last12Months(to: string): MonthRange {
  const [y, m] = to.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 12, 1));
  return { from: start.toISOString().slice(0, 10), to };
}

/** The window the loader must read to answer both `range` and the 12-month driver view. */
export function loadWindow(range: MonthRange): MonthRange {
  const twelve = last12Months(range.to).from;
  return { from: twelve < range.from ? twelve : range.from, to: range.to };
}

export interface FrequencyRow {
  month: string;
  incidents: number;
  major: number;
  minor: number;
  unrated: number;
}

export function frequencyByMonth(facts: readonly IncidentFact[], range: MonthRange): FrequencyRow[] {
  const rows = new Map(monthsBetween(range).map((month) => [month, { month, incidents: 0, major: 0, minor: 0, unrated: 0 }]));
  for (const f of facts) {
    const row = inRange(f, range) ? rows.get(monthOf(f.startedOn)) : undefined;
    if (!row) continue;
    row.incidents += 1;
    if (f.severity === 'MAJOR') row.major += 1;
    else if (f.severity === 'MINOR') row.minor += 1;
    else row.unrated += 1;
  }
  return [...rows.values()];
}

const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim();

export interface DriverRow {
  driver: string;
  incidents: number;
  major: number;
  vehicles: string;
  lastIncident: string;
}

/** Incidents per driver over the 12 months ending `to`; most incidents first. */
export function highRiskDrivers(facts: readonly IncidentFact[], to: string): DriverRow[] {
  const window = last12Months(to);
  const groups = new Map<string, { driver: string; facts: IncidentFact[] }>();
  for (const f of facts) {
    const name = collapse(f.driver ?? '');
    if (!name || !inRange(f, window)) continue;
    const key = name.toUpperCase();
    const g = groups.get(key) ?? { driver: name, facts: [] };
    g.facts.push(f);
    groups.set(key, g);
  }
  return [...groups.values()]
    .map(({ driver, facts: list }) => ({
      driver,
      incidents: list.length,
      major: list.filter((f) => f.severity === 'MAJOR').length,
      vehicles: [...new Set(list.map((f) => f.vehicle))].sort().join(', '),
      lastIncident: list.map((f) => f.startedOn).sort().at(-1) ?? '',
    }))
    .sort((a, b) => b.incidents - a.incidents || b.major - a.major || a.driver.localeCompare(b.driver));
}

/**
 * Hotspot key for a typed location: upper-case, punctuation dropped, the
 * country and postal code stripped, "AVENUE" / "AVE" style suffixes unified.
 * "Blk 123, Jurong West St 41, Singapore 640123" → "BLK 123 JURONG WEST STREET 41".
 */
export function normalizeLocation(text: string | null | undefined): string {
  const words = collapse((text ?? '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' '))
    .replace(/\bSINGAPORE\b/g, ' ')
    .replace(/\bS?\d{6}\b/g, ' ');
  const SUFFIX: Record<string, string> = { ST: 'STREET', AVE: 'AVENUE', RD: 'ROAD', DR: 'DRIVE', CRES: 'CRESCENT', EXPWY: 'EXPRESSWAY' };
  return collapse(words).split(' ').filter(Boolean).map((w) => SUFFIX[w] ?? w).join(' ');
}

export interface HotspotRow {
  location: string;
  incidents: number;
  major: number;
  vehicles: string;
}

export function hotspots(facts: readonly IncidentFact[], range: MonthRange): HotspotRow[] {
  const groups = new Map<string, { labels: Map<string, number>; facts: IncidentFact[] }>();
  for (const f of facts) {
    const key = normalizeLocation(f.location);
    if (!key || !inRange(f, range)) continue;
    const g = groups.get(key) ?? { labels: new Map<string, number>(), facts: [] as IncidentFact[] };
    const label = collapse(f.location ?? '');
    g.labels.set(label, (g.labels.get(label) ?? 0) + 1);
    g.facts.push(f);
    groups.set(key, g);
  }
  return [...groups.values()]
    .map(({ labels, facts: list }) => ({
      // The most common spelling names the group.
      location: [...labels.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      incidents: list.length,
      major: list.filter((f) => f.severity === 'MAJOR').length,
      vehicles: [...new Set(list.map((f) => f.vehicle))].sort().join(', '),
    }))
    .sort((a, b) => b.incidents - a.incidents || a.location.localeCompare(b.location));
}

export interface DowntimeRow {
  incidentNo: string;
  vehicle: string;
  severity: string;
  startedOn: string;
  endedOn: string;
  days: number;
}

/** Repairs that finished (vehicle back or case cleared) and started in range. */
export function downtimeRows(facts: readonly IncidentFact[], range: MonthRange): DowntimeRow[] {
  return facts
    // A repair that "ended" before it started is a data error: excluded, not averaged in as 0.
    .filter((f) => inRange(f, range) && f.endedOn !== null && f.downtimeDays !== null && f.downtimeDays >= 0)
    .map((f) => ({
      incidentNo: f.incidentNo,
      vehicle: f.vehicle,
      severity: f.severity ?? '',
      startedOn: f.startedOn,
      endedOn: f.endedOn ?? '',
      days: f.downtimeDays ?? 0,
    }))
    .sort((a, b) => b.days - a.days || a.incidentNo.localeCompare(b.incidentNo));
}

export function averageDowntime(rows: readonly DowntimeRow[]): number {
  return rows.length === 0 ? 0 : round1(rows.reduce((s, r) => s + r.days, 0) / rows.length);
}

export type CostTrendRow = { month: string; total: number } & Record<CostClaimType, number>;

const zeroCosts = (): Record<CostClaimType, number> =>
  Object.fromEntries(COST_CLAIM_TYPES.map((c) => [c, 0])) as Record<CostClaimType, number>;

/** Accident cost per month (by accident date) split by claim type. */
export function costTrend(facts: readonly IncidentFact[], range: MonthRange): CostTrendRow[] {
  const rows = new Map(monthsBetween(range).map((month) => [month, { month, total: 0, ...zeroCosts() }]));
  for (const f of facts) {
    const row = inRange(f, range) ? rows.get(monthOf(f.startedOn)) : undefined;
    if (!row) continue;
    for (const type of COST_CLAIM_TYPES) {
      const amount = f.costs[type] ?? 0;
      row[type] = round2(row[type] + amount);
      row.total = round2(row.total + amount);
    }
  }
  return [...rows.values()];
}

export interface AccidentKpis {
  incidents: number;
  major: number;
  open: number;
  avgDowntimeDays: number;
  totalCost: number;
}

export function accidentKpis(facts: readonly IncidentFact[], range: MonthRange): AccidentKpis {
  const inside = facts.filter((f) => inRange(f, range));
  const totalCost = inside.reduce((s, f) => s + COST_CLAIM_TYPES.reduce((t, c) => t + (f.costs[c] ?? 0), 0), 0);
  return {
    incidents: inside.length,
    major: inside.filter((f) => f.severity === 'MAJOR').length,
    open: inside.filter((f) => f.status !== 'CLOSED').length,
    avgDowntimeDays: averageDowntime(downtimeRows(facts, range)),
    totalCost: round2(totalCost),
  };
}
