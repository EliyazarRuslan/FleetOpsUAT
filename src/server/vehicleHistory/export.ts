// Vehicle History — timeline → workbook sheets.
//
// One "Timeline" sheet holding everything in order, then one sheet per event
// type present. The per-type sheets are the reason to export at all: each
// source carries different meta (a workshop visit has a quotation, an accident
// has an excess, an edit has a field list), and a single flat sheet would
// either drop that or grow a column for every key in the system. So each
// sheet's columns are the union of the meta keys its own events actually used.
import type { ReportSheet } from '@/server/reports/types';
import type { VehicleEventType, VehicleSummary, VehicleTimelineEvent } from './types';

const TYPE_LABELS: Record<VehicleEventType, string> = {
  job: 'Detailing',
  breakdown: 'Recovery',
  workshop: 'Workshop',
  accident: 'Accidents',
  rental: 'Rentals',
  replacement: 'Replacement Chain',
  wash: 'Washes',
  inspection: 'Inspections',
  lta: 'LTA',
  edit: 'Edits',
  condition: 'Vehicle Checks',
};

const BASE_COLUMNS = [
  { key: 'at', label: 'When' },
  { key: 'title', label: 'Event' },
  { key: 'actor', label: 'By' },
  { key: 'detail', label: 'Detail' },
];

function baseRow(e: VehicleTimelineEvent): Record<string, unknown> {
  return { at: e.at, title: e.title, actor: e.actor ?? '', detail: e.detail ?? '' };
}

/** Meta keys used by these events, in first-seen order — stable and readable,
 *  where alphabetical would scatter related columns. */
function metaColumns(events: readonly VehicleTimelineEvent[]): { key: string; label: string }[] {
  const seen = new Set<string>();
  const columns: { key: string; label: string }[] = [];
  for (const e of events) {
    for (const label of Object.keys(e.meta ?? {})) {
      if (!seen.has(label)) {
        seen.add(label);
        columns.push({ key: `meta:${label}`, label });
      }
    }
  }
  return columns;
}

function metaCells(e: VehicleTimelineEvent): Record<string, unknown> {
  return Object.fromEntries(Object.entries(e.meta ?? {}).map(([k, v]) => [`meta:${k}`, v]));
}

export function buildVehicleHistorySheets(
  vehicleNumber: string,
  summary: VehicleSummary | null,
  events: readonly VehicleTimelineEvent[],
  truncated = false,
): ReportSheet[] {
  const header = summary
    ? `${vehicleNumber} · ${summary.model ?? 'model unknown'} · ${summary.company ?? 'no company'}`
    : `${vehicleNumber} · not in either vehicle master`;
  // A capped export must say so on the sheet — a silently short workbook would
  // read as a complete record.
  const cap = truncated ? ' (capped — narrow the date range for the full record)' : '';

  const timeline: ReportSheet = {
    name: 'Timeline',
    note: `${header} — ${events.length} event${events.length === 1 ? '' : 's'}${cap}`,
    columns: [
      ...BASE_COLUMNS,
      { key: 'type', label: 'Source' },
      { key: 'photos', label: 'Photos' },
      { key: 'link', label: 'Link' },
    ],
    rows: events.map((e) => ({
      ...baseRow(e),
      type: TYPE_LABELS[e.type],
      photos: (e.photos ?? []).join('\n'),
      link: e.link ?? '',
    })),
  };

  const byType = new Map<VehicleEventType, VehicleTimelineEvent[]>();
  for (const e of events) {
    const list = byType.get(e.type);
    if (list) list.push(e);
    else byType.set(e.type, [e]);
  }

  const perType: ReportSheet[] = [...byType.entries()].map(([type, rows]) => ({
    name: TYPE_LABELS[type],
    columns: [
      ...BASE_COLUMNS,
      ...metaColumns(rows),
      { key: 'photos', label: 'Photos' },
      { key: 'link', label: 'Link' },
    ],
    rows: rows.map((e) => ({
      ...baseRow(e),
      ...metaCells(e),
      photos: (e.photos ?? []).join('\n'),
      link: e.link ?? '',
    })),
  }));

  return [timeline, ...perType];
}
