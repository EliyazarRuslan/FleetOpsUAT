'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { MALAYSIA_DESTINATION_LABEL, MALAYSIA_DESTINATIONS, type MalaysiaDestination } from '@/lib/limousineTrip';
import { GENERAL_RATES_QUERY_KEY } from '../_lib/queryKeys';
import { CHAUFFEUR_RATE_FIELDS, isRateValueValid, type ChauffeurRates } from '@/lib/limousineRates';
import {
  generalRatesPayload, generalRatesValid, hoursValid, perHour, type GeneralRates, type GeneralRatesPart,
} from '../_lib/generalRates';

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}

const TH = 'border border-[var(--color-warm-border)] px-3 py-2.5 text-center font-bold text-ink';
const TD = 'border border-[var(--color-warm-border)] px-3 py-2 text-center';

function CellInput({ id, label, value, onChange, valid, prefix, suffix }: { id: string; label: string; value: string; onChange: (v: string) => void; valid: boolean; prefix?: string; suffix: string }) {
  return (
    <>
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="flex items-center justify-center gap-1">
        {prefix && <span className="text-xs text-neutral-500" aria-hidden="true">{prefix}</span>}
        <input id={id} inputMode="decimal" autoComplete="off" value={value} placeholder="—" aria-invalid={!valid} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))}
          className={`dashboard-control h-8 w-24 rounded-md border bg-surface-raised px-2 text-right text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink ${valid ? 'border-[var(--color-control-border)]' : 'border-[var(--color-danger)]'}`} />
        <span className="text-xs text-neutral-500" aria-hidden="true">{suffix}</span>
      </div>
    </>
  );
}

/** Chauffeur Hourly Rates: one row, a cell per band. `draft` set = editing. */
function ChauffeurRatesTable({ values, draft, onChange }: {
  values: GeneralRates; draft: GeneralRates | null; onChange: (key: keyof ChauffeurRates, v: string) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[36rem] border-collapse text-sm">
        <thead><tr className="bg-[var(--color-cream)]">{CHAUFFEUR_RATE_FIELDS.map((f) => <th key={f.key} scope="col" className={TH}>{f.label}</th>)}</tr></thead>
        <tbody>
          <tr className="bg-surface-raised">
            {CHAUFFEUR_RATE_FIELDS.map((f) => (
              <td key={f.key} className={TD}>
                {draft
                  ? <CellInput id={`lj-chauffeur-${f.key}`} label={`${f.label} (S$ per hour)`} prefix="S$" suffix="/ hour" value={draft.chauffeur[f.key]} valid={isRateValueValid(draft.chauffeur[f.key])} onChange={(v) => onChange(f.key, v)} />
                  : <span className={values.chauffeur[f.key] ? 'font-semibold text-ink' : 'text-neutral-400'}>{perHour(values.chauffeur[f.key])}</span>}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** One Malaysia destination: minimum booking hours and the hourly rate. */
function MalaysiaRateRow({ destination: d, values, draft, onChange }: {
  destination: MalaysiaDestination;
  values: GeneralRates;
  draft: GeneralRates | null;
  onChange: (dest: MalaysiaDestination, field: 'minHours' | 'rate', v: string) => void;
}) {
  const row = values.malaysia[d];
  const label = MALAYSIA_DESTINATION_LABEL[d];
  return (
    <tr className="bg-surface-raised">
      <th scope="row" className={`${TD} text-left font-semibold text-ink`}>{label}</th>
      <td className={TD}>
        {draft
          ? <CellInput id={`lj-my-${d}-min`} label={`${label} minimum booking (hours)`} suffix="hours" value={draft.malaysia[d].minHours} valid={hoursValid(draft.malaysia[d].minHours)} onChange={(v) => onChange(d, 'minHours', v)} />
          : <span className={row.minHours ? 'text-ink' : 'text-neutral-400'}>{row.minHours ? `${row.minHours} hours` : '—'}</span>}
      </td>
      <td className={TD}>
        {draft
          ? <CellInput id={`lj-my-${d}-rate`} label={`${label} rate (S$ per hour)`} prefix="S$" suffix="/ hour" value={draft.malaysia[d].rate} valid={isRateValueValid(draft.malaysia[d].rate)} onChange={(v) => onChange(d, 'rate', v)} />
          : <span className={row.rate ? 'font-semibold text-ink' : 'text-neutral-400'}>{perHour(row.rate)}</span>}
      </td>
    </tr>
  );
}

function MalaysiaRatesTable({ values, draft, onChange }: {
  values: GeneralRates;
  draft: GeneralRates | null;
  onChange: (dest: MalaysiaDestination, field: 'minHours' | 'rate', v: string) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[36rem] border-collapse text-sm">
        <thead>
          <tr className="bg-[var(--color-cream)]">
            <th scope="col" className={`${TH} text-left`}>Destination</th>
            <th scope="col" className={TH}>Minimum Booking</th>
            <th scope="col" className={TH}>Rate</th>
          </tr>
        </thead>
        <tbody>
          {MALAYSIA_DESTINATIONS.map((d) => <MalaysiaRateRow key={d} destination={d} values={values} draft={draft} onChange={onChange} />)}
        </tbody>
      </table>
    </div>
  );
}

/** General rates (one part): the query, the draft being edited, and Save. */
function useGeneralRatesEditor(part: GeneralRatesPart) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<GeneralRates | null>(null);
  const [message, setMessage] = useState('');

  const rates = useQuery<{ data: GeneralRates }>({
    queryKey: GENERAL_RATES_QUERY_KEY,
    queryFn: async () => readJson(await fetch('/api/limousine/general-rates')),
  });
  const saved = rates.data?.data;
  const values = draft ?? saved;

  const save = useMutation({
    mutationFn: async () => readJson(await fetch('/api/limousine/general-rates', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft ? generalRatesPayload(part, saved, draft) : saved),
    })),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: GENERAL_RATES_QUERY_KEY }); setDraft(null); setMessage('Rates saved.'); },
  });

  return {
    rates, saved, values, draft, message, save,
    valid: generalRatesValid(part, values),
    startEdit: () => { setDraft(saved ? structuredClone(saved) : null); setMessage(''); },
    cancel: () => { setDraft(null); save.reset(); },
    setChauffeur: (key: keyof ChauffeurRates, v: string) => { setDraft((d) => d && { ...d, chauffeur: { ...d.chauffeur, [key]: v } }); setMessage(''); },
    setMalaysia: (dest: MalaysiaDestination, field: 'minHours' | 'rate', v: string) => {
      setDraft((d) => d && { ...d, malaysia: { ...d.malaysia, [dest]: { ...d.malaysia[dest], [field]: v } } }); setMessage('');
    },
  };
}

