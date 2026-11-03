export interface ReportMeta {
  key: string;
  group: 'management' | 'manager';
  label: string;
  description: string;
  /** Set when the report ships an interactive dashboard as well as the workbook. */
  hasDashboard?: boolean;
}

export interface ReportGroupMeta {
  id: ReportMeta['group'];
  title: string;
  blurb: string;
}

/** The two audiences the registry is split into, in display order. */
export const REPORT_GROUPS: readonly ReportGroupMeta[] = [
  {
    id: 'management',
    title: 'Higher management',
    blurb: 'Volume, throughput, fleet load and spend',
  },
  {
    id: 'manager',
    title: 'Direct manager',
    blurb: "Today's board, driver workload and exception queues",
  },
];

/**
 * The registry answers either with the app's { success, data: { reports } }
 * envelope or with a bare { data: [...] } list. Accept both so the page isn't
 * coupled to which shape the API settles on.
 */
export type RegistryResponse =
  | { success?: boolean; data?: { reports?: ReportMeta[]; defaultRange?: { from: string; to: string } }; error?: string }
  | { data?: ReportMeta[] };

export function readReports(response: RegistryResponse | undefined): ReportMeta[] {
  const payload = response?.data;
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.reports)) return payload.reports;
  return [];
}

const GROUP_TITLE = new Map(REPORT_GROUPS.map((group) => [group.id, group.title]));

/**
 * Case-insensitive filter over a report's name, description and group title.
 * Every whitespace-separated term must match somewhere, so "fleet spend" finds
 * a report that mentions both words in different fields.
 */
export function filterReports(reports: readonly ReportMeta[], query: string): ReportMeta[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...reports];
  return reports.filter((report) => {
    const haystack = `${report.label} ${report.description} ${GROUP_TITLE.get(report.group) ?? ''}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

/** Reports split by group, dropping groups with nothing in them. */
export function groupReports(reports: readonly ReportMeta[]): { group: ReportGroupMeta; reports: ReportMeta[] }[] {
  return REPORT_GROUPS.map((group) => ({ group, reports: reports.filter((report) => report.group === group.id) })).filter(
    (entry) => entry.reports.length > 0,
  );
}

export const NO_EXPORT_RIGHT = 'Your role cannot download reports — ask an admin for the Reports export permission.';
