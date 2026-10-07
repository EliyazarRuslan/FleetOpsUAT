'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { amountToCents } from '@/lib/limousineCharges';
import { MALAYSIA_DESTINATION_LABEL, MALAYSIA_DESTINATIONS, MALAYSIA_VEHICLE_TYPES, type MalaysiaDestination } from '@/lib/limousineTrip';
import { CHAUFFEUR_RATE_FIELDS, isRateValueValid, type ChauffeurRates, type MalaysiaRates } from '@/lib/limousineRates';

export const GENERAL_RATES_QUERY_KEY = ['limousine-general-rates'];

/** The general rates record (fc_limousine_general_rates): the chauffeur hourly
 *  rates and the Malaysia Disposal table. Each section edits its own part and
 *  saves the whole record, the other part unchanged. */
interface GeneralRates { chauffeur: ChauffeurRates; malaysia: MalaysiaRates }

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}

/** "45.00" → "S$45 per hour", '' → "—" */
function perHour(v: string): string {
  const cents = amountToCents(v);
  if (cents === null) return '—';
  return `S$${cents % 100 ? (cents / 100).toFixed(2) : cents / 100} per hour`;
}

const HOURS_RE = /^\d{1,3}(\.\d)?$/;
const hoursValid = (v: string) => v.trim() === '' || HOURS_RE.test(v.trim());
const TH = 'border border-[var(--color-warm-border)] px-3 py-2.5 text-center font-bold text-charcoal';
const TD = 'border border-[var(--color-warm-border)] px-3 py-2 text-center';

function CellInput({ id, label, value, onChange, valid, prefix, suffix }: { id: string; label: string; value: string; onChange: (v: string) => void; valid: boolean; prefix?: string; suffix: string }) {
  return (
    <>
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className="flex items-center justify-center gap-1">
        {prefix && <span className="text-xs text-neutral-500" aria-hidden="true">{prefix}</span>}
        <input id={id} inputMode="decimal" autoComplete="off" value={value} placeholder="—" aria-invalid={!valid} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))}
          className={`dashboard-control h-8 w-24 rounded-md border bg-white px-2 text-right text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal ${valid ? 'border-neutral-200' : 'border-[var(--color-danger)]'}`} />
        <span className="text-xs text-neutral-500" aria-hidden="true">{suffix}</span>
      </div>
    </>
  );
}

/** One part of the general rates — the Malaysia Disposal table (Rates →
 *  Disposal) or the Chauffeur job hourly rates (Rates → Chauffeur). */