type GeneralRatesEditor = ReturnType<typeof useGeneralRatesEditor>;

function EditActions({ editor }: { editor: GeneralRatesEditor }) {
  const { saved, draft, valid, save } = editor;
  if (!saved) return null;
  if (!draft) return <Button type="button" variant="outline" onClick={editor.startEdit}>Edit rates</Button>;
  return (
    <div className="flex gap-2">
      <Button type="button" variant="outline" onClick={editor.cancel}>Cancel</Button>
      <Button type="button" disabled={!valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving...' : 'Save changes'}</Button>
    </div>
  );
}

function GeneralRatesBody({ part, editor }: { part: GeneralRatesPart; editor: GeneralRatesEditor }) {
  const { rates, values, draft } = editor;
  if (rates.isLoading) return <p className="text-sm text-neutral-500">Loading rates...</p>;
  if (rates.isError) return <EmptyState bare tone="error" title="Could not load rates" description={rates.error.message} />;
  if (!values) return null;
  return part === 'chauffeur'
    ? <ChauffeurRatesTable values={values} draft={draft} onChange={editor.setChauffeur} />
    : <MalaysiaRatesTable values={values} draft={draft} onChange={editor.setMalaysia} />;
}

export default function GeneralRatesSection({ part }: { part: GeneralRatesPart }) {
  const editor = useGeneralRatesEditor(part);
  const { message, save, draft, valid } = editor;
  const headingId = `lj-general-${part}-heading`;

  return (
    <section className="space-y-3 border-b border-[var(--color-warm-border)] px-5 py-4" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id={headingId} className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-ink">{part === 'chauffeur' ? 'Chauffeur Hourly Rates' : 'Malaysia Disposal'}</h3>
        </div>
        <EditActions editor={editor} />
      </div>

      {(message || save.isError) && <p role="status" className={`text-xs ${save.isError ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'}`}>{save.error?.message ?? message}</p>}

      <GeneralRatesBody part={part} editor={editor} />
      {draft && !valid && <p className="text-xs text-[var(--status-danger-fg)]">Use SGD amounts with up to 2 decimals.</p>}
    </section>
  );
}
