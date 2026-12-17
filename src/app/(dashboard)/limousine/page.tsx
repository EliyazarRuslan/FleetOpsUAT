'use client';

import { useState, type ReactNode } from 'react';
import Button from '@/components/ui/Button';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Tabs from '@/components/ui/tabs';
import AccountDirectoryTab from './_components/AccountDirectoryTab';
import AccountMasterRatesTab from './_components/AccountMasterRatesTab';
import AnalyticsTab from './_components/AnalyticsTab';
import CalendarTab from './_components/CalendarTab';
import ChauffeurJobsTab from './_components/ChauffeurJobsTabs';
import ContractEndingNotice from './_components/ContractEndingNotice';
import HeaderSearchField from './_components/HeaderSearchField';
import JobFormPanel from './_components/JobFormPanel';
import JobListControls from './_components/JobListControls';
import LimousineJobDetails from './_components/LimousineJobDetails';
import LimousineJobList from './_components/LimousineJobList';
import RateLogTab from './_components/RateLogTab';
import { ChauffeurRatesTab, DisposalRatesTab } from './_components/RatesTabs';
import RepeatJobsTab from './_components/RepeatJobsTab';
import SubconRatesTab from './_components/SubconRatesTab';
import UnassignedJobsNotice from './_components/UnassignedJobsNotice';
import { useChauffeurEditing } from './_components/useChauffeurEditing';
import { useJobForm } from './_components/useJobForm';
import { useJobFormMutations } from './_components/useJobFormMutations';
import { useJobLists } from './_components/useJobLists';
import { useLimousineData, useNow } from './_components/useLimousineData';
import { useLimousineTabs } from './_components/useLimousineTabs';
import {
  bookingStatusOf, calendarJobsOf, companyCodeOf, companyOptionsOf, dropoffDateOf, fareFactsOf, findSearchJob, jobIdOptionsOf,
  jobIdPreviewOf, searchJobsOf, type Booking,
} from './_lib/limousineBookings';
import { groupTabsOf, rateTabLabelOf, returnTab, tabGroupsOf, type LimousineTab, type TabGroup } from './_lib/limousineTabs';
import type { AccountMatch } from './_lib/newJobAccountDraft';
import { unassignedStartingSoon } from './_lib/unassignedSoon';

