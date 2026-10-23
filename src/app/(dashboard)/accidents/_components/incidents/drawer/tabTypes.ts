import type { IncidentDetailDto } from '@/lib/accidents/web/types';

/** What every incident drawer tab receives. */
export interface IncidentTabProps {
  detail: IncidentDetailDto;
  caseId: string;
  /** Catalog action check (accidents:<action>); unknown/loading → true, the server enforces. */
  canDo: (action: string) => boolean;
  /** Refetch the drawer and every register after a write. */
  refresh: () => Promise<void>;
}

export const DRAWER_TABS = [
  { id: 'summary', label: 'Summary' },
  { id: 'statements', label: 'Statements' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'insurance', label: 'Insurance & claim' },
  { id: 'costs', label: 'Costs' },
  { id: 'repair', label: 'Repair' },
  { id: 'attachments', label: 'Attachments' },
  { id: 'history', label: 'History' },
] as const;
export type DrawerTabId = (typeof DRAWER_TABS)[number]['id'];
export const DRAWER_TAB_IDS = DRAWER_TABS.map((t) => t.id) as DrawerTabId[];
