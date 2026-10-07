'use client';

import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import PageHeader from '@/components/ui/PageHeader';
import Select from '@/components/ui/Select';
import StatusBadge from '@/components/ui/StatusBadge';
import Textarea from '@/components/ui/textarea';
import JobTypeFields, { emptyJobType, jobTypePayload, type JobTypeDraft } from './_components/JobTypeFields';
import JobChargesPanel, { type JobFareFacts } from './_components/JobChargesPanel';
import { ChauffeurRatesTab, DisposalRatesTab } from './_components/RatesTabs';
import ChauffeurJobsTab from './_components/ChauffeurJobsTabs';
import { chauffeurJobStatus, type ChauffeurJob } from '@/lib/chauffeurJobs';
import { RATE_TABS_QUERY_KEY } from './_components/RateTabTitle';
import { RATE_TABS, type RateTabKey } from '@/lib/limousineRates';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { isJobTypeComplete, LIMOUSINE_STATUS_LABEL, limousineJobStatus, type LimousineJobStatus } from '@/lib/limousineTrip';
import { dropoffTimeOf, formatTimeRange, minutesBetween } from '@/lib/limousineTrip';
import { isMalaysiaVehicleType, MALAYSIA_DESTINATION_LABEL, MALAYSIA_DESTINATIONS, MALAYSIA_VEHICLE_TYPES, type MalaysiaDestination } from '@/lib/limousineTrip';
import { additionalItemsSummary, MAX_CHILD_SEATS, noAdditionalItems, type AdditionalItems } from '@/lib/limousineTrip';
import { formatHrs, formatJobCard, formatJobDate, hhmmToTime, jobTypeSummaryOf, MAX_STOPS_PER_LEG, parseLimousineNotes, pickupTimeOf, SERVICE_TYPE_LABEL, serviceTypeOf, tripLinesOf, type LocationType, type ServiceType, type TripLeg } from '@/lib/limousineTrip';
import ServiceTypeField from './_components/ServiceTypeField';
import TripLegFields, { newStopDraft, stopDetail, type TripStopDraft } from './_components/TripLegFields';
import CustomerAccountField, { accountDisplayName, type CustomerAccount } from './_components/CustomerAccountField';
import { companyOfCustomerName, jobRowMatches, jobRowStatusMatches, sortJobRows, type JobRow } from './_lib/jobList';
import JobListControls, { DEFAULT_JOB_LIST_FILTERS, type JobListFilters } from './_components/JobListControls';

const STATUS_TONE: Record<LimousineJobStatus, 'warning' | 'info' | 'success'> = { UNASSIGNED: 'warning', ASSIGNED: 'info', COMPLETED: 'success' };

interface Booking { id: string; assetnum: string; customer_name: string; customer_code: string; start_date: string; end_date: string; status: string; notes: string | null; created_at: string; }
interface BookingResponse { success: boolean; data: Booking[]; }
interface AccountMatch { id: string; prefix: string; first_name: string; last_name: string; company_name: string; account_email: string; country: string; similarity: number; }
interface AccountMatchResponse { success: boolean; data: AccountMatch[]; }
interface LimousineAccount { id: string; prefix: string; first_name: string; last_name: string; company_name: string; address: string; postal_code: string; country: string; office_phone: string; cellular_phone: string; account_email: string; billing_term: number; }
interface AccountListResponse { success: boolean; data: LimousineAccount[]; }
type LimousineTab = 'account' | 'accounts' | 'new-job' | 'edit-job' | 'existing' | 'completed'
  | 'chauffeur-new' | 'chauffeur-edit' | 'chauffeur-existing' | 'chauffeur-completed' | 'rates' | 'chauffeur-rates';
type TabGroup = 'accounts' | 'jobs' | 'chauffeur' | 'rates';
const TAB_GROUP: Record<LimousineTab, TabGroup> = {
  account: 'accounts', accounts: 'accounts',
  'new-job': 'jobs', 'edit-job': 'jobs', existing: 'jobs', completed: 'jobs',
  'chauffeur-new': 'chauffeur', 'chauffeur-edit': 'chauffeur', 'chauffeur-existing': 'chauffeur', 'chauffeur-completed': 'chauffeur',
  rates: 'rates', 'chauffeur-rates': 'rates',
};

const COUNTRY_CODES = `AF AL DZ AS AD AO AI AQ AG AR AM AW AU AT AZ BS BH BD BB BY BE BZ BJ BM BT BO BQ BA BW BV BR IO BN BG BF BI CV KH CM CA KY CF TD CL CN CX CC CO KM CG CD CK CR CI HR CU CW CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FK FO FJ FI FR GF PF TF GA GM GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT HM VA HN HK HU IS IN ID IR IQ IE IM IL IT JM JP JE JO KZ KE KI KP KR KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC NZ NI NE NG NU NF MK MP NO OM PK PW PS PA PG PY PE PH PN PL PT PR QA RE RO RU RW BL SH KN LC MF PM VC WS SM ST SA SN RS SC SL SG SX SK SI SB SO ZA GS SS ES LK SD SR SJ SE CH SY TW TJ TZ TH TL TG TK TO TT TN TR TM TC TV UG UA AE GB US UM UY UZ VU VE VN VG VI WF EH YE ZM ZW`.split(' ');
const COUNTRY_OPTIONS = COUNTRY_CODES.map((code) => ({ value: code, label: new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code })).sort((a, b) => a.label.localeCompare(b.label));
const PREFIX_OPTIONS = ['Ms.', 'Mr.', 'Mrs.', 'Dr.'].map((value) => ({ value, label: value }));

// pickupTime / dropoffTime are HHMM digits as typed; dropoffTime is Disposal-only.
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
function fareFactsOf(item: { notes: string | null; start_date: string; end_date: string }): JobFareFacts {
  const p = parseLimousineNotes(item.notes);
  if (!p.serviceType) return null;
  return {
    serviceType: p.serviceType, pickupDate: String(item.start_date).slice(0, 10), pickupTime: p.pickupTime,
    dropoffDate: p.serviceType === 'DISPOSAL' ? String(item.end_date).slice(0, 10) : null, dropoffTime: p.dropoffTime,
    pickups: p.pickups, dropoffs: p.dropoffs, vehicleType: p.vehicleType,
    malaysiaDestination: p.serviceType === 'DISPOSAL' ? p.malaysiaDestination : null,
    items: p.items,
    peakEvent: p.peakEvent,
  };
}

/** A Disposal's dropoff date (bookings.end_date), or null for any other job. */
function dropoffDateOf(item: { notes: string | null; end_date: string }): string | null {
  return serviceTypeOf(item.notes) === 'Disposal' ? String(item.end_date).slice(0, 10) : null;
}