export default function LimousinePage() {
  const now = useNow(30_000);
  const data = useLimousineData();
  const { jobs, accountById, bookings } = data;
  const [accountNameFilter, setAccountNameFilter] = useState('');
  const [expandedAccountId, setExpandedAccountId] = useState<string | null>(null);
  // Edits opened from the Calendar go back there (Back to calendar).
  const [editFromCalendar, setEditFromCalendar] = useState(false);
  const [jobsMessage, setJobsMessage] = useState('');
  const form = useJobForm();
  const tabs = useLimousineTabs(form.showForm);
  const { activeTab, setActiveTab } = tabs;
  const chauffeur = useChauffeurEditing(setActiveTab);
  const lists = useJobLists(setActiveTab, (item) => startEditJob(item));
  const mutations = useJobFormMutations(form, {
    onCreated: (message) => { setJobsMessage(message); setActiveTab('existing'); },
    onDeleted: (message) => { setJobsMessage(message); setActiveTab('existing'); },
  });
  const { editingJob } = form;

  /** Open a stored job in the job form, every field prefilled from what was saved. */
  function startEditJob(item: Booking, { fromCalendar = false } = {}) {
    setEditFromCalendar(fromCalendar);
    const stored = accountById.get(item.customer_code) ?? null;
    form.startEdit(item, stored as AccountMatch | null, bookingStatusOf(item, now) === 'COMPLETED');
    mutations.saveJob.reset(); mutations.deleteJob.reset(); setJobsMessage('');
    setActiveTab('edit-job', { keepDrafts: true });
  }

  const searchJobs = searchJobsOf(jobs, data.chauffeurJobs, accountById, now);
  const tabGroups = tabGroupsOf(editingJob ? editingJob.jobCode : undefined, chauffeur.editing?.jobCode);
  const activeGroupDef = tabGroups.find((g) => g.id === tabs.activeGroup) ?? tabGroups[0];
  const add = activeGroupDef.add;
  const groupTabs = groupTabsOf(activeGroupDef, activeTab);

  function selectTab(tab: LimousineTab) {
    if (tab === 'new-job' && editingJob) {
      // Closing the edit blanks the panels already.
      mutations.stopEditing();
      setActiveTab(tab, { keepDrafts: true });
      return;
    }
    setActiveTab(tab);
  }

  function selectGroup(group: TabGroup) {
    setActiveTab(returnTab(tabs.lastTabOf(group), Boolean(editingJob), Boolean(chauffeur.editing)));
  }

  const formPanel = () => (
    <JobFormPanel form={form} mutations={mutations} jobIdPreview={jobIdPreviewOf({ isError: bookings.isError, isLoading: bookings.isLoading, hasData: Boolean(bookings.data) }, jobs, now)}
      fromCalendar={editFromCalendar} onBack={() => { const back = editFromCalendar ? 'calendar' : 'existing'; mutations.stopEditing(); setActiveTab(back); }} />
  );
  const panels: Partial<Record<LimousineTab, () => ReactNode>> = {
    accounts: () => (
      <AccountDirectoryTab accounts={data.accountList} loading={data.accounts.isLoading} error={data.accounts.isError}
        filter={accountNameFilter} onFilter={setAccountNameFilter} expandedId={expandedAccountId} onExpand={setExpandedAccountId} />
    ),
    'new-job': formPanel,
    'edit-job': () => (editingJob ? formPanel() : null),
    existing: () => (
      <section role="tabpanel" aria-labelledby="existing-jobs-heading"><div className="card overflow-hidden p-0">
        <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
          <p className="label-th">Limousine</p>
          <h2 id="existing-jobs-heading" className="mt-1 text-lg font-semibold text-ink">Jobs</h2>
          {jobsMessage && <p role="status" className="mt-1 text-xs text-[var(--status-success-fg)]">{jobsMessage}</p>}
          <JobListControls idPrefix="lj-job" value={lists.existingFilters} onChange={lists.setExistingFilters} invoiceStages />
        </div>
        <LimousineJobList items={jobs} accounts={accountById} filters={lists.existingFilters} loading={bookings.isLoading} error={bookings.isError} now={now} view={lists.view} />
      </div></section>
    ),
    'chauffeur-existing': () => (
      <div role="tabpanel"><ChauffeurJobsTab view="existing" onEdit={chauffeur.start} message={chauffeur.listMessage} filters={lists.chauffeurFilters} onFiltersChange={lists.setChauffeurFilters} focus={lists.chauffeurFocus} /></div>
    ),
    rates: () => <div role="tabpanel" className="space-y-4"><DisposalRatesTab label={rateTabLabelOf(data.rateTabNames, 'DISPOSAL')} /><ChauffeurRatesTab label={rateTabLabelOf(data.rateTabNames, 'CHAUFFEUR')} /></div>,
    'subcon-rates': () => <div role="tabpanel"><SubconRatesTab /></div>,
    'rate-log': () => <div role="tabpanel"><RateLogTab /></div>,
    'account-master-rates': () => <div role="tabpanel"><AccountMasterRatesTab /></div>,
    'repeat-jobs': () => (
      <div role="tabpanel"><RepeatJobsTab jobs={jobs} loading={bookings.isLoading} error={bookings.isError}
        statusOf={(item) => bookingStatusOf(item, now)} dropoffDateOf={dropoffDateOf} renderDetails={(item, id) => <LimousineJobDetails item={item} id={id} />} fareOf={fareFactsOf}
        companyOf={(item) => companyCodeOf(accountById, item.customer_code, item.customer_name)} /></div>
    ),
    analytics: () => <AnalyticsTab />,
    calendar: () => (
      <CalendarTab loading={bookings.isLoading} error={bookings.isError} limousineJobs={calendarJobsOf(jobs, accountById, now)}
        accounts={(data.accountList ?? []).map((a) => ({ id: a.id, accountCode: a.account_code ?? '', companyName: a.company_name }))}
        onOpenLimousine={(id) => { const item = jobs.find((b) => b.id === id); if (item) startEditJob(item, { fromCalendar: true }); }}
        onOpenChauffeur={(j) => chauffeur.start(j, { fromCalendar: true })} />
    ),
  };

  return (
    <Page>
      <PageHeader title="Limousine Services" />
      <ContractEndingNotice onView={() => selectTab('account-master-rates')} />
      <UnassignedJobsNotice jobs={unassignedStartingSoon(searchJobs, now)} now={now} onOpen={lists.openJob} />
      {/* Two levels: the sections, then that section's sub-tabs. */}
      <div className="flex flex-wrap items-center gap-3">
        <Tabs items={tabGroups.map((group) => ({ id: group.id, label: group.label }))} value={tabs.activeGroup} onChange={selectGroup} ariaLabel="Limousine sections" className="flex-1" />
        <HeaderSearchField id="lj-search-company" label="Search company — Enter lists all its jobs" placeholder="Search company" options={(text) => companyOptionsOf(data.accountList ?? [], text)} onSubmit={(text, option) => lists.showCompanyJobs(option?.primary ?? text)} />
        <HeaderSearchField id="lj-search-job-id" label="Search job ID — Enter shows the job" placeholder="Search job ID" className="w-44" options={(text) => jobIdOptionsOf(searchJobs, text)}
          onSubmit={(text, option) => { const found = findSearchJob(searchJobs, text, option?.key ?? null); if ('message' in found) return found.message; lists.openJob(found.job); }} />
      </div>
      {/* A single-page section (Analytics, Calendar) needs no sub-tab row. */}
      {(groupTabs.length > 1 || add) && <div className="flex flex-wrap items-center gap-3">
        <Tabs items={groupTabs} value={activeTab} onChange={selectTab} ariaLabel={activeGroupDef.label} className="flex-1" />
        {add && (
          <Button type="button" variant={activeTab === add.id ? 'primary' : 'outline'} onClick={() => selectTab(add.id)} aria-label={add.label} title={add.label} aria-pressed={activeTab === add.id}>
            {add.label}
          </Button>
        )}
      </div>}
      {panels[activeTab]?.()}
      <div role="tabpanel" hidden={activeTab !== 'chauffeur-new'}><ChauffeurJobsTab view="new" /></div>
      {/* Likewise an open chauffeur edit (its unsaved changes too) until saved / Back to jobs / deleted. */}
      {chauffeur.editing && <div role="tabpanel" hidden={activeTab !== 'chauffeur-edit'}><ChauffeurJobsTab key={chauffeur.editing.id} view="edit" editing={chauffeur.editing}
        editingAccount={accountById.get(chauffeur.editing.accountId) ?? null} onDone={chauffeur.stop} /></div>}
    </Page>
  );
}
