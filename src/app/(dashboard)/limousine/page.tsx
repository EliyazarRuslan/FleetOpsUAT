'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import StatusBadge from '@/components/ui/StatusBadge';
import JobChargesPanel, { type JobFareFacts } from './_components/JobChargesPanel';
import { ChauffeurRatesTab, DisposalRatesTab } from './_components/RatesTabs';
import AccountMasterRatesTab from './_components/AccountMasterRatesTab';
import SubconRatesTab from './_components/SubconRatesTab';
import ContractEndingNotice from './_components/ContractEndingNotice';
import UnassignedJobsNotice from './_components/UnassignedJobsNotice';
import { unassignedStartingSoon } from './_lib/unassignedSoon';
import RateLogTab from './_components/RateLogTab';
import ChauffeurJobsTab, { CHAUFFEUR_JOBS_QUERY_KEY, CHAUFFEUR_STATUS_LABEL, fetchChauffeurJobs } from './_components/ChauffeurJobsTabs';
import { chauffeurJobStatus, type ChauffeurJob } from '@/lib/chauffeurJobs';
import HeaderSearchField, { type HeaderSearchOption } from './_components/HeaderSearchField';
import { RATE_TABS_QUERY_KEY } from './_components/RateTabTitle';
import { RATE_TABS, type RateTabKey } from '@/lib/limousineRates';
import HoldToConfirmButton from '@/components/ui/HoldToConfirmButton';
import { LIMOUSINE_STATUS_LABEL, limousineJobStatus, pickupInstant, type LimousineJobStatus } from '@/lib/limousineTrip';
import { dropoffTimeOf, formatTimeRange, jobCodeOf, limousineJobIdDatePrefix, nextLimousineJobId, transferDropoffDate } from '@/lib/limousineTrip';
import { MALAYSIA_DESTINATION_LABEL, type MalaysiaDestination } from '@/lib/limousineTrip';
import { additionalItemsSummary, MAX_CHILD_SEATS, noAdditionalItems, type AdditionalItems } from '@/lib/limousineTrip';
import { formatJobCard, formatJobDate, jobTypeSummaryOf, parseLimousineNotes, pickupTimeOf, SERVICE_TYPE_LABEL, serviceTypeOf, tripLinesOf, type LocationType, type ServiceType } from '@/lib/limousineTrip';
import { type CustomerAccount } from './_components/CustomerAccountField';
import NewJobAccountFields, { type NewJobAccountInitial } from './_components/NewJobAccountFields';
import RouteItinerary from './_components/RouteItinerary';
import NewJobCostSummary from './_components/NewJobCostSummary';
import SubconQuotes from './_components/SubconQuotes';
import JobAttachmentsField, { uploadJobDocument } from './_components/JobAttachmentsField';
import { FarmOutJobCharges } from './_components/JobSubconCost';
import { useMasterCreditAvailability, useNewJobCosts } from './_components/useNewJobCosts';
import { assignmentStatusOf, buildNewJob, emptyNewJobAccount, emptyNewJobRoute, newJobFromSaved, type NewJobAccount, type NewJobExtras, type NewJobRoute } from './_lib/newJob';
import { centsToAmount, type FareResult } from '@/lib/limousineRates';
import { companyOfCustomerName, filterJobRows, normalizeJobId, type JobRow } from './_lib/jobList';
import JobListControls, { DEFAULT_JOB_LIST_FILTERS, type JobListFilters } from './_components/JobListControls';
import AnalyticsTab from './_components/AnalyticsTab';
import RepeatJobsTab from './_components/RepeatJobsTab';
import CalendarTab from './_components/CalendarTab';

const STATUS_TONE: Record<LimousineJobStatus, 'warning' | 'info' | 'success'> = { UNASSIGNED: 'warning', ASSIGNED: 'info', COMPLETED: 'success' };

interface Booking { id: string; assetnum: string; customer_name: string; customer_code: string; start_date: string; end_date: string; status: string; notes: string | null; created_at: string; }
interface BookingResponse { success: boolean; data: Booking[]; }
interface AccountPersonInCharge { prefix: string; first_name: string; last_name: string; email: string; phone: string; }
interface LimousineAccount extends CustomerAccount {
  account_code: string | null;
  email: string;
  phone: string;
  street: string;
  zip: string;
  contacts: AccountPersonInCharge[];
  address: string;
  postal_code: string;
  cellular_phone: string;
  persons_in_charge: AccountPersonInCharge[];
}
interface AccountListResponse { success: boolean; data: LimousineAccount[]; }
type LimousineTab = 'accounts' | 'new-job' | 'edit-job' | 'existing' | 'repeat-jobs'
  | 'chauffeur-new' | 'chauffeur-edit' | 'chauffeur-existing' | 'rates' | 'subcon-rates' | 'rate-log' | 'account-master-rates' | 'analytics' | 'calendar';
type TabGroup = 'accounts' | 'jobs' | 'chauffeur' | 'rates' | 'analytics' | 'calendar';
const TAB_GROUP: Record<LimousineTab, TabGroup> = {
  accounts: 'accounts', 'account-master-rates': 'accounts',
  'new-job': 'jobs', 'edit-job': 'jobs', existing: 'jobs', 'repeat-jobs': 'jobs',
  'chauffeur-new': 'chauffeur', 'chauffeur-edit': 'chauffeur', 'chauffeur-existing': 'chauffeur',
  rates: 'rates', 'subcon-rates': 'rates', 'rate-log': 'rates',
  analytics: 'analytics',
  calendar: 'calendar',
};


// pickupTime / dropoffTime are HHMM digits as typed.
// malaysiaDisposal / malaysiaDestination are Disposal-only.
const emptyJob = { serviceType: '' as ServiceType | '', pickupDate: '', pickupTime: '', dropoffDate: '', dropoffTime: '', malaysiaDisposal: false, malaysiaDestination: '' as MalaysiaDestination | '', items: { ...noAdditionalItems } as AdditionalItems, peakEvent: false, guestName: '', guestPhone: '', notes: '' };

/** Limousine jobs (they carry trip lines) can have their details edited while
 *  PENDING, and once Completed too (they stay Completed); Unassign / Delete are
 *  for jobs not yet Completed. */
function isEditableJob(item: { status: string; notes: string | null }, status: LimousineJobStatus): boolean {
  const stored = item.status.toUpperCase();
  return (stored === 'PENDING' || (stored === 'COMPLETED' && status === 'COMPLETED')) && tripLinesOf(item.notes).length > 0;
}

/** A stored job's facts for the fare calculation in Edit Charges. */
function fareFactsOf(item: { notes: string | null; start_date: string; end_date: string; customer_code: string }): JobFareFacts {
  const p = parseLimousineNotes(item.notes);
  if (!p.serviceType) return null;
  return {
    serviceType: p.serviceType, accountId: item.customer_code, pickupDate: String(item.start_date).slice(0, 10), pickupTime: p.pickupTime,
    dropoffDate: p.serviceType === 'DISPOSAL' ? String(item.end_date).slice(0, 10) : null, dropoffTime: p.serviceType === 'DISPOSAL' ? p.dropoffTime : null,
    pickups: p.pickups, dropoffs: p.dropoffs, vehicleType: p.vehicleType,
    malaysiaDestination: p.serviceType === 'DISPOSAL' ? p.malaysiaDestination : null,
    items: p.items,
    peakEvent: p.peakEvent,
  };
}

/** The saved end date for a Disposal or a timed Transfer. */
function dropoffDateOf(item: { notes: string | null; end_date: string }): string | null {
  const serviceType = serviceTypeOf(item.notes);
  return (serviceType === 'Disposal' || (serviceType === 'Transfer' && dropoffTimeOf(item.notes)))
    ? String(item.end_date).slice(0, 10)
    : null;
}