export default function GeneralRatesSection({ part }: { part: 'malaysia' | 'chauffeur' }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<GeneralRates | null>(null);
  const [message, setMessage] = useState('');
  const headingId = `lj-general-${part}-heading`;

  const rates = useQuery<{ data: GeneralRates }>({
    queryKey: GENERAL_RATES_QUERY_KEY,
    queryFn: async () => readJson(await fetch('/api/limousine/general-rates')),
  });
  const saved = rates.data?.data;
  const values = draft ?? saved;
  const valid = Boolean(values) && (part === 'chauffeur'
    ? CHAUFFEUR_RATE_FIELDS.every((f) => isRateValueValid(values!.chauffeur[f.key]))
    : MALAYSIA_DESTINATIONS.every((d) => isRateValueValid(values!.malaysia[d].rate) && hoursValid(values!.malaysia[d].minHours)));

  const save = useMutation({
    // Only this section's part comes from the draft; the other is sent as saved.
    mutationFn: async () => readJson(await fetch('/api/limousine/general-rates', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(part === 'chauffeur' ? { ...saved, chauffeur: draft!.chauffeur } : { ...saved, malaysia: draft!.malaysia }),
    })),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: GENERAL_RATES_QUERY_KEY }); setDraft(null); setMessage('Rates saved.'); },
  });

  const setChauffeur = (key: keyof ChauffeurRates, v: string) => { setDraft((d) => d && { ...d, chauffeur: { ...d.chauffeur, [key]: v } }); setMessage(''); };
  const setMalaysia = (dest: MalaysiaDestination, field: 'minHours' | 'rate', v: string) => {
    setDraft((d) => d && { ...d, malaysia: { ...d.malaysia, [dest]: { ...d.malaysia[dest], [field]: v } } }); setMessage('');
  };

  return (
    <section className="space-y-3 border-b border-[var(--color-warm-border)] px-5 py-4" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id={headingId} className="text-sm font-bold uppercase tracking-[var(--tracking-label)] text-charcoal">{part === 'chauffeur' ? 'Chauffeur Hourly Rates' : 'Malaysia Disposal'}</h3>
          <p className="mt-0.5 text-xs text-neutral-500">
            {part === 'chauffeur'
              ? <>Minimum 8 hour jobs; hourly block charged at the rate of the time it starts in. Please edit <span className="font-semibold text-charcoal">Admin → Public Holidays</span> to auto-reflect public holiday rates.</>
              : <>Base fare for Disposal jobs marked Malaysia Disposal ({MALAYSIA_VEHICLE_TYPES.join(' or ')} only). Select Others for no minimum hours.</>}
          </p>
        </div>
        {saved && (draft ? (
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => { setDraft(null); save.reset(); }}>Cancel</Button>
            <Button type="button" disabled={!valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving...' : 'Save changes'}</Button>
          </div>
        ) : (
          <Button type="button" variant="outline" onClick={() => { setDraft(structuredClone(saved)); setMessage(''); }}>Edit rates</Button>
        ))}
      </div>

      {(message || save.isError) && <p role="status" className={`text-xs ${save.isError ? 'text-red-600' : 'text-emerald-700'}`}>{save.error?.message ?? message}</p>}

      {rates.isLoading ? <p className="text-sm text-neutral-500">Loading rates...</p>
        : rates.isError ? <EmptyState bare tone="error" title="Could not load rates" description={rates.error.message} />
        : values && (part === 'chauffeur' ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-sm">
              <thead><tr className="bg-[var(--color-cream)]">{CHAUFFEUR_RATE_FIELDS.map((f) => <th key={f.key} scope="col" className={TH}>{f.label}</th>)}</tr></thead>
              <tbody>
                <tr className="bg-white">
                  {CHAUFFEUR_RATE_FIELDS.map((f) => (
                    <td key={f.key} className={TD}>
                      {draft
                        ? <CellInput id={`lj-chauffeur-${f.key}`} label={`${f.label} (S$ per hour)`} prefix="S$" suffix="/ hour" value={draft.chauffeur[f.key]} valid={isRateValueValid(draft.chauffeur[f.key])} onChange={(v) => setChauffeur(f.key, v)} />
                        : <span className={values.chauffeur[f.key] ? 'font-semibold text-charcoal' : 'text-neutral-400'}>{perHour(values.chauffeur[f.key])}</span>}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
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
                {MALAYSIA_DESTINATIONS.map((d) => {
                  const row = values.malaysia[d];
                  return (
                    <tr key={d} className="bg-white">
                      <th scope="row" className={`${TD} text-left font-semibold text-charcoal`}>{MALAYSIA_DESTINATION_LABEL[d]}</th>
                      <td className={TD}>
                        {draft
                          ? <CellInput id={`lj-my-${d}-min`} label={`${MALAYSIA_DESTINATION_LABEL[d]} minimum booking (hours)`} suffix="hours" value={draft.malaysia[d].minHours} valid={hoursValid(draft.malaysia[d].minHours)} onChange={(v) => setMalaysia(d, 'minHours', v)} />
                          : <span className={row.minHours ? 'text-charcoal' : 'text-neutral-400'}>{row.minHours ? `${row.minHours} hours` : '—'}</span>}
                      </td>
                      <td className={TD}>
                        {draft
                          ? <CellInput id={`lj-my-${d}-rate`} label={`${MALAYSIA_DESTINATION_LABEL[d]} rate (S$ per hour)`} prefix="S$" suffix="/ hour" value={draft.malaysia[d].rate} valid={isRateValueValid(draft.malaysia[d].rate)} onChange={(v) => setMalaysia(d, 'rate', v)} />
                          : <span className={row.rate ? 'font-semibold text-charcoal' : 'text-neutral-400'}>{perHour(row.rate)}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      {draft && !valid && <p className="text-xs text-[var(--color-danger)]">Rates must be SGD with up to 2 decimals; minimum bookings are hours (e.g. 6 or 6.5).</p>}
    </section>
  );
}
