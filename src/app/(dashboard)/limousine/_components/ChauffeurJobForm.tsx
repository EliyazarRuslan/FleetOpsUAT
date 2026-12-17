'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import HoldToConfirmButton from '@/components/ui/HoldToConfirmButton';
import Input from '@/components/ui/Input';
import StatusBadge from '@/components/ui/StatusBadge';
import Textarea from '@/components/ui/textarea';
import { CHAUFFEUR_LOCATION_MAX, CHAUFFEUR_NOTES_MAX, chauffeurAssignee, chauffeurJobStatus, type ChauffeurJob } from '@/lib/chauffeurJobs';
import { fetchCheckedJson, jsonInit } from '../_lib/limoFetch';
import { CHAUFFEUR_JOBS_QUERY_KEY } from '../_lib/queryKeys';
import { JOB_STATUS_TONE } from '../_lib/statusStyle';
import {
  ASSIGNMENT_TYPES, chauffeurFormFacts, chauffeurFormOf, chauffeurJobPayload, emptyChauffeurForm, endTimeError, endTimeHint,
  type ChauffeurFormFacts, type ChauffeurFormState,
} from '../_lib/chauffeurJobForm';
import CustomerAccountField, { type CustomerAccount } from './CustomerAccountField';
import OptionPickerField from './OptionPickerField';
import { SubconPicker } from './SubconRatesTab';
import SubconQuotes from './SubconQuotes';
import NewJobCostSummary from './NewJobCostSummary';
import ChoiceRadioGroup from './ChoiceRadioGroup';
import { useChauffeurCosts } from './useChauffeurCosts';

const YES_NO = [{ value: true, label: 'Yes' }, { value: false, label: 'No' }];
const SEGMENTED = 'inline-flex h-10 w-fit rounded-md [&>button:first-child]:rounded-l-md [&>button:last-child]:rounded-r-md border border-[var(--color-warm-border)] bg-surface-raised';

type Patch = (patch: Partial<ChauffeurFormState>) => void;

/** A chauffeur-jobs write; rejects with the server's error. */
async function chauffeurRequest(url: string, init: RequestInit): Promise<{ data: ChauffeurJob }> {
  const data = await fetchCheckedJson<{ success?: boolean; error?: string; data: ChauffeurJob }>(url, 'Request failed', init);
  if (data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}

/** Save (create or update), Delete and Unassign for the form's job. */
function useChauffeurJobActions({ editing, onDone, onCreated, onUnassigned }: {
  editing?: ChauffeurJob; onDone?: (message: string) => void; onCreated: (jobCode: string) => void; onUnassigned: () => void;
}) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: CHAUFFEUR_JOBS_QUERY_KEY });
  const jobUrl = `/api/chauffeur-jobs/${editing?.id ?? ''}`;
  const save = useMutation({
    mutationFn: (payload: ReturnType<typeof chauffeurJobPayload>) =>
      chauffeurRequest(editing ? jobUrl : '/api/chauffeur-jobs', jsonInit(editing ? 'PUT' : 'POST', payload)),
    onSuccess: async (data: { data: ChauffeurJob }) => {
      await refresh();
      if (editing) { onDone?.(`Saved chauffeur job #${data.data.jobCode}${chauffeurJobStatus(data.data) === 'COMPLETED' ? ' — still Completed' : ''}.`); return; }
      onCreated(data.data.jobCode);
    },
  });
  const remove = useMutation({
    mutationFn: () => chauffeurRequest(jobUrl, { method: 'DELETE' }),
    onSuccess: async () => { await refresh(); onDone?.(`Chauffeur job #${editing?.jobCode ?? ''} deleted.`); },
  });
  // Unassign — blank the saved driver; the job reads Unassigned until one is set again.
  const unassign = useMutation({
    mutationFn: () => chauffeurRequest(`${jobUrl}/unassign`, { method: 'POST' }),
    onSuccess: async () => { onUnassigned(); await refresh(); },
  });
  return { save, remove, unassign, error: save.error ?? remove.error ?? unassign.error };
}

type JobActions = ReturnType<typeof useChauffeurJobActions>;