/** "Start 12,345 · End 12,410 (65)" — whichever readings were recorded. */
function mileageSummary(start: number | null, end: number | null): string {
  const n = (v: number) => v.toLocaleString('en-SG');
  return [start != null && `Start ${n(start)}`, end != null && `End ${n(end)}`].filter(Boolean).join(' · ')
    + (start != null && end != null ? ` (${n(end - start)})` : '');
}

/** Ticks every `ms` so time-derived statuses flip on screen in real time. */
function useNow(ms: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export default function LimousinePage() {
  const queryClient = useQueryClient();
  const now = useNow(30_000);
  const [accountNameFilter, setAccountNameFilter] = useState('');
  const [expandedAccountId, setExpandedAccountId] = useState<string | null>(null);
  // The chauffeur job open in Edit Details — kept while switching tabs, as on Limousine.
  const [editingChauffeur, setEditingChauffeur] = useState<ChauffeurJob | null>(null);
  // Edits opened from the Calendar go back there (Back / Save on Chauffeur).
  const [editFromCalendar, setEditFromCalendar] = useState(false);
  const [chauffeurFromCalendar, setChauffeurFromCalendar] = useState(false);
  const [chauffeurListMessage, setChauffeurListMessage] = useState('');
  // A chauffeur job whose details open (from the header Job ID search).
  const [chauffeurFocus, setChauffeurFocus] = useState<{ id: string } | null>(null);
  const [job, setJob] = useState(emptyJob);
  const [customerMessage, setCustomerMessage] = useState('');
  // Opens on Limousine → Jobs (the first section).
  const [activeTab, setActiveTabState] = useState<LimousineTab>('existing');
  // Last sub-tab per group — clicking Jobs / Rates / Accounts returns there.
  const [lastTabByGroup, setLastTabByGroup] = useState<Record<TabGroup, LimousineTab>>({ jobs: 'existing', chauffeur: 'chauffeur-existing', rates: 'rates', accounts: 'accounts', analytics: 'analytics', calendar: 'calendar' });
  function setActiveTab(tab: LimousineTab) {
    setLastTabByGroup((prev) => ({ ...prev, [TAB_GROUP[tab]]: tab }));
    setActiveTabState(tab);
  }
  // Job card of the most recently created job (null until one is created).
  const [jobCard, setJobCard] = useState<string | null>(null);
  const [showJobCard, setShowJobCard] = useState(false);
  const [jobCardCopied, setJobCardCopied] = useState(false);
  // Set while the job form is editing an existing job (its id + fixed code).
  // `completed`: a Completed job opened for edit — it stays Completed (no Unassign / Delete).
  const [editingJob, setEditingJob] = useState<{ id: string; jobCode: string | null; hasJobType: boolean; completed: boolean } | null>(null);
  const [jobsMessage, setJobsMessage] = useState('');
  // Time range · Status · Company · Job ID · Sort by — kept apart for each list.
  const [existingFilters, setExistingFilters] = useState<JobListFilters>(DEFAULT_JOB_LIST_FILTERS);
  const [chauffeurExistingFilters, setChauffeurExistingFilters] = useState<JobListFilters>(DEFAULT_JOB_LIST_FILTERS);
  // Existing-job row whose Edit Charges panel is open (one at a time).
  const [chargesJobId, setChargesJobId] = useState<string | null>(null);
  // Existing-job rows opened with the ▾ toggle.
  const [expandedJobs, setExpandedJobs] = useState<ReadonlySet<string>>(() => new Set());

  // Chauffeur jobs for the header search and the Unassigned alert (the Chauffeur list shares this query).
  const chauffeurJobsQuery = useQuery({ queryKey: CHAUFFEUR_JOBS_QUERY_KEY, queryFn: fetchChauffeurJobs, refetchInterval: 60_000 });
  const bookingsQuery = useQuery<BookingResponse>({
    queryKey: ['limousine-jobs'],
    // Picks up the server sweep's stored completions (and other users' edits).
    refetchInterval: 60_000,
    queryFn: async () => {
      const response = await fetch('/api/bookings');
      if (!response.ok) throw new Error('Unable to load jobs');
      return response.json();
    },
  });

  // Rates sub-tab names (renamable; defaults until the names table exists).
  const rateTabsQuery = useQuery<{ data: { key: RateTabKey; label: string }[] }>({
    queryKey: RATE_TABS_QUERY_KEY,
    queryFn: async () => {
      const response = await fetch('/api/limousine/rate-tabs');
      if (!response.ok) throw new Error('Unable to load rate tabs');
      return response.json();
    },
  });
  const rateTabLabel = (key: RateTabKey) =>
    rateTabsQuery.data?.data.find((t) => t.key === key)?.label ?? RATE_TABS.find((t) => t.key === key)!.defaultLabel;

  const accountsQuery = useQuery<AccountListResponse>({
    queryKey: ['limousine-accounts'],
    queryFn: async () => {
      const response = await fetch('/api/limousine/accounts');
      if (!response.ok) throw new Error('Unable to load existing accounts');
      return response.json();
    },
  });

  // Edit Details → Save changes: the same panels and mapping as Create job.
  const createJob = useMutation({
    mutationFn: async () => {
      if (!editingJob) throw new Error('No job is being edited');
      if (!newJob.ok) throw new Error(newJob.errors[0]);
      const response = await fetch(`/api/bookings/${editingJob.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(newJob.body),
      });
      const saved = await response.json().catch(() => ({})) as { success?: boolean; error?: string; data?: { jobCode?: string | null } };
      if (!response.ok || saved.success === false) throw new Error(saved.error || 'Unable to update job');
      // Keep the subcon cost in step with the job: re-priced while Farm-Out, cleared otherwise.
      // Customer charges are left as saved — Edit Charges flags them and offers Recalculate.
      const subcon = newJobAccount.subcon;
      const cost = newJobCosts.subconCost;
      try {
        const res = newJobFarmOut
          ? subcon?.id && cost?.ok
            ? await fetch(`/api/bookings/${editingJob.id}/subcon-cost`, {
              method: 'PUT', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ subconId: subcon.id, subconName: subcon.name, lines: cost.lines.map((l) => ({ chargeType: l.chargeType, description: l.description, amount: centsToAmount(l.cents) })) }),
            })
            : null
          : await fetch(`/api/bookings/${editingJob.id}/subcon-cost`, { method: 'DELETE' });
        if (res && !res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Unable to save subcon cost');
      } catch (error) {
        console.error('[limousine edit job] subcon cost update failed:', error);
      }
      const jobCode = saved.data?.jobCode ?? editingJob.jobCode;
      const f = newJob.fare;
      const dropoffTime = typeof newJob.body.dropoffTime === 'string' ? newJob.body.dropoffTime : null;
      return jobCode && f.pickupTime
        ? formatJobCard({
          vehicleType: f.vehicleType, serviceType: f.serviceType, pickupDate: f.pickupDate, pickupTime: f.pickupTime,
          dropoffDate: f.serviceType === 'DISPOSAL' ? f.dropoffDate : dropoffTime ? transferDropoffDate(f.pickupDate, f.pickupTime, dropoffTime) : null,
          dropoffTime, pickups: f.pickups, dropoffs: f.dropoffs,
          guestName: String(newJob.body.guestName ?? ''), guestPhone: String(newJob.body.guestPhone ?? ''), notes: String(newJob.body.notes ?? ''),
          malaysiaDestination: f.malaysiaDestination ?? undefined, items: f.items ?? noAdditionalItems, peakEvent: Boolean(f.peakEvent), jobCode,
        })
        : null;
    },
    onSuccess: (card) => {
      queryClient.invalidateQueries({ queryKey: ['limousine-jobs'] });
      queryClient.invalidateQueries({ queryKey: ['limousine-analytics'] });
      setJobCard(card); setShowJobCard(false); setJobCardCopied(false);
      // Editing keeps the saved values on screen; a new job clears the form.
      if (editingJob) {
        const status = assignmentStatusOf(newJobAccount);
        queryClient.invalidateQueries({ queryKey: ['limousine-job-subcon-cost', editingJob.id] });
        setEditingJob({ ...editingJob, hasJobType: true });
        setCustomerMessage(editingJob.completed ? 'Job updated — still Completed.' : status === 'Unassigned' ? 'Job updated — Unassigned until every Assignment field is filled.' : `Job updated — ${status}.`);
        return;
      }
      resetJobForm();
      setCustomerMessage('Job created successfully.');
    },
  });

  // New Job (Account · Assignment · Route panels): the drafts the panels report,
  // the booking they build, and its live price + subcon cost.
  const [newJobAccount, setNewJobAccount] = useState<NewJobAccount>(emptyNewJobAccount);
  const [newJobRoute, setNewJobRoute] = useState<NewJobRoute>(emptyNewJobRoute);
  const [newJobFormKey, setNewJobFormKey] = useState(0);
  // New job: picked files, uploaded by Create job once the job exists.
  const [newJobFiles, setNewJobFiles] = useState<File[]>([]);
  // Edit Details: the saved job, as the panels' starting values.
  const [editInitial, setEditInitial] = useState<{ account: NewJobAccountInitial; route: NewJobRoute; extras: NewJobExtras } | null>(null);
  const newJobItems = job.items ?? noAdditionalItems;
  const draftNewJob = buildNewJob(newJobAccount, newJobRoute, newJobItems, editingJob ? editInitial?.extras : undefined);
  const newJobFarmOut = newJobAccount.assignmentType === 'FARM_OUT';
  // New Transfer job only: pay its base fare with one of the Master contract's Limousine credits.
  const [claimCredit, setClaimCredit] = useState(false);
  const creditClaimable = !editingJob && newJobRoute.serviceType === 'Transfer';
  const newJobCosts = useNewJobCosts(draftNewJob.ok ? draftNewJob.fare : null, newJobFarmOut ? newJobAccount.subcon?.id || null : null, { compareSubcons: newJobFarmOut, claimCredit: claimCredit && creditClaimable });
  const claimingCredit = claimCredit && creditClaimable && newJobCosts.masterContractApplies && newJobCosts.creditsLeft > 0;
  // The claim switch shows once Transfer + an account are picked: credits are checked from the account and the first PU Date alone.
  const creditPickupDate = newJobRoute.steps.find((step) => step.type !== 'Wait')?.pickupDate ?? '';
  const creditAvailability = useMasterCreditAvailability(newJobAccount.account?.id, creditPickupDate, creditClaimable);
  const creditsAvailable = creditAvailability.state === 'ready' && creditAvailability.creditsLeft > 0;
  const claimSwitchOn = claimCredit && creditClaimable && creditsAvailable;
  // A Master contract's rates are final: a discount typed earlier is not saved with the job.
  const newJob = newJobCosts.masterContractApplies && newJobItems.discountPercent
    ? buildNewJob(newJobAccount, newJobRoute, { ...newJobItems, discountPercent: 0 }, editingJob ? editInitial?.extras : undefined)
    : draftNewJob;

  const createNewJob = useMutation({
    mutationFn: async () => {
      if (!newJob.ok) throw new Error(newJob.errors[0]);
      const response = await fetch('/api/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(claimingCredit ? { ...newJob.body, claimMasterCredit: true } : newJob.body) });
      const created = await response.json().catch(() => ({})) as { success?: boolean; error?: string; data?: { id: string; jobCode: string | null } };
      if (!response.ok || !created.data) throw new Error(created.error || 'Unable to create job');
      const { id, jobCode } = created.data;
      // The job exists now — a failed cost save is reported, not thrown, so it isn't created twice.
      const warnings: string[] = [];
      // A Discount line is negative cents in the calculation, stored as a positive amount.
      const linesOf = (result: FareResult | null) => (result?.ok
        ? result.lines.map((l) => ({ chargeType: l.chargeType, description: l.description, amount: centsToAmount(Math.abs(l.cents)) }))
        : null);
      const put = async (url: string, body: unknown, what: string) => {
        try {
          const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json.success) throw new Error(json.error || `Unable to save ${what}`);
        } catch (error) {
          console.error(`[limousine new job] saving ${what} failed:`, error);
          warnings.push(`${what} not saved (${error instanceof Error ? error.message : 'error'})`);
        }
      };
      const chargeLines = linesOf(newJobCosts.charges);
      if (chargeLines) await put(`/api/bookings/${id}/charges`, { lines: chargeLines }, 'charges');
      else warnings.push('charges not priced — set them in Edit Charges');
      const subcon = newJobAccount.subcon;
      if (newJobFarmOut && subcon?.id) {
        const costLines = linesOf(newJobCosts.subconCost);
        if (costLines) await put(`/api/bookings/${id}/subcon-cost`, { subconId: subcon.id, subconName: subcon.name, lines: costLines }, 'subcon cost');
        else warnings.push('subcon cost not priced');
      }
      const failedFiles: string[] = [];
      for (const file of newJobFiles) {
        try {
          await uploadJobDocument(id, file);
        } catch (error) {
          console.error('[limousine new job] attachment upload failed:', error);
          failedFiles.push(file.name);
        }
      }
      if (failedFiles.length) warnings.push(`${failedFiles.join(', ')} not attached — attach again in Edit Details`);
      return { jobCode, warnings };
    },
    onSuccess: ({ jobCode, warnings }) => {
      queryClient.invalidateQueries({ queryKey: ['limousine-jobs'] });
      queryClient.invalidateQueries({ queryKey: ['limousine-analytics'] });
      // A claimed credit changes the contract's balance (New Job and Master Contracts).
      queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rates-effective'] });
      queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rate-period'] });
      resetJobForm();
      setJobsMessage(`Job ${jobCode ? `#${jobCode} ` : ''}created${warnings.length ? ` — ${warnings.join('; ')}.` : '.'}`);
      setActiveTab('existing');
    },
  });

  const deleteJob = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/bookings/${id}`, { method: 'DELETE' });
      if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(error.error || 'Unable to delete job'); }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['limousine-jobs'] });
      queryClient.invalidateQueries({ queryKey: ['limousine-analytics'] });
      const code = editingJob?.jobCode;
      stopEditingJob();
      setJobsMessage(code ? `Job #${code} deleted.` : 'Job deleted.');
      setActiveTab('existing');
    },
  });

  /** Unassign: the server clears the stored Job type; the form's Job type
   *  follows. Other unsaved edits in the form are left untouched. */
  const unassignJob = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/bookings/${id}/unassign`, { method: 'POST' });
      if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(error.error || 'Unable to unassign job'); }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['limousine-jobs'] });
      queryClient.invalidateQueries({ queryKey: ['limousine-analytics'] });
      setEditInitial((prev) => (prev ? {
        ...prev,
        account: {
          account: prev.account.account,
          fields: {
            bookedBy: newJobAccount.bookedBy, passenger: newJobAccount.passenger, poClientRef: newJobAccount.poClientRef,
            assignmentType: newJobAccount.assignmentType, driver: '', car: '', startMileage: '', endMileage: '', subconName: '', vehicleType: '',
          },
        },
        route: newJobRoute,
      } : prev));
      setNewJobFormKey((k) => k + 1);
      queryClient.invalidateQueries({ queryKey: ['limousine-job-subcon-cost'] });
      setEditingJob((prev) => (prev ? { ...prev, hasJobType: false } : prev));
      setCustomerMessage('Job unassigned — Job type cleared.');
    },
  });

  /** Blank Account / Assignment / Route panels (and Pre-Job Charges). */
  function resetJobForm() {
    setJob(emptyJob); setNewJobAccount(emptyNewJobAccount()); setNewJobRoute(emptyNewJobRoute()); setEditInitial(null); setNewJobFiles([]); setClaimCredit(false); setNewJobFormKey((k) => k + 1);
  }

  function stopEditingJob() {
    setEditingJob(null); resetJobForm(); setJobCard(null); setShowJobCard(false); setCustomerMessage(''); createJob.reset(); deleteJob.reset(); unassignJob.reset();
  }

  /** Open a stored job in the job form, every field prefilled from what was saved. */
  function startEditJob(item: Booking, { fromCalendar = false } = {}) {
    setEditFromCalendar(fromCalendar);
    const p = parseLimousineNotes(item.notes);
    const pickupDate = String(item.start_date).slice(0, 10);
    const stored = accountsQuery.data?.data.find((a) => a.id === item.customer_code);
    setJob({ serviceType: p.serviceType ?? '', pickupDate, pickupTime: p.pickupTime?.replace(':', '') ?? '', dropoffDate: dropoffDateOf(item) ?? '', dropoffTime: p.dropoffTime?.replace(':', '') ?? '', malaysiaDisposal: Boolean(p.malaysiaDestination), malaysiaDestination: p.malaysiaDestination ?? '', items: p.items, peakEvent: p.peakEvent, guestName: p.guestName, guestPhone: p.guestPhone, notes: p.notes });
    // The account is re-linked by id; if it is gone the CCE picks one again.
    setEditingJob({ id: item.id, jobCode: p.jobCode, hasJobType: Boolean(p.jobType), completed: statusOf(item) === 'COMPLETED' });
    const saved = newJobFromSaved(p, pickupDate, dropoffDateOf(item));
    setEditInitial({ account: { account: (stored ?? null) as NewJobAccountInitial['account'], fields: saved.account }, route: saved.route, extras: saved.extras });
    setNewJobFormKey((k) => k + 1);
    setJobCard(p.jobCode && p.serviceType && p.pickupTime ? formatJobCard({ vehicleType: p.vehicleType, serviceType: p.serviceType, pickupDate, pickupTime: p.pickupTime, dropoffDate: dropoffDateOf(item), dropoffTime: p.dropoffTime, pickups: p.pickups, dropoffs: p.dropoffs, guestName: p.guestName, guestPhone: p.guestPhone, notes: p.notes, malaysiaDestination: p.malaysiaDestination, items: p.items, peakEvent: p.peakEvent, jobCode: p.jobCode }) : null);
    setShowJobCard(false); setJobCardCopied(false); setCustomerMessage(stored ? '' : 'The saved account was not found — select the customer again.');
    createJob.reset(); deleteJob.reset(); setJobsMessage('');
    setActiveTab('edit-job');
  }

  async function copyJobCard() {
    if (!jobCard) return;
    try {
      await navigator.clipboard.writeText(jobCard);
      setJobCardCopied(true);
    } catch (error) {
      console.error('[limousine] copy job card failed:', error);
    }
  }

  const jobs = bookingsQuery.data?.data ?? [];
  const jobIdPreview = (() => {
    if (bookingsQuery.isError) {
      return { value: 'Unavailable', hint: 'The server will assign the ID when the job is created.' };
    }
    if (bookingsQuery.isLoading || !bookingsQuery.data) {
      return { value: 'Loading…', hint: 'Loading the next available ID.' };
    }
    try {
      const existingIds = jobs.flatMap((item) => {
        const code = jobCodeOf(item.notes);
        return code ? [code] : [];
      });
      return {
        value: nextLimousineJobId(limousineJobIdDatePrefix(now), existingIds),
        hint: 'Next available ID preview; the assigned ID is confirmed when the job is created.',
      };
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'Daily limousine job ID limit reached (999)') throw error;
      return { value: '—', hint: 'Daily ID limit reached (999 jobs).' };
    }
  })();
  /** Live status — an Assigned job reads Completed 24h after its saved dropoff (or pickup if no end time). */
  const statusOf = (item: Booking) => limousineJobStatus(item.status, item.notes, String(item.start_date).slice(0, 10), now, dropoffDateOf(item));
  const accountNameQuery = accountNameFilter.trim().toLocaleLowerCase();
  const visibleAccounts = (accountsQuery.data?.data ?? []).filter((item) =>
    item.company_name.toLocaleLowerCase().includes(accountNameQuery),
  );
  /** Additional items: booster / baby seats (counts) and an outside-city-area
   *  pickup/dropoff (Yes / No) — priced from Rates → General rates → Additional charges. */
  function renderAdditionalItems() {
    const setItems = (patch: Partial<AdditionalItems>) => setJob({ ...job, items: { ...(job.items ?? noAdditionalItems), ...patch } });
    const items = job.items ?? noAdditionalItems;
    const seats = (key: 'boosterSeats' | 'babySeats', label: string) => (
      <Input id={`lj-${key}`} className="w-40" label={label} type="number" inputMode="numeric" min={0} max={MAX_CHILD_SEATS} step={1}
        value={String(items[key])}
        onChange={(e) => setItems({ [key]: Math.max(0, Math.min(MAX_CHILD_SEATS, Math.floor(Number(e.target.value) || 0))) })} />
    );
    return (
      <section aria-labelledby="lj-pre-job-charges-heading" className="grid grid-cols-1 items-center gap-3 rounded-lg border border-[var(--color-warm-border)] p-3 sm:grid-cols-4">
        <h3 id="lj-pre-job-charges-heading" className="mb-1 text-xs !text-xs font-semibold text-charcoal sm:col-span-4">Pre-Job Charges</h3>
        {seats('boosterSeats', 'Booster seat')}
        {seats('babySeats', 'Baby seat')}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span id="lj-outside-city" className="label-th">Outside city area</span>
          <div role="radiogroup" aria-labelledby="lj-outside-city" aria-describedby="lj-outside-city-description" className="inline-flex h-9 w-fit shrink-0 overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
            {[true, false].map((opt, i) => (
              <button key={String(opt)} type="button" role="radio" aria-checked={items.outsideCity === opt} onClick={() => setItems({ outsideCity: opt })}
                className={`interactive inline-flex items-center px-4 text-sm font-semibold ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${items.outsideCity === opt ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-50'}`}>
                {opt ? 'Yes' : 'No'}
              </button>
            ))}
          </div>
        </div>
        {/* Customer discount — off the customer charge only; the subcon cost is unchanged. */}
        {newJobCosts.masterContractApplies ? (
          <div className="grid gap-1">
            <Input id="lj-discount" className="w-40" label="Discount (%)" value="0" disabled aria-describedby="lj-discount-note" />
            <p id="lj-discount-note" className="text-xs text-neutral-500">Master Contract in Play</p>
          </div>
        ) : (
          <Input id="lj-discount" className="w-40" label="Discount (%)" type="number" inputMode="decimal" min={0} max={100} step={0.01}
            placeholder="0" value={items.discountPercent ? String(items.discountPercent) : ''}
            onChange={(e) => {
              const n = Number(e.target.value);
              setItems({ discountPercent: Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n)) * 100) / 100 : 0 });
            }} />
        )}
        <p id="lj-outside-city-description" className="text-xs text-neutral-500 sm:col-span-4">Outside city area: Woodlands, Jurong Island, Shipyards, Tuas, Airbase and Naval Base.</p>
        {creditClaimable && newJobAccount.account && (
          <div className="flex flex-wrap items-center gap-3 border-t border-[var(--color-warm-border)] pt-3 sm:col-span-4">
            <button type="button" role="switch" aria-checked={claimSwitchOn} aria-labelledby="lj-claim-credit-label" aria-describedby="lj-claim-credit-note"
              disabled={!creditsAvailable} onClick={() => setClaimCredit((v) => !v)}
              className={`interactive relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${claimSwitchOn ? 'border-[var(--color-primary)] bg-[var(--color-primary)]' : 'border-[var(--color-warm-border)] bg-neutral-200'}`}>
              <span aria-hidden="true" className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${claimSwitchOn ? 'translate-x-5' : 'translate-x-0.5'}`} />
            </button>
            <span id="lj-claim-credit-label" className="text-sm font-semibold text-charcoal">Claim from Limousine credit</span>
            <span id="lj-claim-credit-note" role="status" className={`text-xs ${creditAvailability.state === 'error' ? 'text-[var(--color-danger)]' : 'text-neutral-500'}`}>
              {creditAvailability.state === 'no-date' ? 'Set the PU Date (Route Information) to check this account’s Limousine credits.'
                : creditAvailability.state === 'loading' ? 'Checking the Master contract…'
                : creditAvailability.state === 'error' ? creditAvailability.message
                : creditAvailability.state === 'no-contract' ? `No Master contract for this account on ${formatJobDate(creditPickupDate)} — no Limousine credits.`
                : creditAvailability.creditsLeft <= 0 ? 'No Limousine credits left on the Master contract.'
                : `${creditAvailability.creditsLeft} Credit${creditAvailability.creditsLeft === 1 ? '' : 's'} left`}
            </span>
          </div>
        )}
      </section>
    );
  }


  const tabGroups:{ id: TabGroup; label: string; tabs: { id: LimousineTab; label: string }[]; add?: { id: LimousineTab; label: string } }[] = [
    { id: 'jobs', label: 'Limousine', add: { id: 'new-job', label: 'Add Job' }, tabs: [
      ...(editingJob ? [{ id: 'edit-job' as const, label: editingJob.jobCode ? `Edit job #${editingJob.jobCode}` : 'Edit job' }] : []),
      { id: 'existing', label: 'Jobs' },
      { id: 'repeat-jobs', label: 'Repeat Jobs' },
    ] },
    // Chauffeur jobs — same layout as Limousine; the job fields are still to be built.
    { id: 'chauffeur', label: 'Chauffeur', add: { id: 'chauffeur-new', label: 'Add Chauffeur Job' }, tabs: [
      ...(editingChauffeur ? [{ id: 'chauffeur-edit' as const, label: `Edit job #${editingChauffeur.jobCode}` }] : []),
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
    { id: 'analytics', label: 'Analytics', tabs: [
      { id: 'analytics', label: 'Analytics' },
    ] },
    { id: 'calendar', label: 'Calendar', tabs: [
      { id: 'calendar', label: 'Calendar' },
    ] },
  ];
  const activeGroup = TAB_GROUP[activeTab];

  // Header searches — Company (every job under an account) and Job ID (one job's details).
  const accountById = new Map((accountsQuery.data?.data ?? []).map((a) => [a.id, a]));
  type SearchJob = { kind: 'limousine' | 'chauffeur'; id: string; jobCode: string; company: string; date: string; statusLabel: string; start: Date | null; unassigned: boolean };
  const searchJobs: SearchJob[] = [
    ...jobs.flatMap((item) => {
      const jobCode = jobCodeOf(item.notes);
      return jobCode ? [{
        kind: 'limousine' as const, id: item.id, jobCode,
        company: accountById.get(item.customer_code)?.account_code || companyOfCustomerName(item.customer_name),
        date: String(item.start_date).slice(0, 10), statusLabel: LIMOUSINE_STATUS_LABEL[statusOf(item)],
        start: pickupInstant(String(item.start_date).slice(0, 10), pickupTimeOf(item.notes) ?? ''), unassigned: statusOf(item) === 'UNASSIGNED',
      }] : [];
    }),
    ...(chauffeurJobsQuery.data?.data ?? []).map((j) => ({
      kind: 'chauffeur' as const, id: j.id, jobCode: j.jobCode,
      company: accountById.get(j.accountId)?.account_code || companyOfCustomerName(j.accountName),
      date: j.jobDate, statusLabel: CHAUFFEUR_STATUS_LABEL[chauffeurJobStatus(j, now)],
      start: pickupInstant(j.jobDate, j.startTime), unassigned: chauffeurJobStatus(j, now) === 'UNASSIGNED',
    })),
  ];
  const searchJobKey = (j: SearchJob) => `${j.kind}:${j.id}`;
  const jobIdOptions = (text: string): HeaderSearchOption[] => {
    const q = normalizeJobId(text);
    return q ? searchJobs.filter((j) => j.jobCode.toLowerCase().includes(q)).map((j) => ({
      key: searchJobKey(j), primary: `#${j.jobCode}`, secondary: `${j.company} · ${formatJobDate(j.date)}`,
      meta: `${j.kind === 'limousine' ? 'Limousine' : 'Chauffeur'} · ${j.statusLabel}`,
    })) : [];
  };
  const companyOptions = (text: string): HeaderSearchOption[] => {
    const q = text.toLocaleLowerCase();
    return (accountsQuery.data?.data ?? [])
      .filter((a) => (a.account_code ?? '').toLocaleLowerCase().includes(q) || a.company_name.toLocaleLowerCase().includes(q))
      .map((a) => ({ key: a.id, primary: a.account_code || a.company_name, secondary: a.account_code ? a.company_name : null }));
  };

  /** Company search → Limousine Jobs, listing every job under that account (other filters cleared, the sort kept).
   *  The Chauffeur Jobs list is narrowed to the same account. */
  function showCompanyJobs(text: string, option: HeaderSearchOption | null) {
    const company = option?.primary ?? text;
    const narrow = (prev: JobListFilters): JobListFilters => ({ ...DEFAULT_JOB_LIST_FILTERS, sort: prev.sort, company });
    setExistingFilters(narrow);
    setChauffeurExistingFilters(narrow);
    setActiveTab('existing');
  }

  /** Job ID search → that one job in its Jobs list, with its details open. */
  function showJobById(text: string, option: HeaderSearchOption | null): string | void {
    const q = normalizeJobId(text);
    const matches = searchJobs.filter((j) => j.jobCode.toLowerCase().includes(q));
    const job = (option && searchJobs.find((j) => searchJobKey(j) === option.key))
      ?? searchJobs.find((j) => j.jobCode.toLowerCase() === q)
      ?? (matches.length === 1 ? matches[0] : undefined);
    if (!job) return matches.length ? `${matches.length} jobs match — pick one from the list.` : `No job #${text.replace(/^#/, '').trim()}.`;
    openJob(job);
  }

  /** One job in its Jobs list (narrowed to it, other filters cleared, the sort kept), with its details open. */
  function openJob(job: Pick<SearchJob, 'kind' | 'id' | 'jobCode'>) {
    const narrow = (prev: JobListFilters): JobListFilters => ({ ...DEFAULT_JOB_LIST_FILTERS, sort: prev.sort, jobId: job.jobCode });
    if (job.kind === 'limousine') {
      setExistingFilters(narrow);
      setExpandedJobs((prev) => new Set(prev).add(job.id));
      setActiveTab('existing');
    } else {
      setChauffeurExistingFilters(narrow);
      setChauffeurFocus({ id: job.id });
      setActiveTab('chauffeur-existing');
    }
  }
  const activeGroupDef = tabGroups.find((g) => g.id === activeGroup)!;
  const groupTabs = [...(activeGroupDef.add && activeTab === activeGroupDef.add.id ? [activeGroupDef.add] : []), ...activeGroupDef.tabs];

  function selectTab(tab: LimousineTab) {
    if (tab === 'new-job' && editingJob) stopEditingJob();
    setActiveTab(tab);
  }

  function selectGroup(group: TabGroup) {
    // An edit-job tab that has since closed falls back to Jobs.
    const last = lastTabByGroup[group];
    setActiveTab(last === 'edit-job' && !editingJob ? 'existing' : last === 'chauffeur-edit' && !editingChauffeur ? 'chauffeur-existing' : last);
  }

  /** Jobs, open and Completed together — one line each (company · date · time), searched, filtered and sorted. */
  function renderJobList(items: Booking[], filters: JobListFilters) {
    if (bookingsQuery.isLoading) return <p className="px-5 py-8 text-sm text-neutral-500">Loading jobs...</p>;
    if (bookingsQuery.isError) return <EmptyState bare tone="error" title="Could not load jobs" description="The jobs service is unavailable." />;
    if (items.length === 0) return <EmptyState bare title="No limousine jobs yet" description="New jobs will appear here after they are created." />;
    const accountOf = new Map((accountsQuery.data?.data ?? []).map((a) => [a.id, a]));
    const byId = new Map(items.map((item) => [item.id, item]));
    const rows: JobRow[] = items.map((item) => ({
      id: item.id,
      jobCode: jobCodeOf(item.notes),
      company: accountOf.get(item.customer_code)?.account_code || companyOfCustomerName(item.customer_name),
      companyName: accountOf.get(item.customer_code)?.company_name ?? companyOfCustomerName(item.customer_name),
      date: String(item.start_date).slice(0, 10),
      time: pickupTimeOf(item.notes),
      dropoffTime: dropoffTimeOf(item.notes),
      dropoffDate: dropoffDateOf(item),
      createdAt: String(item.created_at ?? ''),
      assigned: statusOf(item) !== 'UNASSIGNED',
      farmOut: parseLimousineNotes(item.notes).jobType === 'OUTSOURCE',
      completed: statusOf(item) === 'COMPLETED',
    }));
    const shown = filterJobRows(rows, filters, now);
    if (shown.length === 0) return <EmptyState bare title="No matching jobs" description="Try a different time range, status, company or job ID." />;
    return <ul className="divide-y divide-neutral-100">{shown.map((r) => { const item = byId.get(r.id)!; const open = expandedJobs.has(r.id); const detailsId = `lj-job-details-${r.id}`; const chargesOpen = chargesJobId === r.id; const chargesId = `lj-job-charges-${r.id}`; return (
      <li key={r.id} className="px-5 py-2.5">
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 truncate text-sm"><span className="font-semibold text-charcoal">{r.company}</span><span className="text-neutral-500">{r.jobCode ? ` · #${r.jobCode}` : ''} · {formatJobDate(r.date)}{r.time ? ` · ${formatTimeRange(r.time, r.dropoffTime, { pickupDate: r.date, dropoffDate: r.dropoffDate })}` : ''}</span></p>
          {(() => {
            const s = statusOf(item);
            // Assigned splits into in-house and Farm-Out, each with its own fill.
            const farmOut = s === 'ASSIGNED' && parseLimousineNotes(item.notes).jobType === 'OUTSOURCE';
            const fill = s === 'COMPLETED' ? 'limousine-status-completed' : s !== 'ASSIGNED' ? undefined : farmOut ? 'limousine-status-farm-out' : 'limousine-status-assigned';
            return <StatusBadge status={farmOut ? 'Farm-Out Assigned' : LIMOUSINE_STATUS_LABEL[s]} tone={STATUS_TONE[s]} size="sm" className={fill} />;
          })()}
          {isEditableJob(item, statusOf(item)) &&<Button type="button" variant="outline" size="sm" onClick={() => startEditJob(item)}>Edit Details</Button>}
          {tripLinesOf(item.notes).length > 0 && <Button type="button" variant={chargesOpen ? 'primary' : 'outline'} size="sm" aria-expanded={chargesOpen} aria-controls={chargesId} onClick={() => setChargesJobId(chargesOpen ? null : r.id)}>Edit Charges</Button>}
          <button type="button" aria-expanded={open} aria-controls={detailsId} aria-label={`${open ? 'Hide' : 'Show'} details for ${r.company}`} title={open ? 'Hide details' : 'Show details'} onClick={() => toggleJobDetails(r.id)} className="interactive inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--color-warm-border)] bg-white text-neutral-600 hover:border-charcoal hover:text-charcoal">
            <svg className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
          </button>
        </div>
        {open && renderJobDetails(item, detailsId)}
        {chargesOpen && <div id={chargesId}>{parseLimousineNotes(item.notes).jobType === 'OUTSOURCE'
          ? <FarmOutJobCharges jobId={r.id} fare={fareFactsOf(item)} />
          : <JobChargesPanel jobId={r.id} fare={fareFactsOf(item)} />}</div>}
      </li>
    ); })}</ul>;
  }

  function toggleJobDetails(id: string) {
    setExpandedJobs((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }

  /** The ▾ panel under an existing-job row — the job's stored details. */
  function renderJobDetails(item: Pick<Booking, 'notes' | 'start_date' | 'end_date'>, id: string) {
    const p = parseLimousineNotes(item.notes);
    const stopText = (s: { locationType: LocationType; detail: string }) => (s.locationType === 'AIRPORT' ? s.detail.split(' · ').join(' ') : s.detail);
    const stops = (list: { locationType: LocationType; detail: string }[]) => list.length ? list.map((s, i) => <span key={i} className="block">{list.length > 1 ? `${i + 1}. ` : ''}{stopText(s)}</span>) : '—';
    const details: [string, ReactNode][] = [
      ['Type of service', p.serviceType ? SERVICE_TYPE_LABEL[p.serviceType] : '—'],
      ...(p.serviceType === 'DISPOSAL' && p.malaysiaDestination ? [['Malaysia Disposal', MALAYSIA_DESTINATION_LABEL[p.malaysiaDestination]] as [string, ReactNode]] : []),
      ['Time', p.pickupTime ? formatTimeRange(p.pickupTime, p.dropoffTime, { pickupDate: String(item.start_date).slice(0, 10), dropoffDate: dropoffDateOf(item), withStartDate: true }) : '—'],
      ['Pickup', stops(p.pickups)],
      ...(p.serviceType === 'DISPOSAL' ? [] : [['Dropoff', stops(p.dropoffs)] as [string, ReactNode]]),
      ['Guest', [p.guestName, p.guestPhone].filter(Boolean).join(' · ') || '—'],
      ['Peak Event Period', p.peakEvent ? 'Yes' : 'No'],
      ['Additional items', additionalItemsSummary(p.items) || '—'],
      ['Discount', p.items.discountPercent ? `${p.items.discountPercent}%` : '—'],
      ['Job type', jobTypeSummaryOf(item.notes) ?? '—'],
      ...(p.jobType === 'IN_HOUSE' && (p.startMileage != null || p.endMileage != null) ? [['Mileage', mileageSummary(p.startMileage, p.endMileage)] as [string, ReactNode]] : []),
      ['Job notes', p.notes ? <span className="whitespace-pre-wrap">{p.notes}</span> : '—'],
    ];
    return (
      <dl id={id} className="mt-2 grid gap-x-4 gap-y-1.5 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-3 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
        {details.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="label-th pt-0.5">{label}</dt>
            <dd className="break-words text-charcoal">{value}</dd>
          </div>
        ))}
      </dl>
    );
  }

  function startEditChauffeur(j: ChauffeurJob, { fromCalendar = false } = {}) {
    setChauffeurFromCalendar(fromCalendar);
    setEditingChauffeur(j);
    setChauffeurListMessage('');
    setActiveTab('chauffeur-edit');
  }

  function stopEditingChauffeur(message: string) {
    // Back to where it was opened from — the Calendar or the Jobs list.
    const back = chauffeurFromCalendar ? 'calendar' : 'chauffeur-existing';
    setEditingChauffeur(null);
    setChauffeurListMessage(message);
    setActiveTab(back);
  }

  return (
    <div className="limousine-dark readable-scope field-shaded -mx-4 -mt-4 min-h-full space-y-5 p-4 animate-fade-in sm:-mx-6 sm:-mt-6 sm:p-6">
      <h1 className="sr-only">Limousine</h1>
      <ContractEndingNotice onView={() => selectTab('account-master-rates')} />
      <UnassignedJobsNotice jobs={unassignedStartingSoon(searchJobs, now)} now={now} onOpen={openJob} />
      <div className="card overflow-hidden">
        {/* Two levels: Accounts / Jobs, then that group's sub-tabs. */}
        <div className="flex items-center gap-2 border-b border-[var(--color-warm-border)] px-2 py-2">
        <div role="tablist" aria-label="Limousine sections" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {tabGroups.map((group) => <button key={group.id} type="button" role="tab" aria-selected={activeGroup === group.id} onClick={() => selectGroup(group.id)} className={`interactive whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-bold uppercase tracking-[var(--tracking-label)] transition-colors ${activeGroup === group.id ? 'limousine-selected-tab bg-white text-[var(--color-charcoal)]' : 'text-neutral-300 hover:bg-charcoal-light hover:text-white'}`}>{group.label}</button>)}
        </div>
          <HeaderSearchField id="lj-search-company" label="Search company — Enter lists all its jobs" placeholder="Search company" options={companyOptions} onSubmit={showCompanyJobs} />
          <HeaderSearchField id="lj-search-job-id" label="Search job ID — Enter shows the job" placeholder="Search job ID" className="w-44" options={jobIdOptions} onSubmit={showJobById} />
        </div>
        {/* A single-page section (Rates) needs no sub-tab row. */}
        {(groupTabs.length > 1 || activeGroupDef.add) && <div className="flex items-center gap-2 border-b border-[var(--color-warm-border)] p-2">
          <div role="tablist" aria-label={activeGroupDef.label} className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
            {groupTabs.map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id} onClick={() => selectTab(tab.id)} className={`interactive whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab === tab.id ? 'limousine-selected-tab bg-white text-[var(--color-charcoal)]' : 'text-neutral-300 hover:bg-charcoal-light hover:text-white'}`}>{tab.label}</button>)}
          </div>
          {activeGroupDef.add && (
            <button type="button" onClick={() => selectTab(activeGroupDef.add!.id)} aria-label={activeGroupDef.add.label} title={activeGroupDef.add.label}
              aria-pressed={activeTab === activeGroupDef.add.id}
              className={`interactive inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-md border px-3 py-2.5 text-sm font-semibold transition-colors ${activeTab === activeGroupDef.add.id ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'border-[var(--color-warm-border)] bg-white text-charcoal hover:border-[var(--color-primary)] hover:bg-amber-50'}`}>
              {activeGroupDef.add.label}
            </button>
          )}
        </div>}
        {activeTab === 'accounts' && <section role="tabpanel" className="p-4" aria-labelledby="existing-accounts-heading">
          <div className="card overflow-hidden p-0">
            <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
              <p className="label-th">Account directory</p>
              <h2 id="existing-accounts-heading" className="mt-1 text-lg font-semibold text-charcoal">Accounts</h2>
              <div className="mt-4 max-w-md">
                <Input
                  id="account-name-filter"
                  label="Filter by company name"
                  value={accountNameFilter}
                  onChange={(event) => setAccountNameFilter(event.target.value)}
                  placeholder="Type a company name"
                />
              </div>
            </div>
            {accountsQuery.isLoading ? <p className="px-5 py-8 text-sm text-neutral-500">Loading accounts...</p>
              : accountsQuery.isError ? <EmptyState bare tone="error" title="Could not load accounts" description="The accounts service is unavailable." />
              : visibleAccounts.length ? <div className="divide-y divide-neutral-100">
                {visibleAccounts.map((item) => {
                  const expanded = expandedAccountId === item.id;
                  return (
                    <div key={item.id} className="px-5 py-4">
                      <div className="flex items-center gap-4">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-charcoal">{item.company_name || '—'}</p>
                          <p className="mt-1 text-sm text-neutral-500">
                            <span>{item.account_code || 'No account code'}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{item.phone || 'No phone number'}</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={`account-details-${item.id}`}
                          onClick={() => setExpandedAccountId(expanded ? null : item.id)}
                          className="interactive inline-flex shrink-0 items-center gap-2 rounded-lg border border-[var(--color-warm-border)] px-3 py-2 text-sm font-semibold text-charcoal hover:border-[var(--color-primary)]"
                        >
                          {expanded ? 'Hide details' : 'Details'}
                          <svg className={`size-4 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
                          </svg>
                        </button>
                      </div>
                      {expanded && (
                        <dl id={`account-details-${item.id}`} className="mt-4 grid gap-x-4 gap-y-3 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-4 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
                          <dt className="label-th">Company Name</dt><dd className="break-words text-charcoal">{item.company_name || '—'}</dd>
                          <dt className="label-th">Account Code</dt><dd className="break-words text-charcoal">{item.account_code || '—'}</dd>
                          <dt className="label-th">Email</dt><dd className="break-words text-charcoal">{item.email || '—'}</dd>
                          <dt className="label-th">Phone</dt><dd className="break-words text-charcoal">{item.phone || '—'}</dd>
                          <dt className="label-th">Street</dt><dd className="break-words text-charcoal">{item.street || '—'}</dd>
                          <dt className="label-th">ZIP</dt><dd className="break-words text-charcoal">{item.zip || '—'}</dd>
                          <dt className="label-th">Contacts</dt>
                          <dd className="space-y-1 break-words text-charcoal">
                            {item.contacts.length ? item.contacts.map((person, index) => (
                              <p key={`${person.email}-${person.phone}-${index}`}>
                                {[person.prefix, person.first_name, person.last_name].filter(Boolean).join(' ') || '—'}
                                {person.email && <> · {person.email}</>}
                                {person.phone && <> · {person.phone}</>}
                              </p>
                            )) : '—'}
                          </dd>
                        </dl>
                      )}
                    </div>
                  );
                })}
              </div> : accountsQuery.data?.data.length
                ? <EmptyState bare title="No matching accounts" description="Try a different company name." />
                : <EmptyState bare title="No existing accounts" description="Synced account records will appear here." />}
          </div>
        </section>}

        {(activeTab === 'new-job' || (activeTab === 'edit-job' && editingJob)) && <div role="tabpanel" className="p-4">
        <section
          className="card w-full max-w-full p-5"
          aria-label={editingJob ? undefined : 'Job information'}
          aria-labelledby={editingJob ? 'new-job-heading' : undefined}
        >
          {editingJob ? (
            <div className="mb-4 space-y-3">
              {/* Delete sits at the top of the edit form, away from Save. */}
              <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="label-th">{editingJob.completed ? 'Completed job' : 'Existing job'}</p><h2 id="new-job-heading" className="mt-1 flex items-center gap-2 text-lg font-semibold text-charcoal">Edit Job{editingJob.completed && <StatusBadge status="Completed" tone="success" size="sm" />}</h2></div><div className="flex flex-wrap gap-2"><Button type="button" disabled={!newJob.ok || createJob.isPending} title={newJob.ok ? undefined : newJob.errors[0]} onClick={() => { setCustomerMessage(''); createJob.mutate(); }}>{createJob.isPending ? 'Saving...' : 'Save changes'}</Button><Button type="button" variant="outline" onClick={() => { const back = editFromCalendar ? 'calendar' : 'existing'; stopEditingJob(); setActiveTab(back); }}>{editFromCalendar ? 'Back to calendar' : 'Back to jobs'}</Button>{/* A Completed job stays Completed — no Unassign / Delete. */}{!editingJob.completed && <><Button type="button" variant="outline" disabled={!editingJob.hasJobType} loading={unassignJob.isPending} title={editingJob.hasJobType ? 'Clear the Job type — the job becomes Unassigned' : 'Already unassigned'} onClick={() => unassignJob.mutate(editingJob.id)}>Unassign</Button><HoldToConfirmButton onConfirm={() => deleteJob.mutate(editingJob.id)} loading={deleteJob.isPending} /></>}</div></div>
              {(deleteJob.isError || unassignJob.isError) && <p className="text-xs text-red-600">{deleteJob.error?.message ?? unassignJob.error?.message}</p>}
              {/* Save changes sits up here, so its result shows here too. */}
              {(createJob.isError || customerMessage) && <p role="status" className={`text-xs ${createJob.isError ? 'text-red-600' : 'text-emerald-700'}`}>{createJob.isError ? createJob.error.message : customerMessage}</p>}
            </div>
          ) : null}
          {/* Create job and Edit Details share one layout; Enter never submits. */}
          <form id="lj-job-form" onSubmit={(event) => event.preventDefault()} className="w-full">
              <div className="w-full overflow-x-auto"><div className="grid min-w-[1080px] grid-cols-[724px_minmax(340px,1fr)] items-stretch gap-4">
                {/* Left column stretches to the Route's height; Costs fills what's left. */}
                <div className="flex flex-col gap-3">
                  <section aria-label="Job ID reference" className="rounded-lg border border-[var(--color-warm-border)] p-3">
                    <label htmlFor="lj-new-job-code" className="mb-1.5 block text-xs font-semibold text-charcoal">Job ID</label>
                    <Input
                      id="lj-new-job-code"
                      readOnly
                      value={editingJob ? editingJob.jobCode ?? '—' : jobIdPreview.value}
                      className="!h-[41px]"
                    />
                  </section>
                  <NewJobAccountFields key={newJobFormKey} initial={editingJob ? editInitial?.account : undefined} preJobCharges={renderAdditionalItems()}
                    farmOutQuotes={(pick, selectedId) => <SubconQuotes charges={newJobCosts.charges} quotes={newJobCosts.subconQuotes} selectedId={selectedId} onSelect={pick} />} attachments={<JobAttachmentsField jobId={editingJob?.id ?? null} pending={newJobFiles} onPendingChange={setNewJobFiles} />} onChange={setNewJobAccount} />
                  <NewJobCostSummary className="flex-1" charges={newJobCosts.charges} subconCost={newJobCosts.subconCost} farmOut={newJobFarmOut} subconName={newJobAccount.subcon?.name ?? null} />
                </div>
                <RouteItinerary key={newJobFormKey} initial={editingJob ? editInitial?.route : undefined} status={assignmentStatusOf(newJobAccount)} onChange={setNewJobRoute} />
              </div>
              <div className="mt-4 grid gap-3">
                <div className="flex flex-wrap items-center justify-end gap-3">
                  {!newJob.ok && <p className="text-xs text-neutral-500">{newJob.errors[0]}</p>}
                  {!editingJob && createNewJob.isError && <p role="alert" className="text-xs text-[var(--color-danger)]">{createNewJob.error.message}</p>}
                  {editingJob
                    ? <Button type="button" variant="outline" disabled={!jobCard} aria-expanded={showJobCard} aria-controls="lj-job-card" title={jobCard ? 'Job card of this job (as last saved)' : 'Save the job first'} onClick={() => setShowJobCard((v) => !v)}>{showJobCard ? 'Hide job card' : 'Generate job card'}</Button>
                    : <Button type="button" disabled={!newJob.ok || createNewJob.isPending} onClick={() => createNewJob.mutate()}>{createNewJob.isPending ? 'Creating...' : 'Create job'}</Button>}
                </div>
                {editingJob && jobCard && showJobCard && (
                  <div id="lj-job-card" className="rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-3">
                    <div className="mb-2 flex items-center justify-between gap-3"><p className="label-th">Job card</p><Button type="button" variant="outline" size="sm" onClick={() => void copyJobCard()}>{jobCardCopied ? 'Copied' : 'Copy'}</Button></div>
                    <pre className="whitespace-pre-wrap break-words font-mono text-sm text-[var(--color-charcoal)]">{jobCard}</pre>
                  </div>
                )}
              </div></div>
          </form>
        </section>
        </div>}

        {activeTab === 'existing' && <section role="tabpanel" className="p-4" aria-labelledby="existing-jobs-heading"><div className="card overflow-hidden p-0"><div className="border-b border-[var(--color-warm-border)] px-5 py-4"><p className="label-th">Limousine</p><h2 id="existing-jobs-heading" className="mt-1 text-lg font-semibold text-charcoal">Jobs</h2>{jobsMessage && <p role="status" className="mt-1 text-xs text-emerald-700">{jobsMessage}</p>}<JobListControls idPrefix="lj-job" value={existingFilters} onChange={setExistingFilters} /></div>{renderJobList(jobs, existingFilters)}</div></section>}

        <div role="tabpanel" className="p-4" hidden={activeTab !== 'chauffeur-new'}><ChauffeurJobsTab view="new" /></div>
        {/* Likewise an open chauffeur edit (its unsaved changes too) until saved / Back to jobs / deleted. */}
        {editingChauffeur && <div role="tabpanel" className="p-4" hidden={activeTab !== 'chauffeur-edit'}><ChauffeurJobsTab key={editingChauffeur.id} view="edit" editing={editingChauffeur}
          editingAccount={accountsQuery.data?.data.find((a) => a.id === editingChauffeur.accountId) ?? null} onDone={stopEditingChauffeur} /></div>}
        {activeTab === 'chauffeur-existing' && <div role="tabpanel" className="p-4"><ChauffeurJobsTab view="existing" onEdit={startEditChauffeur} message={chauffeurListMessage} filters={chauffeurExistingFilters} onFiltersChange={setChauffeurExistingFilters} focus={chauffeurFocus} /></div>}
        {activeTab === 'rates' && <div role="tabpanel" className="space-y-4 p-4"><DisposalRatesTab label={rateTabLabel('DISPOSAL')} /><ChauffeurRatesTab label={rateTabLabel('CHAUFFEUR')} /></div>}
        {activeTab === 'subcon-rates' && <div role="tabpanel" className="p-4"><SubconRatesTab /></div>}
        {activeTab === 'rate-log' && <div role="tabpanel" className="p-4"><RateLogTab /></div>}
        {activeTab === 'account-master-rates' && <div role="tabpanel" className="p-4"><AccountMasterRatesTab /></div>}
        {activeTab === 'repeat-jobs' && <div role="tabpanel" className="p-4"><RepeatJobsTab jobs={jobs} loading={bookingsQuery.isLoading} error={bookingsQuery.isError}
          statusOf={(item) => limousineJobStatus(item.status, item.notes, String(item.start_date).slice(0, 10), now, dropoffDateOf(item))} dropoffDateOf={dropoffDateOf} renderDetails={renderJobDetails} fareOf={fareFactsOf}
          companyOf={(item) => accountsQuery.data?.data.find((a) => a.id === item.customer_code)?.account_code || companyOfCustomerName(item.customer_name)} /></div>}
        {activeTab === 'analytics' && <AnalyticsTab />}
        {activeTab === 'calendar' && <CalendarTab loading={bookingsQuery.isLoading} error={bookingsQuery.isError}
          limousineJobs={jobs.filter((item) => tripLinesOf(item.notes).length > 0).map((item) => {
            const p = parseLimousineNotes(item.notes);
            const startDate = String(item.start_date).slice(0, 10);
            const account = accountsQuery.data?.data.find((a) => a.id === item.customer_code);
            return {
              id: item.id, kind: 'limousine' as const, jobCode: p.jobCode,
              company: account?.account_code || companyOfCustomerName(item.customer_name),
              accountId: item.customer_code || null, companyName: account?.company_name ?? companyOfCustomerName(item.customer_name),
              status: statusOf(item), farmOut: p.jobType === 'OUTSOURCE', editable: isEditableJob(item, statusOf(item)), driver: p.driverName.trim() || null, vehicle: p.jobType === 'IN_HOUSE' ? p.vehicleName.trim() || null : null,
              startDate, startTime: p.pickupTime, endDate: dropoffDateOf(item) ?? startDate, endTime: p.dropoffTime,
            };
          })}
          accounts={(accountsQuery.data?.data ?? []).map((a) => ({ id: a.id, accountCode: a.account_code ?? '', companyName: a.company_name }))}
          onOpenLimousine={(id) => { const item = jobs.find((b) => b.id === id); if (item) startEditJob(item, { fromCalendar: true }); }}
          onOpenChauffeur={(j) => startEditChauffeur(j, { fromCalendar: true })} />}
      </div>
    </div>
  );
}