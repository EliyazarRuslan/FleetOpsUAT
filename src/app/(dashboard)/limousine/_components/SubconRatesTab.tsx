'use client';

import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { SUBCONS_QUERY_KEY, subconRatesKey, type SubconRatesResponse } from './useNewJobCosts';
import { cellText, RATE_TD, RATE_TH, RateInput } from './RatesPanel';
import { CHAUFFEUR_RATE_FIELDS, isRateFieldValueValid, type ChauffeurRateKey, type ChauffeurRates } from '@/lib/limousineRates';
import { MALAYSIA_DESTINATIONS, MALAYSIA_DESTINATION_LABEL, type MalaysiaDestination } from '@/lib/limousineTrip';
import {
  emptySubconRowValues, SUBCON_NAME_MAX, SUBCON_RATE_FIELDS,
  type LimousineSubcon, type SubconRateFieldKey, type SubconRateValues, type SubconRowValues,
} from '@/lib/limousineSubconRates';

interface SubconListResponse { success: boolean; data: LimousineSubcon[] }
interface VehicleTypeResponse { success: boolean; data: { id: string; name: string }[] }

export { SUBCONS_QUERY_KEY };

async function readJson<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
  if (!response.ok || result.success !== true) throw new Error(result.error ?? 'Request failed');
  return result as T;
}

/** Search the subcon list and pick one. The list is fixed — no new subcons are
 *  added from here. compact: the New Job Farm-Out field (small, shows the picked name). */
export function SubconPicker({ selected, onSelect, label = 'Subcon', compact = false }: {
  selected: LimousineSubcon | null;
  onSelect: (subcon: LimousineSubcon) => void;
  label?: string;
  compact?: boolean;
}) {
  const inputId = useId();
  const listId = `${inputId}-list`;
  const [text, setText] = useState(selected?.name ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  // A closed box shows the picked subcon; follow selection changes made from outside.
  const selectedName = selected?.name ?? '';
  const [syncedName, setSyncedName] = useState(selectedName);
  if (!open && selectedName !== syncedName) {
    setSyncedName(selectedName);
    setText(selectedName);
  }
  function close() {
    setOpen(false);
    setText(selectedName);
  }
  const list = useQuery<SubconListResponse>({
    queryKey: SUBCONS_QUERY_KEY,
    queryFn: async () => readJson(await fetch('/api/limousine/subcons')),
  });
  const subcons = list.data?.data ?? [];
  const query = text.trim();
  const choices = query ? subcons.filter((subcon) => subcon.name.toLowerCase().includes(query.toLowerCase())) : subcons;
  const activeIndex = Math.min(active, Math.max(choices.length - 1, 0));

  function pick(subcon: LimousineSubcon) {
    onSelect(subcon);
    setText(subcon.name);
    setOpen(false);
    setActive(0);
  }

  function choose(index: number) {
    const choice = choices[index];
    if (choice) pick(choice);
  }

  return (
    <div className={`relative ${compact ? 'flex min-w-0 flex-col gap-1.5' : 'max-w-md'}`}>
      <label htmlFor={inputId} className={compact ? 'label-th !text-2xs' : 'label-th'}>{label}</label>
      <input
        id={inputId}
        role="combobox"
        aria-expanded={open && choices.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && choices.length ? `${listId}-${activeIndex}` : undefined}
        autoComplete="off"
        maxLength={SUBCON_NAME_MAX}
        value={compact && !open ? selected?.name ?? text : text}
        placeholder={compact ? 'Search subcons' : selected ? `${selected.name} — search to switch` : 'Search subcons'}
        onChange={(event) => { setText(event.target.value); setOpen(true); setActive(0); }}
        onFocus={() => {
          setOpen(true);
          if (!text && selected) setText(selected.name);
        }}
        onBlur={close}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive((activeIndex + 1) % Math.max(choices.length, 1)); }
          else if (event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); setActive((activeIndex - 1 + choices.length) % Math.max(choices.length, 1)); }
          else if (event.key === 'Enter' && open) { event.preventDefault(); choose(activeIndex); }
          else if (event.key === 'Escape') close();
        }}
        className={`dashboard-control w-full rounded-lg border border-neutral-200 bg-white text-neutral-900 placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1 ${compact ? 'h-8 px-2 !text-xs' : 'mt-1 h-9 px-3 text-sm'}`}
      />
      {open && choices.length > 0 && (
        <ul id={listId} role="listbox" aria-label="Subcons" className="absolute left-0 right-0 z-30 mt-1 max-h-60 overflow-y-auto rounded-lg border border-[var(--color-warm-border)] bg-white shadow-lg">
          {choices.map((subcon, index) => (
            <li key={subcon.id} id={`${listId}-${index}`} role="option"
              aria-selected={index === activeIndex}
              // mousedown, not click — fires before the input's blur closes the list.
              onMouseDown={(event) => { event.preventDefault(); choose(index); }}
              onMouseEnter={() => setActive(index)}
              className={`cursor-pointer px-3 py-2 text-sm text-charcoal ${index === activeIndex ? 'bg-amber-50' : ''}`}>
              {subcon.name}{selected?.id === subcon.id && <span className="ml-2 text-xs text-neutral-500">(selected)</span>}
            </li>
          ))}
        </ul>
      )}
      {list.isLoading && <p className="mt-1 text-xs text-neutral-500">Loading subcons...</p>}
      {list.isError && <p role="alert" className="mt-1 text-sm text-[var(--color-danger)]">{list.error.message}</p>}
      {open && query && !choices.length && list.isSuccess && <p className="mt-1 text-xs text-neutral-500">No subcon matches.</p>}
    </div>
  );
}