/** Editing: Job ID, Completed badge, and Save / Back / Unassign / Delete. */
function EditHeader({ editing, ready, actions, onDone }: { editing: ChauffeurJob; ready: boolean; actions: JobActions; onDone?: (message: string) => void }) {
  const { save, remove, unassign } = actions;
  // A Completed job can still be edited — it stays Completed (no Unassign / Delete).
  const completed = chauffeurJobStatus(editing) === 'COMPLETED';
  const assigned = Boolean(chauffeurAssignee(editing)) && !unassign.isSuccess;
  const who = editing.jobType === 'OUTSOURCE' ? 'subcon' : 'driver';
  return (
    <div className="lg:col-span-2 flex flex-wrap items-end justify-between gap-3">
      <div className="flex items-end gap-3">
        <Input id="cj-job-code" className="w-48" label="Job ID" readOnly value={editing.jobCode} />
        {completed && <span className="pb-2"><StatusBadge status="Completed" tone={JOB_STATUS_TONE.COMPLETED} size="sm" /></span>}
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={!ready || save.isPending}>{save.isPending ? 'Saving...' : 'Save changes'}</Button>
        <Button type="button" variant="outline" onClick={() => onDone?.('')}>Back to jobs</Button>
        {!completed && <>
          <Button type="button" variant="outline" disabled={!assigned} loading={unassign.isPending}
            title={assigned ? `Clear the ${who} — the job becomes Unassigned` : 'Already unassigned'} onClick={() => unassign.mutate()}>Unassign</Button>
          <HoldToConfirmButton onConfirm={() => remove.mutate()} loading={remove.isPending} />
        </>}
      </div>
    </div>
  );
}

const digits4 = (v: string) => v.replace(/\D/g, '').slice(0, 4);

/** Left column: account, customer, date, times and location. */
function JobFields({ form, facts, set, accountMissing, savedAccountName }: {
  form: ChauffeurFormState; facts: ChauffeurFormFacts; set: Patch; accountMissing: boolean; savedAccountName: string;
}) {
  return (
    <div className="grid content-start gap-3">
      <CustomerAccountField text={form.accountText} onTextChange={(t) => set({ accountText: t })} selected={form.account} onSelect={(a) => set({ account: a })} />
      {accountMissing && <p className="text-xs text-[var(--status-warning-fg)]">The saved account ({savedAccountName || 'none'}) was not found — select the customer account again.</p>}
      <Input id="cj-customer-name" label="Customer name" maxLength={200} autoComplete="off" value={form.customerName} onChange={(e) => set({ customerName: e.target.value })} placeholder="" />
      <Input id="cj-customer-phone" label="Customer phone No." type="tel" inputMode="tel" autoComplete="off" value={form.customerPhone} onChange={(e) => set({ customerPhone: e.target.value })} placeholder="" />
      <Input id="cj-date" label="Job date" required type="date" value={form.jobDate} onChange={(e) => set({ jobDate: e.target.value })} />
      <Input id="cj-start" label="Start time (24h)" required inputMode="numeric" maxLength={4} autoComplete="off" placeholder="HHMM" value={form.startTime}
        onChange={(e) => set({ startTime: digits4(e.target.value) })}
        error={form.startTime.length === 4 && !facts.start ? 'Use 0000–2359' : undefined} />
      <Input id="cj-end" label="End time (24h)" required inputMode="numeric" maxLength={4} autoComplete="off" placeholder="HHMM" value={form.endTime}
        onChange={(e) => set({ endTime: digits4(e.target.value) })}
        error={endTimeError(form, facts)} hint={endTimeHint(form, facts)} />
      <Input id="cj-location" label="Location" maxLength={CHAUFFEUR_LOCATION_MAX} autoComplete="off" value={form.location} onChange={(e) => set({ location: e.target.value })} placeholder="Reporting location" />
    </div>
  );
}

