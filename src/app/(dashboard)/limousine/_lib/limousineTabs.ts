import { RATE_TABS, type RateTabKey } from '@/lib/limousineRates';

export type LimousineTab = 'accounts' | 'new-job' | 'edit-job' | 'existing' | 'repeat-jobs'
  | 'chauffeur-new' | 'chauffeur-edit' | 'chauffeur-existing' | 'rates' | 'subcon-rates' | 'rate-log' | 'account-master-rates' | 'analytics' | 'calendar';
export type TabGroup = 'accounts' | 'jobs' | 'chauffeur' | 'rates' | 'analytics' | 'calendar';

export const TAB_GROUP: Record<LimousineTab, TabGroup> = {
  accounts: 'accounts', 'account-master-rates': 'accounts',
  'new-job': 'jobs', 'edit-job': 'jobs', existing: 'jobs', 'repeat-jobs': 'jobs',
  'chauffeur-new': 'chauffeur', 'chauffeur-edit': 'chauffeur', 'chauffeur-existing': 'chauffeur',
  rates: 'rates', 'subcon-rates': 'rates', 'rate-log': 'rates',
  analytics: 'analytics',
  calendar: 'calendar',
};

/** Each section's sub-tab it opens on first. */
export const FIRST_TAB_BY_GROUP: Readonly<Record<TabGroup, LimousineTab>> = {
  jobs: 'existing', chauffeur: 'chauffeur-existing', rates: 'rates', accounts: 'accounts', analytics: 'analytics', calendar: 'calendar',
};

export interface TabItem { id: LimousineTab; label: string }
export interface TabGroupDef { id: TabGroup; label: string; tabs: TabItem[]; add?: TabItem }

/** The sections and their sub-tabs; an open edit adds its own tab. */
export function tabGroupsOf(editingJobCode: string | null | undefined, editingChauffeurCode: string | null | undefined): TabGroupDef[] {
  const editingJob = editingJobCode !== undefined;
  return [
    { id: 'jobs', label: 'Limousine', add: { id: 'new-job', label: 'Add Job' }, tabs: [
      ...(editingJob ? [{ id: 'edit-job' as const, label: editingJobCode ? `Edit job #${editingJobCode}` : 'Edit job' }] : []),
      { id: 'existing', label: 'Jobs' },
      { id: 'repeat-jobs', label: 'Repeat Jobs' },
    ] },
    // Chauffeur jobs — same layout as Limousine.
    { id: 'chauffeur', label: 'Chauffeur', add: { id: 'chauffeur-new', label: 'Add Chauffeur Job' }, tabs: [
      ...(editingChauffeurCode !== undefined ? [{ id: 'chauffeur-edit' as const, label: `Edit job #${editingChauffeurCode}` }] : []),
      { id: 'chauffeur-existing', label: 'Jobs' },
    ] },
    { id: 'rates', label: 'Rates', tabs: [
      { id: 'rates', label: 'General Rates' },
      { id: 'subcon-rates', label: 'Subcon Rates' },
      { id: 'rate-log', label: 'Rate Log' },
    ] },
    { id: 'accounts', label: 'Accounts', tabs: [
      { id: 'accounts', label: 'Account Directory' },
      { id: 'account-master-rates', label: 'Master Contracts' },
    ] },
    { id: 'analytics', label: 'Analytics', tabs: [{ id: 'analytics', label: 'Analytics' }] },
    { id: 'calendar', label: 'Calendar', tabs: [{ id: 'calendar', label: 'Calendar' }] },
  ];
}

/** The sub-tab row: the section's tabs, led by its Add tab while that is open. */
export function groupTabsOf(group: TabGroupDef, activeTab: LimousineTab): TabItem[] {
  return [...(group.add && activeTab === group.add.id ? [group.add] : []), ...group.tabs];
}

/** The Account / Assignment / Route form shows on these tabs. */
export const isFormTab = (tab: LimousineTab) => tab === 'new-job' || tab === 'edit-job';

/** Back to a section's last sub-tab — an edit tab that has since closed falls back to its Jobs list. */
export function returnTab(last: LimousineTab, editingJob: boolean, editingChauffeur: boolean): LimousineTab {
  if (last === 'edit-job' && !editingJob) return 'existing';
  if (last === 'chauffeur-edit' && !editingChauffeur) return 'chauffeur-existing';
  return last;
}

/** A Rates sub-tab's name: as renamed, else its default. */
export function rateTabLabelOf(names: readonly { key: RateTabKey; label: string }[] | undefined, key: RateTabKey): string {
  return names?.find((t) => t.key === key)?.label ?? RATE_TABS.find((t) => t.key === key)?.defaultLabel ?? key;
}