/** Ticks every `ms` so time-derived statuses flip on screen in real time. */
function useNow(ms: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

/** Drafts → API stops; null while any stop is incomplete. */
function readyStops(stops: readonly TripStopDraft[]): { locationType: LocationType; detail: string }[] | null {
  const out = stops.flatMap((s) => {
    const detail = stopDetail(s);
    return s.locationType && detail ? [{ locationType: s.locationType, detail }] : [];
  });
  return out.length === stops.length && out.length > 0 ? out : null;
}

export default function LimousinePage() {
  const queryClient = useQueryClient();
  const now = useNow(30_000);
  const [customerText, setCustomerText] = useState('');
  const [jobAccount, setJobAccount] = useState<CustomerAccount | null>(null);
  // Set when Add new Account was opened from the New Job "not in record"
  // prompt — saving the account links it to the job and returns there.
  const [returnToJob, setReturnToJob] = useState(false);
  // …the same from a Chauffeur job form (new or edit): the saved account is handed back to that form.
  const [returnToChauffeur, setReturnToChauffeur] = useState<'chauffeur-new' | 'chauffeur-edit' | null>(null);
  const [chauffeurLinkedAccount, setChauffeurLinkedAccount] = useState<{ tab: 'chauffeur-new' | 'chauffeur-edit'; account: CustomerAccount } | null>(null);
  // The chauffeur job open in Edit Details — kept while switching tabs, as on Limousine.
  const [editingChauffeur, setEditingChauffeur] = useState<ChauffeurJob | null>(null);
  const [chauffeurListMessage, setChauffeurListMessage] = useState('');
  const [job, setJob] = useState(emptyJob);
  const [jobType, setJobType] = useState<JobTypeDraft>(emptyJobType);
  const [pickups, setPickups] = useState<TripStopDraft[]>(() => [newStopDraft()]);
  const [dropoffs, setDropoffs] = useState<TripStopDraft[]>(() => [newStopDraft()]);
  const [customerMessage, setCustomerMessage] = useState('');
  const [accountMessage, setAccountMessage] = useState('');
  const [accountSuggestionDismissed, setAccountSuggestionDismissed] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [account, setAccount] = useState({ prefix: '', firstName: '', lastName: '', companyName: '', address: '', postalCode: '', country: '', officePhone: '', cellularPhone: '', accountEmail: '', billingTerm: '' });
  // Opens on Jobs → Existing jobs (Jobs is the first section).
  const [activeTab, setActiveTabState] = useState<LimousineTab>('existing');
  // Last sub-tab per group — clicking Jobs / Rates / Accounts returns there.
  const [lastTabByGroup, setLastTabByGroup] = useState<Record<TabGroup, LimousineTab>>({ jobs: 'existing', chauffeur: 'chauffeur-existing', rates: 'rates', accounts: 'accounts' });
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [jobsMessage, setJobsMessage] = useState('');
  // Search · Status · Sort by — kept apart for Existing and Completed jobs.
  const [existingFilters, setExistingFilters] = useState<JobListFilters>(DEFAULT_JOB_LIST_FILTERS);
  const [completedFilters, setCompletedFilters] = useState<JobListFilters>(DEFAULT_JOB_LIST_FILTERS);
  const [chauffeurExistingFilters, setChauffeurExistingFilters] = useState<JobListFilters>(DEFAULT_JOB_LIST_FILTERS);
  const [chauffeurCompletedFilters, setChauffeurCompletedFilters] = useState<JobListFilters>(DEFAULT_JOB_LIST_FILTERS);
  // Existing-job row whose Edit Charges panel is open (one at a time).
  const [chargesJobId, setChargesJobId] = useState<string | null>(null);
  // Existing-job rows opened with the ▾ toggle.
  const [expandedJobs, setExpandedJobs] = useState<ReadonlySet<string>>(() => new Set());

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

  const accountMatchesQuery = useQuery<AccountMatchResponse>({
    queryKey: ['limousine-account-matches', account.companyName],
    queryFn: async () => {
      const response = await fetch(`/api/limousine/accounts?companyName=${encodeURIComponent(account.companyName.trim())}`);
      if (!response.ok) throw new Error('Unable to check existing accounts');
      return response.json();
    },
    enabled: account.companyName.trim().length >= 3 && !accountSuggestionDismissed,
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

  const createJob = useMutation({
    mutationFn: async () => {
      const pickupTime = hhmmToTime(job.pickupTime) ?? '';
      const dropoffTime = job.serviceType === 'DISPOSAL' ? hhmmToTime(job.dropoffTime ?? '') ?? undefined : undefined;
      const dropoffDate = job.serviceType === 'DISPOSAL' ? job.dropoffDate || undefined : undefined;
      const malaysiaDestination = job.serviceType === 'DISPOSAL' && job.malaysiaDisposal ? job.malaysiaDestination || undefined : undefined;
      const pickupStops = readyStops(pickups) ?? [];
      // A Disposal has no dropoff location.
      const dropoffStops = job.serviceType === 'DISPOSAL' ? [] : readyStops(dropoffs) ?? [];
      const response = await fetch(editingJob ? `/api/bookings/${editingJob.id}` : '/api/bookings', {
        method: editingJob ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerName: jobAccount ? accountDisplayName(jobAccount) : '', customerCode: jobAccount?.id, serviceType: job.serviceType || undefined, pickupDate: job.pickupDate, pickupTime, dropoffDate, dropoffTime, malaysiaDestination, ...job.items, peakEvent: job.peakEvent || undefined, guestName: job.guestName.trim() || undefined, guestPhone: job.guestPhone.trim() || undefined, notes: job.notes || undefined, pickups: pickupStops, dropoffs: dropoffStops, ...jobTypePayload(jobType) }),
      });
      if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(error.error || (editingJob ? 'Unable to update job' : 'Unable to create job')); }
      const created: { data?: { jobCode?: string | null } } = await response.json();
      // Snapshot the job card now — the new-job form resets on success.
      const jobCode = created.data?.jobCode;
      return jobCode && job.serviceType
        ? formatJobCard({ vehicleType: jobType.vehicleType, serviceType: job.serviceType, pickupDate: job.pickupDate, pickupTime, dropoffDate, dropoffTime, pickups: pickupStops, dropoffs: dropoffStops, guestName: job.guestName, guestPhone: job.guestPhone, notes: job.notes, malaysiaDestination, items: job.items, peakEvent: job.peakEvent, jobCode })
        : null;
    },
    onSuccess: (card) => {
      queryClient.invalidateQueries({ queryKey: ['limousine-jobs'] });
      setJobCard(card); setShowJobCard(false); setJobCardCopied(false);
      // Editing keeps the saved values on screen; a new job clears the form.
      if (editingJob) {
        setEditingJob({ ...editingJob, hasJobType: Boolean(jobType.jobType) });
        setCustomerMessage(editingJob.completed ? 'Job updated — still Completed.' : isJobTypeComplete(jobType) ? 'Job updated — Assigned.' : 'Job updated — Unassigned until every Job type field is filled.');
        return;
      }
      resetJobForm();
      setCustomerMessage('Job created successfully.');
    },
  });

  const deleteJob = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/bookings/${id}`, { method: 'DELETE' });
      if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(error.error || 'Unable to delete job'); }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['limousine-jobs'] });
      const code = editingJob?.jobCode;
      setConfirmDelete(false);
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
      setJobType(emptyJobType);
      setEditingJob((prev) => (prev ? { ...prev, hasJobType: false } : prev));
      setCustomerMessage('Job unassigned — Job type cleared.');
    },
  });

  function resetJobForm() {
    setJob(emptyJob); setJobType(emptyJobType); setPickups([newStopDraft()]); setDropoffs([newStopDraft()]); setCustomerText(''); setJobAccount(null);
  }

  function stopEditingJob() {
    setEditingJob(null); resetJobForm(); setJobCard(null); setShowJobCard(false); setCustomerMessage(''); createJob.reset(); deleteJob.reset(); unassignJob.reset();
  }

  /** Stored stop → form draft ("SIN · T3 · SQ321" back into its three fields). */
  function stopDraftOf(s: { locationType: LocationType; detail: string }): TripStopDraft {
    if (s.locationType !== 'AIRPORT') return { ...newStopDraft(), locationType: s.locationType, detail: s.detail };
    const [airportCode = '', terminal = '', flightNo = ''] = s.detail.split(' · ');
    return { ...newStopDraft(), locationType: 'AIRPORT', airportCode, terminal, flightNo };
  }

  /** Open a stored job in the job form, every field prefilled from what was saved. */
  function startEditJob(item: Booking) {
    const p = parseLimousineNotes(item.notes);
    const pickupDate = String(item.start_date).slice(0, 10);
    const stored = accountsQuery.data?.data.find((a) => a.id === item.customer_code);
    setJob({ serviceType: p.serviceType ?? '', pickupDate, pickupTime: p.pickupTime?.replace(':', '') ?? '', dropoffDate: dropoffDateOf(item) ?? '', dropoffTime: p.dropoffTime?.replace(':', '') ?? '', malaysiaDisposal: Boolean(p.malaysiaDestination), malaysiaDestination: p.malaysiaDestination ?? '', items: p.items, peakEvent: p.peakEvent, guestName: p.guestName, guestPhone: p.guestPhone, notes: p.notes });
    setJobType({ jobType: p.jobType ?? '', driverName: p.driverName, vehicleName: p.vehicleName, sourceName: p.sourceName, vehicleType: p.vehicleType });
    setPickups(p.pickups.length ? p.pickups.map(stopDraftOf) : [newStopDraft()]);
    setDropoffs(p.dropoffs.length ? p.dropoffs.map(stopDraftOf) : [newStopDraft()]);
    // The account is re-linked by id; if it is gone the CCE picks one again.
    setJobAccount(stored ?? null);
    setCustomerText(stored?.company_name ?? item.customer_name);
    setEditingJob({ id: item.id, jobCode: p.jobCode, hasJobType: Boolean(p.jobType), completed: statusOf(item) === 'COMPLETED' });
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

  const saveAccount = useMutation({
    mutationFn: async () => {
      const response = await fetch('/api/limousine/accounts', { method: editingAccountId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...account, id: editingAccountId || undefined, billingTerm: Number(account.billingTerm) }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to create account');
      return data;
    },
    onSuccess: (data) => {
      if (returnToJob && !editingAccountId && data?.data?.id) {
        const created: CustomerAccount = { id: data.data.id, prefix: account.prefix, first_name: account.firstName.trim(), last_name: account.lastName.trim(), company_name: account.companyName.trim(), account_email: account.accountEmail.trim() };
        setJobAccount(created);
        setCustomerText(created.company_name);
        setReturnToJob(false);
        setActiveTab('new-job');
        setCustomerMessage('Account created and linked to this job.');
      }
      if (returnToChauffeur && !editingAccountId && data?.data?.id) {
        // Back to the form that asked — unless that edit has since closed.
        const tab = returnToChauffeur === 'chauffeur-edit' && !editingChauffeur ? 'chauffeur-new' : returnToChauffeur;
        setChauffeurLinkedAccount({ tab, account: { id: data.data.id, prefix: account.prefix, first_name: account.firstName.trim(), last_name: account.lastName.trim(), company_name: account.companyName.trim(), account_email: account.accountEmail.trim() } });
        setReturnToChauffeur(null);
        setActiveTab(tab);
      }
      queryClient.invalidateQueries({ queryKey: ['limousine-accounts'] }); setAccountMessage(editingAccountId ? 'Account updated successfully.' : 'Account created successfully.'); setEditingAccountId(null); setAccount({ prefix: '', firstName: '', lastName: '', companyName: '', address: '', postalCode: '', country: '', officePhone: '', cellularPhone: '', accountEmail: '', billingTerm: '' }); },
  });

  const jobs = bookingsQuery.data?.data ?? [];
  /** Live status — an Assigned job reads Completed the moment it is 24h past its pickup (Transfer) / dropoff (Disposal). */
  const statusOf = (item: Booking) => limousineJobStatus(item.status, item.notes, String(item.start_date).slice(0, 10), now, dropoffDateOf(item));
  const existingJobs = jobs.filter((item) => statusOf(item) !== 'COMPLETED');
  const completedJobs = jobs.filter((item) => statusOf(item) === 'COMPLETED');  const activeCustomerName = jobAccount ? accountDisplayName(jobAccount) : '';
  // Disposal: a dropoff date + time strictly after the pickup.
  const pickupAt = hhmmToTime(job.pickupTime);
  const dropoffAt = hhmmToTime(job.dropoffTime ?? '');
  const dropoffBeforePickup = Boolean(job.serviceType === 'DISPOSAL' && job.pickupDate && pickupAt && job.dropoffDate && dropoffAt
    && minutesBetween(job.pickupDate, pickupAt, job.dropoffDate, dropoffAt) <= 0);
  // Malaysia Disposal: a destination, and a V-Class / 13-Seater vehicle type when one is set.
  const malaysiaOn = job.serviceType === 'DISPOSAL' && job.malaysiaDisposal;
  const malaysiaVehicleBad = malaysiaOn && Boolean(jobType.vehicleType.trim()) && !isMalaysiaVehicleType(jobType.vehicleType);
  const malaysiaReady = !malaysiaOn || Boolean(job.malaysiaDestination && !malaysiaVehicleBad);
  const disposalReady = job.serviceType !== 'DISPOSAL' || Boolean(job.dropoffDate && dropoffAt && !dropoffBeforePickup && malaysiaReady);
  const tripReady = Boolean(job.serviceType && job.pickupDate && pickupAt && disposalReady && readyStops(pickups)
    && (job.serviceType === 'DISPOSAL' || readyStops(dropoffs)));

  /** Every stop of one leg type inside one bold-bordered group (gold = pickup,
   *  charcoal = dropoff); + inserts after the clicked stop, − removes it. */
  function renderStops(leg: TripLeg, stops: TripStopDraft[], setStops: Dispatch<SetStateAction<TripStopDraft[]>>) {
    const isPickup = leg === 'PICKUP';
    const headingId = `lj-${leg.toLowerCase()}-group`;
    return (
      <section aria-labelledby={headingId} className={`sm:col-span-2 space-y-2 rounded-xl border-2 p-3 ${isPickup ? 'border-[var(--color-primary)] bg-[color-mix(in_srgb,var(--color-primary)_6%,white)]' : 'border-[var(--color-charcoal)] bg-[var(--color-cream)]'}`}>
        <div className="flex items-center justify-between gap-2">
          <h3 id={headingId} className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-[var(--color-charcoal)]">{isPickup ? 'Pickup' : 'Dropoff'}</h3>
          {stops.length > 1 && <span className="text-xs font-semibold text-neutral-500">{stops.length} {isPickup ? 'pickups' : 'dropoffs'}</span>}
        </div>
        {stops.map((stop, i) => (
      <TripLegFields
        key={stop.id}
        leg={leg}
        stop={stop}
        index={stops.length > 1 ? i + 1 : undefined}
        onChange={(patch) => setStops((prev) => prev.map((s) => (s.id === stop.id ? { ...s, ...patch } : s)))}
        onAdd={stops.length < MAX_STOPS_PER_LEG ? () => setStops((prev) => { const at = prev.findIndex((s) => s.id === stop.id); return [...prev.slice(0, at + 1), newStopDraft(), ...prev.slice(at + 1)]; }) : undefined}
        onRemove={stops.length > 1 ? () => setStops((prev) => prev.filter((s) => s.id !== stop.id)) : undefined}
      />
        ))}
      </section>
    );
  }
  // Jobs · Rates · Accounts. A group's "add" form (New Job / Add new Account)
  // opens from the + on the right of its sub-tab row and only shows as a
  // sub-tab while it is open.
  /** Peak Event Period Yes / No — Yes prices the job from Rates → Peak Event
   *  rates (Disposal: at least 4 hours). */
  function renderPeakEvent() {
    const on = job.peakEvent ?? false;
    return (
      <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
        <span id="lj-peak-event" className="label-th">Peak Event Period</span>
        <div role="radiogroup" aria-labelledby="lj-peak-event" className="inline-flex h-9 w-fit overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
          {[true, false].map((opt, i) => (
            <button key={String(opt)} type="button" role="radio" aria-checked={on === opt} onClick={() => setJob({ ...job, peakEvent: opt })}
              className={`interactive inline-flex items-center px-4 text-sm font-semibold ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${on === opt ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-50'}`}>
              {opt ? 'Yes' : 'No'}
            </button>
          ))}
        </div>
        {on && <span className="text-xs text-neutral-500">Priced from the Peak Event rates; Disposal minimum 4 hours.</span>}
      </div>
    );
  }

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
      <fieldset className="sm:col-span-2 flex flex-wrap items-end gap-4 rounded-lg border border-[var(--color-warm-border)] p-3">
        <legend className="label-th px-1">Additional items</legend>
        {seats('boosterSeats', 'Booster seat')}
        {seats('babySeats', 'Baby seat')}
        <div className="flex flex-col gap-1.5">
          <span id="lj-outside-city" className="label-th">Pick-up or drop-off outside city area</span>
          <div role="radiogroup" aria-labelledby="lj-outside-city" className="inline-flex h-9 w-fit overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
            {[true, false].map((opt, i) => (
              <button key={String(opt)} type="button" role="radio" aria-checked={items.outsideCity === opt} onClick={() => setItems({ outsideCity: opt })}
                className={`interactive inline-flex items-center px-4 text-sm font-semibold ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${items.outsideCity === opt ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-50'}`}>
                {opt ? 'Yes' : 'No'}
              </button>
            ))}
          </div>
        </div>
        <p className="basis-full text-xs text-neutral-500">Outside city area: Woodlands, Jurong Island, Shipyards, Tuas, Airbase and Naval Base.</p>
      </fieldset>
    );
  }

  /** Disposal: Malaysia Disposal Yes / No — Yes asks for a Destination beside it
   *  and locks Vehicle type to V-Class / 13-Seater. */
  function renderMalaysiaDisposal() {
    const setMalaysia = (on: boolean) => {
      setJob({ ...job, malaysiaDisposal: on, malaysiaDestination: on ? job.malaysiaDestination : '' });
      if (on) setJobType((prev) => ({ ...prev, vehicleType: isMalaysiaVehicleType(prev.vehicleType) ? prev.vehicleType : '' }));
    };
    return (
      <div className="sm:col-span-2 flex flex-wrap items-end gap-4 rounded-lg border border-[var(--color-warm-border)] p-3">
        <div className="flex flex-col gap-1.5">
          <span id="lj-malaysia" className="label-th">Malaysia Disposal</span>
          <div role="radiogroup" aria-labelledby="lj-malaysia" className="inline-flex h-9 w-fit overflow-hidden rounded-lg border border-[var(--color-warm-border)] bg-white">
            {[true, false].map((opt, i) => (
              <button key={String(opt)} type="button" role="radio" aria-checked={job.malaysiaDisposal === opt} onClick={() => setMalaysia(opt)}
                className={`interactive inline-flex items-center px-4 text-sm font-semibold ${i > 0 ? 'border-l border-[var(--color-warm-border)]' : ''} ${job.malaysiaDisposal === opt ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-50'}`}>
                {opt ? 'Yes' : 'No'}
              </button>
            ))}
          </div>
        </div>
        {job.malaysiaDisposal && (
          <Select id="lj-malaysia-destination" className="w-56" label="Destination" required placeholder="Select destination"
            options={MALAYSIA_DESTINATIONS.map((d) => ({ value: d, label: MALAYSIA_DESTINATION_LABEL[d] }))}
            value={job.malaysiaDestination} onChange={(e) => setJob({ ...job, malaysiaDestination: e.target.value as MalaysiaDestination })} />
        )}
        {job.malaysiaDisposal && <p className="basis-full text-xs text-neutral-500">Vehicle type: {MALAYSIA_VEHICLE_TYPES.join(' or ')} only. Priced from the Malaysia Disposal rates.</p>}
      </div>
    );
  }

  const tabGroups:{ id: TabGroup; label: string; tabs: { id: LimousineTab; label: string }[]; add?: { id: LimousineTab; label: string } }[] = [
    { id: 'jobs', label: 'Limousine', add: { id: 'new-job', label: 'New Job' }, tabs: [
      ...(editingJob ? [{ id: 'edit-job' as const, label: editingJob.jobCode ? `Edit job #${editingJob.jobCode}` : 'Edit job' }] : []),
      { id: 'existing', label: 'Existing jobs' },
      { id: 'completed', label: 'Completed jobs' },
    ] },
    // Chauffeur jobs — same layout as Limousine; the job fields are still to be built.
    { id: 'chauffeur', label: 'Chauffeur', add: { id: 'chauffeur-new', label: 'New Chauffeur Job' }, tabs: [
      ...(editingChauffeur ? [{ id: 'chauffeur-edit' as const, label: `Edit job #${editingChauffeur.jobCode}` }] : []),
      { id: 'chauffeur-existing', label: 'Existing jobs' },
      { id: 'chauffeur-completed', label: 'Completed jobs' },
    ] },
    { id: 'rates', label: 'Rates', tabs: [
      { id: 'rates', label: rateTabLabel('DISPOSAL') },
      { id: 'chauffeur-rates', label: rateTabLabel('CHAUFFEUR') },
    ] },
    { id: 'accounts', label: 'Accounts', add: { id: 'account', label: 'Add new Account' }, tabs: [
      { id: 'accounts', label: 'Existing Accounts' },
    ] },
  ];
  const activeGroup = TAB_GROUP[activeTab];
  const activeGroupDef = tabGroups.find((g) => g.id === activeGroup)!;
  const groupTabs = [...(activeGroupDef.add && activeTab === activeGroupDef.add.id ? [activeGroupDef.add] : []), ...activeGroupDef.tabs];

  function selectTab(tab: LimousineTab) {
    if (tab === 'new-job' && editingJob) stopEditingJob();
    setActiveTab(tab);
  }

  function selectGroup(group: TabGroup) {
    // An edit-job tab that has since closed falls back to Existing jobs.
    const last = lastTabByGroup[group];
    setActiveTab(last === 'edit-job' && !editingJob ? 'existing' : last === 'chauffeur-edit' && !editingChauffeur ? 'chauffeur-existing' : last);
  }

  /** Existing / Completed jobs — one line each (company · date · time), searched, filtered and sorted. */
  function renderExistingJobs(items: Booking[], filters: JobListFilters, completed = false) {
    if (bookingsQuery.isLoading) return <p className="px-5 py-8 text-sm text-neutral-500">Loading jobs...</p>;
    if (bookingsQuery.isError) return <EmptyState bare tone="error" title="Could not load jobs" description="The jobs service is unavailable." />;
    if (items.length === 0) return completed
      ? <EmptyState bare title="No completed jobs" description="Completed jobs will appear here." />
      : <EmptyState bare title="No existing limousine jobs" description="New jobs will appear here after they are created." />;
    const companyById = new Map((accountsQuery.data?.data ?? []).map((a) => [a.id, a.company_name]));
    const byId = new Map(items.map((item) => [item.id, item]));
    const rows: JobRow[] = items.map((item) => ({
      id: item.id,
      company: companyById.get(item.customer_code) || companyOfCustomerName(item.customer_name),
      date: String(item.start_date).slice(0, 10),
      time: pickupTimeOf(item.notes),
      dropoffTime: serviceTypeOf(item.notes) === 'Disposal' ? dropoffTimeOf(item.notes) : null,
      dropoffDate: dropoffDateOf(item),
      createdAt: String(item.created_at ?? ''),
      assigned: statusOf(item) === 'ASSIGNED',
    }));
    const shown = sortJobRows(rows.filter((r) => jobRowMatches(r, filters.search) && (completed || jobRowStatusMatches(r, filters.status))), filters.sort);
    if (shown.length === 0) return <EmptyState bare title="No matching jobs" description="Try a different company, date or time." />;
    return <ul className="divide-y divide-neutral-100">{shown.map((r) => { const item = byId.get(r.id)!; const open = expandedJobs.has(r.id); const detailsId = `lj-job-details-${r.id}`; const chargesOpen = chargesJobId === r.id; const chargesId = `lj-job-charges-${r.id}`; return (
      <li key={r.id} className="px-5 py-2.5">
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 truncate text-sm"><span className="font-semibold text-charcoal">{r.company}</span><span className="text-neutral-500"> · {formatJobDate(r.date)}{r.time ? ` · ${formatTimeRange(r.time, r.dropoffTime, { pickupDate: r.date, dropoffDate: r.dropoffDate })}` : ''}</span></p>
          {(() => { const s = statusOf(item); return <StatusBadge status={LIMOUSINE_STATUS_LABEL[s]} tone={STATUS_TONE[s]} size="sm" />; })()}
          {isEditableJob(item, statusOf(item)) &&<Button type="button" variant="outline" size="sm" onClick={() => startEditJob(item)}>Edit Details</Button>}
          {tripLinesOf(item.notes).length > 0 && <Button type="button" variant={chargesOpen ? 'primary' : 'outline'} size="sm" aria-expanded={chargesOpen} aria-controls={chargesId} onClick={() => setChargesJobId(chargesOpen ? null : r.id)}>Edit Charges</Button>}
          <button type="button" aria-expanded={open} aria-controls={detailsId} aria-label={`${open ? 'Hide' : 'Show'} details for ${r.company}`} title={open ? 'Hide details' : 'Show details'} onClick={() => toggleJobDetails(r.id)} className="interactive inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--color-warm-border)] bg-white text-neutral-600 hover:border-charcoal hover:text-charcoal">
            <svg className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>
          </button>
        </div>
        {open && renderJobDetails(item, detailsId)}
        {chargesOpen && <div id={chargesId}><JobChargesPanel jobId={r.id} fare={fareFactsOf(item)} /></div>}
      </li>
    ); })}</ul>;
  }

  function toggleJobDetails(id: string) {
    setExpandedJobs((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }

  /** The ▾ panel under an existing-job row — the job's stored details. */
  function renderJobDetails(item: Booking, id: string) {
    const p = parseLimousineNotes(item.notes);
    const stopText = (s: { locationType: LocationType; detail: string }) => (s.locationType === 'AIRPORT' ? s.detail.split(' · ').join(' ') : s.detail);
    const stops = (list: { locationType: LocationType; detail: string }[]) => list.length ? list.map((s, i) => <span key={i} className="block">{list.length > 1 ? `${i + 1}. ` : ''}{stopText(s)}</span>) : '—';
    const details: [string, ReactNode][] = [
      ['Type of service', p.serviceType ? SERVICE_TYPE_LABEL[p.serviceType] : '—'],
      ...(p.serviceType === 'DISPOSAL' && p.malaysiaDestination ? [['Malaysia Disposal', MALAYSIA_DESTINATION_LABEL[p.malaysiaDestination]] as [string, ReactNode]] : []),
      // Disposal: start – end; Transfer: the pickup time alone.
      ['Time', p.pickupTime ? formatTimeRange(p.pickupTime, p.serviceType === 'DISPOSAL' ? p.dropoffTime : null, { pickupDate: String(item.start_date).slice(0, 10), dropoffDate: dropoffDateOf(item), withStartDate: true }) : '—'],
      ['Pickup', stops(p.pickups)],
      ...(p.serviceType === 'DISPOSAL' ? [] : [['Dropoff', stops(p.dropoffs)] as [string, ReactNode]]),
      ['Guest', [p.guestName, p.guestPhone].filter(Boolean).join(' · ') || '—'],
      ['Peak Event Period', p.peakEvent ? 'Yes' : 'No'],
      ['Additional items', additionalItemsSummary(p.items) || '—'],
      ['Job type', jobTypeSummaryOf(item.notes) ?? '—'],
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

  function updateAccount(field: keyof typeof account, value: string) {
    setAccount((current) => ({ ...current, [field]: value }));
    setAccountMessage('');
    if (field === 'companyName') setAccountSuggestionDismissed(false);
  }

  /** "Yes" on the New Job not-in-record prompt: prefill Add new Account from the typed company. */
  function startAccountFromJob(companyName: string) {
    setEditingAccountId(null);
    setAccount({ prefix: '', firstName: '', lastName: '', companyName, address: '', postalCode: '', country: '', officePhone: '', cellularPhone: '', accountEmail: '', billingTerm: '' });
    // Prompted because the company had no match — don't re-suggest one.
    setAccountSuggestionDismissed(true);
    setAccountMessage('New customer from New Job — save to link it back to the job.');
    setReturnToJob(true);
    setReturnToChauffeur(null);
    setActiveTab('account');
  }

  /** "Yes" on the New Chauffeur Job not-in-record prompt: prefill Add new Account
   *  from the typed company; saving it links it back to that Chauffeur job. */
  function startAccountFromChauffeur(companyName: string) {
    setEditingAccountId(null);
    setAccount({ prefix: '', firstName: '', lastName: '', companyName, address: '', postalCode: '', country: '', officePhone: '', cellularPhone: '', accountEmail: '', billingTerm: '' });
    setAccountSuggestionDismissed(true);
    setAccountMessage('New customer from a Chauffeur job — save to link it back to the job.');
    setReturnToJob(false);
    setReturnToChauffeur(activeTab === 'chauffeur-edit' ? 'chauffeur-edit' : 'chauffeur-new');
    setActiveTab('account');
  }

  function startEditChauffeur(j: ChauffeurJob) {
    setEditingChauffeur(j);
    setChauffeurListMessage('');
    setActiveTab('chauffeur-edit');
  }

  function stopEditingChauffeur(message: string) {
    // Back to the list it came from — a Completed job to Completed jobs.
    const back = editingChauffeur && chauffeurJobStatus(editingChauffeur) === 'COMPLETED' ? 'chauffeur-completed' : 'chauffeur-existing';
    setEditingChauffeur(null);
    setChauffeurListMessage(message);
    setActiveTab(back);
  }

  function editAccount(item: LimousineAccount) {
    setReturnToJob(false);
    setEditingAccountId(item.id);
    setAccount({ prefix: item.prefix, firstName: item.first_name, lastName: item.last_name, companyName: item.company_name, address: item.address, postalCode: item.postal_code, country: item.country, officePhone: item.office_phone, cellularPhone: item.cellular_phone, accountEmail: item.account_email, billingTerm: String(item.billing_term) });
    setAccountMessage('Editing existing account.');
    setActiveTab('account');
  }

  return (
    <div className="readable-scope field-shaded space-y-5 animate-fade-in">
      <PageHeader eyebrow="Limousine" title="Main Page" description="Select a section to view / manage." />
      <div className="card overflow-hidden">
        {/* Two levels: Accounts / Jobs, then that group's sub-tabs. */}
        <div role="tablist" aria-label="Limousine sections" className="flex gap-6 overflow-x-auto border-b border-[var(--color-warm-border)] px-4">
          {tabGroups.map((group) => <button key={group.id} type="button" role="tab" aria-selected={activeGroup === group.id} onClick={() => selectGroup(group.id)} className={`interactive -mb-px whitespace-nowrap border-b-2 px-1 py-3 text-sm font-bold uppercase tracking-[var(--tracking-label)] transition-colors ${activeGroup === group.id ? 'border-[var(--color-primary)] text-charcoal' : 'border-transparent text-neutral-500 hover:text-charcoal'}`}>{group.label}</button>)}
        </div>
        {/* A single-page section (Rates) needs no sub-tab row. */}
        {(groupTabs.length > 1 || activeGroupDef.add) && <div className="flex items-center gap-2 border-b border-[var(--color-warm-border)] p-2">
          <div role="tablist" aria-label={activeGroupDef.label} className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
            {groupTabs.map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={activeTab === tab.id} onClick={() => selectTab(tab.id)} className={`interactive whitespace-nowrap rounded-md px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab === tab.id ? 'bg-charcoal text-white' : 'text-neutral-600 hover:bg-amber-50 hover:text-charcoal'}`}>{tab.label}</button>)}
          </div>
          {activeGroupDef.add && (
            <button type="button" onClick={() => selectTab(activeGroupDef.add!.id)} aria-label={activeGroupDef.add.label} title={activeGroupDef.add.label}
              aria-pressed={activeTab === activeGroupDef.add.id}
              className={`interactive inline-flex size-10 shrink-0 items-center justify-center rounded-md border transition-colors ${activeTab === activeGroupDef.add.id ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'border-[var(--color-warm-border)] bg-white text-charcoal hover:border-[var(--color-primary)] hover:bg-amber-50'}`}>
              <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5} aria-hidden="true"><path strokeLinecap="round" d="M12 5v14M5 12h14" /></svg>
            </button>
          )}
        </div>}
        {activeTab === 'account' && <div role="tabpanel" className="p-4">
          <form className="card p-5" onSubmit={(event) => { event.preventDefault(); saveAccount.mutate(); }}>
            <div className="mb-5"><p className="label-th">Account details</p><h2 className="mt-1 text-lg font-semibold text-charcoal">{editingAccountId ? 'Edit Account' : 'Add new Account'}</h2><p className="mt-1 text-sm text-neutral-500">{editingAccountId ? 'Update the existing limousine account.' : 'Create a limousine account for billing and future bookings.'}</p></div>
            <div className="space-y-4">
              <Input label="Company Name" required value={account.companyName} onChange={(event) => updateAccount('companyName', event.target.value)} />
              {!accountSuggestionDismissed && accountMatchesQuery.data?.data?.length ? <div className="rounded-lg border border-amber-200 bg-amber-50 p-4" role="status">
                <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-semibold text-charcoal">Possible existing account</p><p className="mt-1 text-sm text-neutral-700">Did you mean one of these companies?</p></div><button type="button" className="text-xs font-semibold text-neutral-500 underline" onClick={() => setAccountSuggestionDismissed(true)}>Dismiss</button></div>
                <div className="mt-3 space-y-2">{accountMatchesQuery.data.data.slice(0, 3).map((match) => <button key={match.id} type="button" className="interactive block w-full rounded-md border border-amber-200 bg-white px-3 py-2 text-left hover:border-[var(--color-primary)]" onClick={() => { updateAccount('companyName', match.company_name); setAccountMessage(`Existing account selected: ${match.company_name}`); }}><span className="block text-sm font-semibold text-charcoal">{match.company_name}</span><span className="block text-sm text-neutral-700">{match.account_email}</span><span className="block text-xs text-neutral-500">{[match.prefix, match.first_name, match.last_name].filter(Boolean).join(' ')}</span></button>)}</div>
              </div> : null}
              <div className="grid gap-4 sm:grid-cols-3">
                <Select label="Prefix" required options={PREFIX_OPTIONS} value={account.prefix} placeholder="Select prefix" onChange={(event) => updateAccount('prefix', event.target.value)} />
                <Input label="First Name" required value={account.firstName} onChange={(event) => updateAccount('firstName', event.target.value)} />
                <Input label="Last Name" required value={account.lastName} onChange={(event) => updateAccount('lastName', event.target.value)} />
              </div>
              <Input label="Address" required value={account.address} onChange={(event) => updateAccount('address', event.target.value)} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Zip/Postal Code" required value={account.postalCode} onChange={(event) => updateAccount('postalCode', event.target.value)} />
                <Input label="Country" required list="limousine-country-options" autoComplete="country-name" value={account.country} onChange={(event) => updateAccount('country', event.target.value)} placeholder="Start typing a country" />
                <datalist id="limousine-country-options">{COUNTRY_OPTIONS.map((country) => <option key={country.value} value={country.label} />)}</datalist>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Input label="Office Phone" required type="tel" inputMode="numeric" value={account.officePhone} onChange={(event) => updateAccount('officePhone', event.target.value)} placeholder="Digits only" />
                <Input label="Cellular Phone" required type="tel" inputMode="numeric" value={account.cellularPhone} onChange={(event) => updateAccount('cellularPhone', event.target.value)} placeholder="Digits only" />
                <Input label="Account Email" required type="email" value={account.accountEmail} onChange={(event) => updateAccount('accountEmail', event.target.value)} />
              </div>
              <Input label="Billing term (days)" required type="number" min="0" max="3650" value={account.billingTerm} onChange={(event) => updateAccount('billingTerm', event.target.value)} />
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className={`text-sm ${saveAccount.isError ? 'text-red-600' : 'text-emerald-700'}`}>{saveAccount.isError ? saveAccount.error.message : accountMessage}</p>
              <div className="flex gap-2"><Button type="submit" loading={saveAccount.isPending}>{editingAccountId ? 'Update account' : 'Save account'}</Button>{editingAccountId && <Button type="button" variant="outline" onClick={() => { setEditingAccountId(null); setAccountMessage(''); }}>Cancel</Button>}</div>
            </div>
          </form>
        </div>}

        {activeTab === 'accounts' && <section role="tabpanel" className="p-4" aria-labelledby="existing-accounts-heading"><div className="card overflow-hidden p-0"><div className="border-b border-[var(--color-warm-border)] px-5 py-4"><p className="label-th">Account directory</p><h2 id="existing-accounts-heading" className="mt-1 text-lg font-semibold text-charcoal">Existing Accounts</h2></div>{accountsQuery.isLoading ? <p className="px-5 py-8 text-sm text-neutral-500">Loading accounts...</p> : accountsQuery.isError ? <EmptyState bare tone="error" title="Could not load accounts" description="The accounts service is unavailable." /> : accountsQuery.data?.data.length ? <div className="divide-y divide-neutral-100">{accountsQuery.data.data.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><div><p className="font-semibold text-charcoal">{item.company_name}</p><p className="text-sm text-neutral-700">{item.prefix} {item.first_name} {item.last_name}</p><p className="text-xs text-neutral-500">{item.account_email} · {item.country}</p></div><Button type="button" variant="outline" size="sm" onClick={() => editAccount(item)}>Edit</Button></div>)}</div> : <EmptyState bare title="No existing accounts" description="Saved limousine accounts will appear here." />}</div></section>}

        {(activeTab === 'new-job' || (activeTab === 'edit-job' && editingJob)) && <div role="tabpanel" className="p-4">
        <section className="card p-5" aria-labelledby="new-job-heading">
          {editingJob ? (
            <div className="mb-4 space-y-3">
              {/* Delete sits at the top of the edit form, away from Save. */}
              <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="label-th">{editingJob.completed ? 'Completed job' : 'Existing job'}</p><h2 id="new-job-heading" className="mt-1 flex items-center gap-2 text-lg font-semibold text-charcoal">Edit Job{editingJob.completed && <StatusBadge status="Completed" tone="success" size="sm" />}</h2></div><div className="flex gap-2"><Button type="submit" form="lj-job-form" disabled={!activeCustomerName || !tripReady || createJob.isPending}>{createJob.isPending ? 'Saving...' : 'Save changes'}</Button><Button type="button" variant="outline" onClick={() => { const back = editingJob.completed ? 'completed' : 'existing'; stopEditingJob(); setActiveTab(back); }}>Back to jobs</Button>{/* A Completed job stays Completed — no Unassign / Delete. */}{!editingJob.completed && <><Button type="button" variant="outline" disabled={!editingJob.hasJobType} loading={unassignJob.isPending} title={editingJob.hasJobType ? 'Clear the Job type — the job becomes Unassigned' : 'Already unassigned'} onClick={() => unassignJob.mutate(editingJob.id)}>Unassign</Button><Button type="button" variant="danger" onClick={() => setConfirmDelete(true)}>Delete job</Button></>}</div></div>
              <div className="grid gap-3 sm:grid-cols-2"><Input id="lj-job-code" label="Job ID" readOnly value={editingJob.jobCode ?? '—'} />{activeCustomerName && <p className="self-end pb-2 text-sm text-neutral-500 sm:text-right">For {activeCustomerName}</p>}</div>
              {(deleteJob.isError || unassignJob.isError) && <p className="text-xs text-red-600">{deleteJob.error?.message ?? unassignJob.error?.message}</p>}
              {/* Save changes sits up here, so its result shows here too. */}
              {(createJob.isError || customerMessage) && <p role="status" className={`text-xs ${createJob.isError ? 'text-red-600' : 'text-emerald-700'}`}>{createJob.isError ? createJob.error.message : customerMessage}</p>}
            </div>
          ) : (
            <div className="mb-4 flex items-start justify-between gap-3"><div><p className="label-th">Panel 03</p><h2 id="new-job-heading" className="mt-1 text-lg font-semibold text-charcoal">New Job</h2></div>{activeCustomerName && <span className="max-w-[12rem] truncate text-sm text-neutral-500">For {activeCustomerName}</span>}</div>
          )}
          <form id="lj-job-form" onSubmit={(event) => { event.preventDefault(); setCustomerMessage(''); createJob.mutate(); }} className="grid gap-3 sm:grid-cols-2"><div className="sm:col-span-2"><CustomerAccountField text={customerText} onTextChange={setCustomerText} selected={jobAccount} onSelect={setJobAccount} onCreateAccount={startAccountFromJob} /></div><div className="sm:col-span-2"><ServiceTypeField value={job.serviceType} onChange={(serviceType) => setJob({ ...job, serviceType })} /></div>{renderPeakEvent()}<Input label={job.serviceType === 'DISPOSAL' ? 'Start date' : 'Pickup date'} required type="date" value={job.pickupDate} onChange={(event) => setJob({ ...job, pickupDate: event.target.value })} /><Input label={job.serviceType === 'DISPOSAL' ? 'Start time (24h)' : 'Pickup time (24h)'} required inputMode="numeric" maxLength={4} autoComplete="off" value={job.pickupTime} onChange={(event) => setJob({ ...job, pickupTime: event.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="HHMM eg. 1245" error={job.pickupTime.length === 4 && !hhmmToTime(job.pickupTime) ? 'Use 0000–2359' : undefined} />{job.serviceType === 'DISPOSAL' && <><Input id="lj-dropoff-date" label="End date" required type="date" min={job.pickupDate || undefined} value={job.dropoffDate ?? ''} onChange={(event) => setJob({ ...job, dropoffDate: event.target.value })} error={dropoffBeforePickup ? 'The end must be after the start' : undefined} /><Input id="lj-dropoff-time" label="End time (24h)" required inputMode="numeric" maxLength={4} autoComplete="off" value={job.dropoffTime ?? ''} onChange={(event) => setJob({ ...job, dropoffTime: event.target.value.replace(/\D/g, '').slice(0, 4) })} placeholder="0000" error={(job.dropoffTime ?? '').length === 4 && !dropoffAt ? 'Use 0000–2359' : undefined} hint={dropoffAt ? (pickupAt && job.pickupDate ? formatTimeRange(pickupAt, dropoffAt, { pickupDate: job.pickupDate, dropoffDate: job.dropoffDate }) : formatHrs(job.dropoffTime)) : undefined} />{renderMalaysiaDisposal()}</>}{renderStops('PICKUP', pickups, setPickups)}{/* A Disposal has no dropoff location. */}{job.serviceType !== 'DISPOSAL' && renderStops('DROPOFF', dropoffs, setDropoffs)}<fieldset className="sm:col-span-2 grid gap-3 rounded-lg border border-[var(--color-warm-border)] p-3 sm:grid-cols-2"><legend className="label-th px-1">Guest details</legend><Input id="lj-guest-name" label="Guest name" maxLength={200} autoComplete="off" value={job.guestName} onChange={(event) => setJob({ ...job, guestName: event.target.value })} placeholder="Name of guest to be picked up" /><Input id="lj-guest-phone" label="Guest phone No." type="tel" inputMode="tel" autoComplete="off" value={job.guestPhone} onChange={(event) => setJob({ ...job, guestPhone: event.target.value })} placeholder="" /></fieldset>{renderAdditionalItems()}<JobTypeFields value={jobType} malaysiaVehicleTypes={malaysiaOn ? MALAYSIA_VEHICLE_TYPES : undefined} onChange={(patch) => setJobType((prev) => ({ ...prev, ...patch }))} /><div className="sm:col-span-2"><Textarea label="Job notes" rows={3} value={job.notes} onChange={(event) => setJob({ ...job, notes: event.target.value })} placeholder="Route or service notes" /></div><div className="sm:col-span-2 flex items-center justify-between gap-3"><span className="text-xs text-neutral-500">{activeCustomerName ? '' : 'Select an existing account above.'}</span><div className="flex gap-2"><Button type="button" variant="outline" disabled={!jobCard} aria-expanded={showJobCard} aria-controls="lj-job-card" title={jobCard ? (editingJob ? 'Job card of this job (as last saved)' : 'Job card of the job just created') : (editingJob ? 'Save the job first' : 'Create a job first')} onClick={() => setShowJobCard((v) => !v)}>{showJobCard ? 'Hide job card' : 'Generate job card'}</Button>{/* Editing saves from the top bar (Save changes, beside Back to jobs). */}{!editingJob && <Button type="submit" disabled={!activeCustomerName || !tripReady || createJob.isPending}>{createJob.isPending ? 'Creating...' : 'Create job'}</Button>}</div></div>{(createJob.isError || customerMessage) && <p className={`sm:col-span-2 text-xs ${createJob.isError ? 'text-red-600' : 'text-emerald-700'}`}>{createJob.isError ? createJob.error.message : customerMessage}</p>}{jobCard && showJobCard && <div id="lj-job-card" className="sm:col-span-2 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-3"><div className="mb-2 flex items-center justify-between gap-3"><p className="label-th">Job card</p><Button type="button" variant="outline" size="sm" onClick={() => void copyJobCard()}>{jobCardCopied ? 'Copied' : 'Copy'}</Button></div><pre className="whitespace-pre-wrap break-words font-mono text-sm text-[var(--color-charcoal)]">{jobCard}</pre></div>}</form>
        </section>
        <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} onConfirm={() => editingJob && deleteJob.mutate(editingJob.id)} loading={deleteJob.isPending} variant="danger" title={editingJob?.jobCode ? `Delete job #${editingJob.jobCode}?` : 'Delete this job?'} description="The job is removed permanently. This cannot be undone." confirmLabel="Delete job" />
        </div>}

        {activeTab === 'existing' && <section role="tabpanel" className="p-4" aria-labelledby="existing-jobs-heading"><div className="card overflow-hidden p-0"><div className="border-b border-[var(--color-warm-border)] px-5 py-4"><p className="label-th">Limousine</p><h2 id="existing-jobs-heading" className="mt-1 text-lg font-semibold text-charcoal">Existing jobs</h2>{jobsMessage && <p role="status" className="mt-1 text-xs text-emerald-700">{jobsMessage}</p>}<JobListControls idPrefix="lj-job" value={existingFilters} onChange={setExistingFilters} /></div>{renderExistingJobs(existingJobs, existingFilters)}</div></section>}

        {/* Kept mounted (just hidden) so a half-filled Chauffeur job survives a trip to Add new Account. */}
        <div role="tabpanel" className="p-4" hidden={activeTab !== 'chauffeur-new'}><ChauffeurJobsTab view="new" onCreateAccount={startAccountFromChauffeur} linkAccount={chauffeurLinkedAccount?.tab === 'chauffeur-new' ? chauffeurLinkedAccount.account : null} /></div>
        {/* Likewise an open chauffeur edit (its unsaved changes too) until saved / Back to jobs / deleted. */}
        {editingChauffeur && <div role="tabpanel" className="p-4" hidden={activeTab !== 'chauffeur-edit'}><ChauffeurJobsTab key={editingChauffeur.id} view="edit" editing={editingChauffeur}
          editingAccount={accountsQuery.data?.data.find((a) => a.id === editingChauffeur.accountId) ?? null} onDone={stopEditingChauffeur}
          onCreateAccount={startAccountFromChauffeur} linkAccount={chauffeurLinkedAccount?.tab === 'chauffeur-edit' ? chauffeurLinkedAccount.account : null} /></div>}
        {activeTab === 'chauffeur-existing' && <div role="tabpanel" className="p-4"><ChauffeurJobsTab view="existing" onCreateAccount={startAccountFromChauffeur} onEdit={startEditChauffeur} message={chauffeurListMessage} filters={chauffeurExistingFilters} onFiltersChange={setChauffeurExistingFilters} /></div>}
        {activeTab === 'chauffeur-completed' && <div role="tabpanel" className="p-4"><ChauffeurJobsTab view="completed" onCreateAccount={startAccountFromChauffeur} onEdit={startEditChauffeur} message={chauffeurListMessage} filters={chauffeurCompletedFilters} onFiltersChange={setChauffeurCompletedFilters} /></div>}
        {activeTab === 'rates' && <div role="tabpanel" className="p-4"><DisposalRatesTab label={rateTabLabel('DISPOSAL')} /></div>}
        {activeTab === 'chauffeur-rates' && <div role="tabpanel" className="p-4"><ChauffeurRatesTab label={rateTabLabel('CHAUFFEUR')} /></div>}
        {activeTab === 'completed' &&<section role="tabpanel" className="p-4" aria-labelledby="completed-jobs-heading"><div className="card overflow-hidden p-0"><div className="border-b border-[var(--color-warm-border)] px-5 py-4"><p className="label-th">Limousine</p><h2 id="completed-jobs-heading" className="mt-1 text-lg font-semibold text-charcoal">Completed jobs</h2><JobListControls idPrefix="lj-completed" value={completedFilters} onChange={setCompletedFilters} showStatus={false} /></div>{renderExistingJobs(completedJobs, completedFilters, true)}</div></section>}
      </div>
    </div>
  );
}