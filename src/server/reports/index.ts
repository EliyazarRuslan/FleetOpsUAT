// Reports registry — the single source of truth for what /reports offers.
// The API route validates its `key` param against this list and the page
// renders straight from the metadata, so a new report is one entry in the
// group file it belongs to.
import type { ReportDef, ReportMeta } from './types';
import { MANAGEMENT_REPORTS } from './management';
import { MANAGER_REPORTS } from './manager';

export const REPORTS: ReportDef[] = [...MANAGEMENT_REPORTS, ...MANAGER_REPORTS];

const byKey = new Map(REPORTS.map((report) => [report.key, report]));

export function getReport(key: string): ReportDef | undefined {
  return byKey.get(key);
}

/** Registry metadata for the page and GET /api/reports — no builders. */
export function reportCatalog(): ReportMeta[] {
  return REPORTS.map(({ key, group, label, description, viz }) => ({
    key,
    group,
    label,
    description,
    hasDashboard: viz !== undefined,
  }));
}

export type {
  ReportDef, ReportGroup, ReportMeta, ReportRange, ReportResult, ReportSheet,
  ReportViz, VizChart, VizFormat, VizKpi,
} from './types';
export { currentMonthRange, isIsoDate } from './range';
