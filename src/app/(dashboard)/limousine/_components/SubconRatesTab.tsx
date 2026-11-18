'use client';

import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import HoldToConfirmButton from '@/components/ui/HoldToConfirmButton';
import Input from '@/components/ui/Input';
import { ADDITIONAL_CHARGES_QUERY_KEY } from './AdditionalChargesTable';
import { subconRatesKey, type SubconRatesResponse } from './useNewJobCosts';
import { FollowGeneralSection, RateMatrix, TABLE_INPUT_CLASS } from './AccountMasterRatesTab';
import { type AdditionalCharge } from '@/lib/limousineRates';
import { MALAYSIA_DESTINATIONS, MALAYSIA_DESTINATION_LABEL, type MalaysiaDestination } from '@/lib/limousineTrip';
import { additionalChargeKey, sameSubconName, SUBCON_NAME_MAX, type LimousineSubcon, type SubconRateValues } from '@/lib/limousineSubconRates';

interface SubconListResponse { success: boolean; data: LimousineSubcon[] }
interface SubconResponse { success: boolean; data: LimousineSubcon }
interface VehicleTypeResponse { success: boolean; data: { id: string; name: string }[] }
interface AdditionalChargeResponse { success: boolean; data: AdditionalCharge[] }

export const SUBCONS_QUERY_KEY = ['limousine-subcons'] as const;
const TH = 'border border-[var(--color-primary)] px-2 py-2 text-white';
const TD = 'border border-[var(--color-primary)] p-1.5';

async function readJson<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
  if (!response.ok || result.success !== true) throw new Error(result.error ?? 'Request failed');
  return result as T;
}

const decimalOnly = (value: string) => value.replace(/[^\d.]/g, '');

/** Search the subcon list; an unknown name can be added from the same box.
 *  compact: the New Job Farm-Out field (small, shows the picked name). */
export function SubconPicker({ selected, onSelect, label = 'Subcon', compact = false }: {
  selected: LimousineSubcon | null;
  onSelect: (subcon: LimousineSubcon) => void;
  label?: string;
  compact?: boolean;
}) {
  const queryClient = useQueryClient();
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
  const add = useMutation({
    mutationFn: async (name: string) => readJson<SubconResponse>(await fetch('/api/limousine/subcons', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }),
    })),
    onSuccess: (result) => {
      pick(result.data);
      void queryClient.invalidateQueries({ queryKey: SUBCONS_QUERY_KEY });
    },
  });

  const subcons = list.data?.data ?? [];
  const query = text.trim();
  const matches = query ? subcons.filter((subcon) => subcon.name.toLowerCase().includes(query.toLowerCase())) : subcons;
  const canAdd = Boolean(query) && list.isSuccess && !subcons.some((subcon) => sameSubconName(subcon.name, query));
  const choices: ({ kind: 'subcon'; subcon: LimousineSubcon } | { kind: 'add' })[] = [
    ...matches.map((subcon) => ({ kind: 'subcon' as const, subcon })),
    ...(canAdd ? [{ kind: 'add' as const }] : []),
  ];
  const activeIndex = Math.min(active, Math.max(choices.length - 1, 0));

  function pick(subcon: LimousineSubcon) {
    onSelect(subcon);
    setText(subcon.name);
    setOpen(false);
    setActive(0);
  }

  function choose(index: number) {
    const choice = choices[index];
    if (!choice) return;
    if (choice.kind === 'subcon') pick(choice.subcon);
    else if (!add.isPending) add.mutate(query);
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
        onChange={(event) => { setText(event.target.value); setOpen(true); setActive(0); add.reset(); }}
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
          {choices.map((choice, index) => (
            <li key={choice.kind === 'subcon' ? choice.subcon.id : 'add'} id={`${listId}-${index}`} role="option"
              aria-selected={index === activeIndex}
              // mousedown, not click — fires before the input's blur closes the list.
              onMouseDown={(event) => { event.preventDefault(); choose(index); }}
              onMouseEnter={() => setActive(index)}
              className={`cursor-pointer px-3 py-2 text-sm ${index === activeIndex ? 'bg-amber-50' : ''} ${choice.kind === 'add' ? 'border-t border-[var(--color-warm-border)] font-semibold text-charcoal' : 'text-charcoal'}`}>
              {choice.kind === 'subcon'
                ? <>{choice.subcon.name}{selected?.id === choice.subcon.id && <span className="ml-2 text-xs text-neutral-500">(selected)</span>}</>
                : <>+ Add &ldquo;{query}&rdquo; as a new subcon</>}
            </li>
          ))}
        </ul>
      )}
      {list.isLoading && <p className="mt-1 text-xs text-neutral-500">Loading subcons...</p>}
      {list.isError && <p role="alert" className="mt-1 text-sm text-[var(--color-danger)]">{list.error.message}</p>}
      {add.isPending && <p className="mt-1 text-xs text-neutral-500">Adding subcon...</p>}
      {add.isError && <p role="alert" className="mt-1 text-sm text-[var(--color-danger)]">{add.error.message}</p>}
      {open && query && !choices.length && list.isSuccess && <p className="mt-1 text-xs text-neutral-500">No subcon matches.</p>}
    </div>
  );
}