/** Right column: Assignment Type, driver or subcon, Entering Malaysia, then the costs. */
function AssignmentAndCosts({ form, facts, set }: { form: ChauffeurFormState; facts: ChauffeurFormFacts; set: Patch }) {
  const { farmOut } = facts;
  const costs = useChauffeurCosts(facts.costFacts, farmOut ? form.subcon?.id ?? null : null, { compareSubcons: farmOut });
  const subconName = form.subcon?.name ?? null;
  return (
    <div className="grid content-start gap-3">
      <section aria-labelledby="cj-assignment-heading" className="grid content-start gap-3 rounded-lg border border-[var(--color-warm-border)] p-3">
        <div className="grid gap-1.5">
          <h3 id="cj-assignment-heading" className="label-th">Assignment Type</h3>
          <ChoiceRadioGroup labelledBy="cj-assignment-heading" className={SEGMENTED} buttonPadding="px-4" options={ASSIGNMENT_TYPES} value={form.jobType} onChange={(jobType) => set({ jobType })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {farmOut
            ? <SubconPicker label="Sub-Con" selected={form.subcon} onSelect={(subcon) => set({ subcon })} />
            : <OptionPickerField kind="DRIVER" required={false} value={form.driverName} onChange={(v) => set({ driverName: v })} />}
          <div className="flex flex-col gap-1.5">
            <span id="cj-malaysia" className="label-th">Chauffeur Entering Malaysia</span>
            <ChoiceRadioGroup labelledBy="cj-malaysia" className={SEGMENTED} buttonPadding="px-4" options={YES_NO} value={form.enteringMalaysia} onChange={(enteringMalaysia) => set({ enteringMalaysia })} />
          </div>
        </div>
        {farmOut && <SubconQuotes charges={costs.charges} quotes={costs.subconQuotes} selectedId={form.subcon?.id ?? null} onSelect={(subcon) => set({ subcon })}
          emptyText="Add the account, job date, start and end time to compare subcon prices." />}
      </section>
      <NewJobCostSummary charges={costs.charges} subconCost={costs.subconCost} farmOut={farmOut} subconName={subconName}
        emptyText="Add the account, job date, start and end time to price the job." subconEmptyText="Add the job date, start and end time to price the subcon cost." />
    </div>
  );
}

/** The New / Edit Chauffeur Job form. */
export default function ChauffeurJobForm({ editing, editingAccount, onDone }: {
  editing?: ChauffeurJob; editingAccount?: CustomerAccount | null; onDone?: (message: string) => void;
}) {
  const [form, setForm] = useState<ChauffeurFormState>(() => (editing ? chauffeurFormOf(editing, editingAccount ?? null) : emptyChauffeurForm));
  const [message, setMessage] = useState('');
  const set: Patch = (patch) => { setForm((f) => ({ ...f, ...patch })); setMessage(''); };
  const facts = chauffeurFormFacts(form);
  const actions = useChauffeurJobActions({
    editing, onDone,
    onCreated: (jobCode) => { setForm(emptyChauffeurForm); setMessage(`Chauffeur job #${jobCode} created.`); },
    onUnassigned: () => {
      setForm((f) => ({ ...f, driverName: '', subcon: null }));
      setMessage(`Job unassigned — ${editing?.jobType === 'OUTSOURCE' ? 'subcon' : 'driver'} cleared.`);
    },
  });
  const { save, error } = actions;
  const submit = () => { if (facts.ready) save.mutate(chauffeurJobPayload(form, facts.start, facts.end)); };

  return (
    <form className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {editing && <EditHeader editing={editing} ready={facts.ready} actions={actions} onDone={onDone} />}
      {/* Wide screens: the job on the left, Assignment Type + Costs on the right. */}
      <JobFields form={form} facts={facts} set={set} accountMissing={Boolean(editing && !editingAccount && !form.account)} savedAccountName={editing?.accountName ?? ''} />
      <AssignmentAndCosts form={form} facts={facts} set={set} />
      <div className="lg:col-span-2"><Textarea label="Job notes" rows={3} maxLength={CHAUFFEUR_NOTES_MAX} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="" /></div>
      {!editing && (
        <div className="lg:col-span-2 flex justify-end">
          <Button type="submit" disabled={!facts.ready || save.isPending}>{save.isPending ? 'Creating...' : 'Create job'}</Button>
        </div>
      )}
      {(message || error) && <p role="status" className={`lg:col-span-2 text-xs ${error ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'}`}>{error?.message ?? message}</p>}
    </form>
  );
}