type Period = 'standard' | 'peak';
const PERIODS: { id: Period; label: string; malaysia: 'malaysia' | 'peakMalaysia' }[] = [
  { id: 'standard', label: 'Normal Period', malaysia: 'malaysia' },
  { id: 'peak', label: 'Peak Period', malaysia: 'peakMalaysia' },
];
const MONEY = { kind: 'money' } as const;
/** Malaysia minimum booking: hours with up to 1 decimal ("5", "4.5"). */
const MALAYSIA_HOURS_RE = /^\d{1,3}(\.\d)?$/;
const malaysiaHoursText = (v: string) => (v.trim() ? `${v.trim()} hr${v.trim() === '1' ? '' : 's'}` : '—');
const BLANK_CHAUFFEUR = Object.fromEntries(CHAUFFEUR_RATE_FIELDS.map((f) => [f.key, ''])) as ChauffeurRates;

/** One subcon's rate sheet, one period at a time — laid out like General Rates:
 *  read-only until Edit Charges, then Save changes stores the whole sheet. */
function SubconRateEditor({ subcon }: { subcon: LimousineSubcon }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<SubconRateValues | null>(null);
  const [period, setPeriod] = useState<Period>('standard');
  const [message, setMessage] = useState('');
  const details = useQuery<SubconRatesResponse>({
    queryKey: subconRatesKey(subcon.id),
    queryFn: async () => readJson(await fetch(`/api/limousine/subcons/${encodeURIComponent(subcon.id)}`)),
  });
  const vehicles = useQuery<VehicleTypeResponse>({
    queryKey: ['limousine-options', 'VEHICLE_TYPE'],
    queryFn: async () => readJson(await fetch('/api/limousine/options?kind=VEHICLE_TYPE')),
  });

  const rates = draft ?? details.data?.data.rates ?? null;
  const save = useMutation({
    mutationFn: async () => readJson(await fetch(`/api/limousine/subcons/${encodeURIComponent(subcon.id)}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rates }),
    })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: subconRatesKey(subcon.id) });
      setDraft(null);
      setEditing(false);
      setMessage(`${subcon.name} rates saved.`);
    },
  });

  if (details.isLoading || vehicles.isLoading) return <p className="px-1 py-6 text-sm text-neutral-500">Loading Subcon rates...</p>;
  const loadError = details.error ?? vehicles.error;
  if (loadError || !rates) return <EmptyState bare tone="error" title="Could not load Subcon rates" description={loadError?.message ?? 'Try again.'} />;

  const models = Array.from(new Set([
    ...(vehicles.data?.data ?? []).map((vehicle) => vehicle.name),
    ...rates.standard.map((row) => row.vehicleType),
    ...rates.peak.map((row) => row.vehicleType),
  ])).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  const active = PERIODS.find((p) => p.id === period)!;
  const malaysia = rates[active.malaysia];
  const chauffeur = rates.chauffeur ?? BLANK_CHAUFFEUR;
  const rowOf = (set: Period, model: string): SubconRowValues =>
    rates[set].find((row) => row.vehicleType.toLowerCase() === model.toLowerCase())?.values ?? emptySubconRowValues();

  const valid = PERIODS.every((p) => rates[p.id].every((row) => SUBCON_RATE_FIELDS.every((f) => isRateFieldValueValid(f, row.values[f.key]))))
    && PERIODS.every((p) => MALAYSIA_DESTINATIONS.every((d) => {
      const cell = rates[p.malaysia][d];
      return (!cell.minHours.trim() || MALAYSIA_HOURS_RE.test(cell.minHours.trim())) && isRateFieldValueValid(MONEY, cell.rate);
    }))
    && CHAUFFEUR_RATE_FIELDS.every((f) => isRateFieldValueValid(MONEY, chauffeur[f.key]));

  const update = (next: SubconRateValues) => { setDraft(next); setMessage(''); save.reset(); };

  function setCell(model: string, key: SubconRateFieldKey, value: string) {
    const current = rates![period];
    const values = { ...rowOf(period, model), [key]: value };
    const others = current.filter((row) => row.vehicleType.toLowerCase() !== model.toLowerCase());
    update({ ...rates!, [period]: [...others, { vehicleType: model, values }] });
  }

  function setMalaysia(destination: MalaysiaDestination, field: 'minHours' | 'rate', value: string) {
    update({ ...rates!, [active.malaysia]: { ...malaysia, [destination]: { ...malaysia[destination], [field]: value } } });
  }

  function setChauffeur(key: ChauffeurRateKey, value: string) {
    update({ ...rates!, chauffeur: { ...chauffeur, [key]: value } });
  }

  function stopEditing() { setEditing(false); setDraft(null); save.reset(); }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label={`${subcon.name} rate periods`} className="flex gap-1 border-b border-[var(--color-warm-border)]">
          {PERIODS.map((p) => (
            <button key={p.id} type="button" role="tab" aria-selected={period === p.id} onClick={() => setPeriod(p.id)}
              className={`interactive -mb-px border-b-2 px-4 py-2.5 text-sm font-semibold ${period === p.id ? 'border-[var(--color-primary)] text-charcoal' : 'border-transparent text-neutral-500 hover:text-charcoal'}`}>
              {p.label}
            </button>
          ))}
        </div>
        {editing ? (
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={stopEditing}>Cancel</Button>
            <Button type="button" disabled={!draft || !valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving...' : 'Save changes'}</Button>
          </div>
        ) : (
          <Button type="button" variant="outline" onClick={() => { setEditing(true); setMessage(''); }}>Edit Charges</Button>
        )}
      </div>
      {(message || save.error) && <p role="status" className={`text-xs ${save.error ? 'text-red-600' : 'text-emerald-700'}`}>{save.error?.message ?? message}</p>}

      <div role="tabpanel" aria-label={`${subcon.name} ${active.label}`} className="grid gap-4">
        <section aria-labelledby={`lj-subcon-${period}-heading`}>
          <h3 id={`lj-subcon-${period}-heading`} className="pb-2 text-sm font-bold uppercase tracking-[var(--tracking-label)] text-charcoal">{active.label}</h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[64rem] border-collapse text-sm">
              <thead>
                <tr className="bg-[var(--color-cream)]">
                  <th scope="col" className={`${RATE_TH} text-left`}>Vehicle Type</th>
                  {SUBCON_RATE_FIELDS.map((f) => <th key={f.key} scope="col" className={`${RATE_TH} text-center`}>{f.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {models.map((model) => {
                  const values = rowOf(period, model);
                  return (
                    <tr key={model} className="bg-white">
                      <th scope="row" className={`${RATE_TD} px-3 text-left font-semibold text-charcoal`}>{model}</th>
                      {SUBCON_RATE_FIELDS.map((f) => (
                        <td key={f.key} className={`${RATE_TD} text-center`}>
                          {editing
                            ? <RateInput id={`lj-subcon-${period}-${model}-${f.key}`} label={`${active.label} ${model} — ${f.label}`} field={f} value={values[f.key]} onChange={(v) => setCell(model, f.key, v)} />
                            : <span className={values[f.key] ? 'font-medium text-charcoal' : 'text-neutral-400'}>{cellText(f, values[f.key])}</span>}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby={`lj-subcon-${period}-malaysia-heading`}>
          <h3 id={`lj-subcon-${period}-malaysia-heading`} className="pb-2 text-sm font-bold uppercase tracking-[var(--tracking-label)] text-charcoal">Malaysia Disposal — {active.label}</h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-sm">
              <thead>
                <tr className="bg-[var(--color-cream)]">
                  <th scope="col" className={`${RATE_TH} text-left`}>Destination</th>
                  <th scope="col" className={`${RATE_TH} text-center`}>Minimum booking (hours)</th>
                  <th scope="col" className={`${RATE_TH} text-center`}>Rate / hour</th>
                </tr>
              </thead>
              <tbody>
                {MALAYSIA_DESTINATIONS.map((destination) => {
                  const label = MALAYSIA_DESTINATION_LABEL[destination];
                  const cell = malaysia[destination];
                  const hoursOk = !cell.minHours.trim() || MALAYSIA_HOURS_RE.test(cell.minHours.trim());
                  return (
                    <tr key={destination} className="bg-white">
                      <th scope="row" className={`${RATE_TD} px-3 text-left font-semibold text-charcoal`}>{label}</th>
                      <td className={`${RATE_TD} text-center`}>
                        {editing ? (
                          <div className="flex items-center justify-center gap-1">
                            <label htmlFor={`lj-subcon-${period}-${destination}-hours`} className="sr-only">{`${active.label} ${label} minimum booking hours`}</label>
                            <input id={`lj-subcon-${period}-${destination}-hours`} inputMode="decimal" autoComplete="off" placeholder="—" value={cell.minHours} aria-invalid={!hoursOk}
                              onChange={(e) => setMalaysia(destination, 'minHours', e.target.value.replace(/[^\d.]/g, ''))}
                              className={`dashboard-control h-8 w-16 rounded-md border bg-white px-2 text-right text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal ${hoursOk ? 'border-neutral-200' : 'border-[var(--color-danger)]'}`} />
                            <span className="text-xs text-neutral-500" aria-hidden="true">hrs</span>
                          </div>
                        ) : <span className={cell.minHours ? 'font-medium text-charcoal' : 'text-neutral-400'}>{malaysiaHoursText(cell.minHours)}</span>}
                      </td>
                      <td className={`${RATE_TD} text-center`}>
                        {editing
                          ? <RateInput id={`lj-subcon-${period}-${destination}-rate`} label={`${active.label} ${label} rate per hour`} field={MONEY} value={cell.rate} onChange={(v) => setMalaysia(destination, 'rate', v)} />
                          : <span className={cell.rate ? 'font-medium text-charcoal' : 'text-neutral-400'}>{cellText(MONEY, cell.rate)}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
        <section aria-labelledby="lj-subcon-chauffeur-heading">
          <h3 id="lj-subcon-chauffeur-heading" className="pb-2 text-sm font-bold uppercase tracking-[var(--tracking-label)] text-charcoal">Chauffeur Hourly Rates</h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-sm">
              <thead>
                <tr className="bg-[var(--color-cream)]">
                  {CHAUFFEUR_RATE_FIELDS.map((f) => <th key={f.key} scope="col" className={`${RATE_TH} text-center`}>{f.label}</th>)}
                </tr>
              </thead>
              <tbody>
                <tr className="bg-white">
                  {CHAUFFEUR_RATE_FIELDS.map((f) => (
                    <td key={f.key} className={`${RATE_TD} text-center`}>
                      {editing
                        ? <RateInput id={`lj-subcon-chauffeur-${f.key}`} label={`Chauffeur ${f.label} (S$ per hour)`} field={MONEY} value={chauffeur[f.key]} onChange={(v) => setChauffeur(f.key, v)} />
                        : <span className={chauffeur[f.key] ? 'font-medium text-charcoal' : 'text-neutral-400'}>{chauffeur[f.key] ? `${cellText(MONEY, chauffeur[f.key])} / hour` : cellText(MONEY, '')}</span>}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        {editing && !valid && <p className="text-xs text-[var(--color-danger)]">Use SGD amounts with up to 2 decimals, whole hours for Minimum Disposal Hours, and hours with up to 1 decimal for Malaysia minimum booking.</p>}
      </div>
    </div>
  );
}

/** Rates → Subcon Rates: what each outside limousine company charges us — one
 *  tab per subcon, then Normal / Peak Period. */
export default function SubconRatesTab() {
  const list = useQuery<SubconListResponse>({
    queryKey: SUBCONS_QUERY_KEY,
    queryFn: async () => readJson(await fetch('/api/limousine/subcons')),
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const subcons = [...(list.data?.data ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  const selected = subcons.find((subcon) => subcon.id === selectedId) ?? subcons[0] ?? null;

  return (
    <section className="limousine-rates card space-y-4 p-5" aria-labelledby="lj-subcon-rates-heading">
      <div>
        <p className="label-th">Rate tables</p>
        <h2 id="lj-subcon-rates-heading" className="mt-1 text-lg font-semibold text-charcoal">Subcon Rates</h2>
      </div>
      {list.isLoading && <p className="text-sm text-neutral-500">Loading subcons...</p>}
      {list.isError && <p role="alert" className="text-sm text-[var(--color-danger)]">{list.error.message}</p>}
      {list.isSuccess && !selected && <EmptyState bare title="No subcons" description="There are no subcons set up." />}
      {selected && (
        <>
          <div role="tablist" aria-label="Subcons" className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-[var(--color-warm-border)] bg-[var(--color-charcoal)] p-1">
            {subcons.map((subcon) => (
              <button key={subcon.id} type="button" role="tab" aria-selected={selected.id === subcon.id} onClick={() => setSelectedId(subcon.id)}
                className={`interactive whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-bold uppercase tracking-[var(--tracking-label)] transition-colors ${selected.id === subcon.id ? 'limousine-selected-tab bg-white text-[var(--color-charcoal)]' : 'text-neutral-300 hover:bg-charcoal-light hover:text-white'}`}>
                {subcon.name}
              </button>
            ))}
          </div>
          <SubconRateEditor key={selected.id} subcon={selected} />
        </>
      )}
    </section>
  );
}
