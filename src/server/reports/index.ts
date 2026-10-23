// Reports registry — the single source of truth for what /reports offers.
// The API route validates its `key` param against this list and the page
// renders straight from the metadata, so a new report is one entry in the
// group file it belongs to.
import type { ReportDef, ReportMeta } from './types';
import { MANAGEMENT_REPORTS } from './management';
import { MANAGER_REPORTS } from './manager';
import { ACCIDENT_REPORTS } from './defs/accidents';
import { accidentSasEnabled } from '@/lib/accidents/flag';

export const REPORTS: ReportDef[] = [...MANAGEMENT_REPORTS, ...MANAGER_REPORTS];

/** The live list: the accident analytics join only while accident management is on. */
export function activeReports(): ReportDef[] {
  return accidentSasEnabled() ? [...REPORTS, ...ACCIDENT_REPORTS] : REPORTS;
}

export function getReport(key: string): ReportDef | undefined {
  return activeReports().find((report) => report.key === key);
}

/** Registry metadata for the page and GET /api/reports — no builders. */
export function reportCatalog(): ReportMeta[] {
  return activeReports().map(({ key, group, label, description, viz }) => ({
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
