import { describe, expect, it } from 'vitest';
import { groupTabsOf, isFormTab, rateTabLabelOf, returnTab, tabGroupsOf } from './limousineTabs';

describe('limousine tabs', () => {
  it('adds an edit tab while a job is open', () => {
    const [jobs, chauffeur] = tabGroupsOf('ABC123', undefined);
    expect(jobs.tabs.map((t) => t.label)).toEqual(['Edit job #ABC123', 'Jobs', 'Repeat Jobs']);
    expect(chauffeur.tabs.map((t) => t.id)).toEqual(['chauffeur-existing']);
    expect(tabGroupsOf(null, 'CH1')[0].tabs[0].label).toBe('Edit job');
    expect(tabGroupsOf(undefined, 'CH1')[1].tabs[0]).toEqual({ id: 'chauffeur-edit', label: 'Edit job #CH1' });
  });

  it('leads the sub-tabs with the Add tab while it is open', () => {
    const [jobs] = tabGroupsOf(undefined, undefined);
    expect(groupTabsOf(jobs, 'new-job')[0].id).toBe('new-job');
    expect(groupTabsOf(jobs, 'existing')[0].id).toBe('existing');
  });

  it('falls back from a closed edit tab', () => {
    expect(returnTab('edit-job', false, false)).toBe('existing');
    expect(returnTab('edit-job', true, false)).toBe('edit-job');
    expect(returnTab('chauffeur-edit', false, false)).toBe('chauffeur-existing');
    expect(returnTab('rates', false, false)).toBe('rates');
  });

  it('knows the job form tabs', () => {
    expect(isFormTab('new-job')).toBe(true);
    expect(isFormTab('edit-job')).toBe(true);
    expect(isFormTab('existing')).toBe(false);
  });

  it('names a Rates sub-tab as renamed, else by default', () => {
    expect(rateTabLabelOf([{ key: 'DISPOSAL', label: 'Hourly' }], 'DISPOSAL')).toBe('Hourly');
    expect(rateTabLabelOf(undefined, 'DISPOSAL')).not.toBe('');
  });
});