function SubconRateEditor({ subcon }: { subcon: LimousineSubcon }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<SubconRateValues | null>(null);
  const details = useQuery<SubconRatesResponse>({
    queryKey: subconRatesKey(subcon.id),
    queryFn: async () => readJson(await fetch(`/api/limousine/subcons/${encodeURIComponent(subcon.id)}`)),
  });
  const vehicles = useQuery<VehicleTypeResponse>({
    queryKey: ['limousine-options', 'VEHICLE_TYPE'],
    queryFn: async () => readJson(await fetch('/api/limousine/options?kind=VEHICLE_TYPE')),
  });
  const additional = useQuery<AdditionalChargeResponse>({
    queryKey: ADDITIONAL_CHARGES_QUERY_KEY,
    queryFn: async () => readJson(await fetch('/api/limousine/additional-charges')),
  });

  const rates = draft ?? details.data?.data.rates ?? null;
  const save = useMutation({
    mutationFn: async () => readJson(await fetch(`/api/limousine/subcons/${encodeURIComponent(subcon.id)}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rates }),
    })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: subconRatesKey(subcon.id) });
      setDraft(null);
    },
  });

  if (details.isLoading || vehicles.isLoading || additional.isLoading) return <p className="text-sm text-neutral-500">Loading Subcon rates...</p>;
  const loadError = details.error ?? vehicles.error ?? additional.error;
  if (loadError || !rates) return <p role="alert" className="text-sm text-[var(--color-danger)]">{loadError?.message ?? 'Could not load Subcon rates'}</p>;

  const models = Array.from(new Set([
    ...(vehicles.data?.data ?? []).map((vehicle) => vehicle.name),
    ...rates.standard.map((row) => row.vehicleType),
    ...rates.peak.map((row) => row.vehicleType),
  ])).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  // The Disposal-side Additional charges (Chauffeur rows belong to Chauffeur rates).
  const charges = (additional.data?.data ?? []).filter((charge) => !charge.code?.startsWith('CHAUFFEUR_'));

  const update = (next: SubconRateValues) => { setDraft(next); save.reset(); };

  function setMalaysia(destination: MalaysiaDestination, field: 'minHours' | 'rate', value: string) {
    update({ ...rates!, malaysia: { ...rates!.malaysia, [destination]: { ...rates!.malaysia[destination], [field]: value } } });
  }

  function setCharge(code: string, value: string) {
    const current = rates!.additionalCharges.find((charge) => charge.code === code) ?? { code, charge: '', description: '' };
    update({ ...rates!, additionalCharges: [...rates!.additionalCharges.filter((charge) => charge.code !== code), { ...current, charge: value }] });
  }

  return (
    <div className="space-y-4 rounded-lg border border-[var(--color-warm-border)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-charcoal">{subcon.name}</h3>
        <div className="flex flex-wrap items-center gap-3">
          {(save.error || save.isSuccess) && <p role="status" className={`text-sm ${save.error ? 'text-[var(--color-danger)]' : 'text-[var(--color-success)]'}`}>{save.error?.message ?? 'Subcon rates saved.'}</p>}
          <HoldToConfirmButton variant="primary" onConfirm={() => save.mutate()} loading={save.isPending}
            label={save.isPending ? 'Saving...' : 'Hold to save Subcon rates - 3s'} progressClassName="bg-black/25" />
        </div>
      </div>
      <RateMatrix title="Normal Period" rows={rates.standard} models={models} followGeneral={false} placeholder=""
        setRows={(rows) => update({ ...rates, standard: rows })} />
      <RateMatrix title="Peak Period" rows={rates.peak} models={models} followGeneral={false} placeholder=""
        setRows={(rows) => update({ ...rates, peak: rows })} />
      <FollowGeneralSection title="Malaysia Disposal">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] border-collapse text-sm text-white">
            <thead><tr className="bg-black">
              <th scope="col" className={`${TH} text-left`}>Destination</th>
              <th scope="col" className={TH}>Minimum booking (hours)</th>
              <th scope="col" className={TH}>Rate / hour</th>
            </tr></thead>
            <tbody>{MALAYSIA_DESTINATIONS.map((destination) => (
              <tr key={destination} className="bg-[var(--color-charcoal)]">
                <th scope="row" className={`${TH} text-left font-semibold`}>{MALAYSIA_DESTINATION_LABEL[destination]}</th>
                <td className={TD}>
                  <Input aria-label={`${MALAYSIA_DESTINATION_LABEL[destination]} minimum booking hours`} inputSize="sm" inputMode="decimal"
                    className={TABLE_INPUT_CLASS} value={rates.malaysia[destination].minHours}
                    onChange={(event) => setMalaysia(destination, 'minHours', decimalOnly(event.target.value))} />
                </td>
                <td className={TD}>
                  <Input aria-label={`${MALAYSIA_DESTINATION_LABEL[destination]} rate per hour`} inputSize="sm" inputMode="decimal"
                    className={TABLE_INPUT_CLASS} value={rates.malaysia[destination].rate}
                    onChange={(event) => setMalaysia(destination, 'rate', decimalOnly(event.target.value))} />
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </FollowGeneralSection>
      <FollowGeneralSection title="Additional charges">
        {charges.length === 0 ? <p className="px-3 py-2 text-sm text-white">No Additional charges in General Rates yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-sm text-white">
              <thead><tr className="bg-black">
                <th scope="col" className={`${TH} text-left`}>Item</th>
                <th scope="col" className={TH}>Charge</th>
              </tr></thead>
              <tbody>{charges.map((charge) => {
                const key = additionalChargeKey(charge);
                return (
                  <tr key={key} className="bg-[var(--color-charcoal)]">
                    <th scope="row" className={`${TH} text-left font-semibold`}>{charge.item}</th>
                    <td className={TD}>
                      <Input aria-label={`${charge.item} subcon charge`} inputSize="sm" inputMode="decimal" className={TABLE_INPUT_CLASS}
                        value={rates.additionalCharges.find((item) => item.code === key)?.charge ?? ''}
                        onChange={(event) => setCharge(key, decimalOnly(event.target.value))} />
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
      </FollowGeneralSection>
    </div>
  );
}

/** Rates → Subcon Rates: what each outside limousine company charges us. */
export default function SubconRatesTab() {
  const [selected, setSelected] = useState<LimousineSubcon | null>(null);
  return (
    <section className="limousine-rates card space-y-4 p-5" aria-labelledby="lj-subcon-rates-heading">
      <div>
        <p className="label-th">Rate tables</p>
        <h2 id="lj-subcon-rates-heading" className="mt-1 text-lg font-semibold text-charcoal">Subcon Rates</h2>
      </div>
      <SubconPicker selected={selected} onSelect={setSelected} />
      {selected
        ? <SubconRateEditor key={selected.id} subcon={selected} />
        : <EmptyState bare title="Pick a subcon" description="Search for a subcon to see and edit its rates, or type a new name to add one." />}
    </section>
  );
}
