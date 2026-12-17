'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import Tabs from '@/components/ui/tabs';
import type { LimousineSubcon, SubconRateValues } from '@/lib/limousineSubconRates';
import { SUBCON_PERIODS, subconChauffeur, subconModels, subconPeriodTab, subconSheetValid } from '../_lib/subconSheet';
import { SUBCONS_QUERY_KEY } from './useNewJobCosts';
import { useSubconRateSheet, type SubconRateSheet } from './useSubconRateSheet';
import { SubconChauffeurTable, SubconMalaysiaTable, SubconVehicleTable } from './SubconRateTables';

export { SUBCONS_QUERY_KEY };
export { default as SubconPicker } from './SubconPicker';

interface SubconListResponse { success: boolean; data: LimousineSubcon[] }

async function readJson<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
  if (!response.ok || result.success !== true) throw new Error(result.error ?? 'Request failed');
  return result as T;
}

/** Normal / Peak Period tabs, then Edit Charges (or Cancel / Save changes). */
function SubconSheetToolbar({ subcon, sheet, valid }: { subcon: LimousineSubcon; sheet: SubconRateSheet; valid: boolean }) {
  const { period, editing, draft, save } = sheet;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div role="tablist" aria-label={`${subcon.name} rate periods`} className="flex gap-1 border-b border-[var(--color-warm-border)]">
        {SUBCON_PERIODS.map((p) => (
          <button key={p.id} type="button" role="tab" aria-selected={period === p.id} onClick={() => sheet.setPeriod(p.id)}
            className={`interactive dashboard-touch -mb-px border-b-2 px-4 py-2.5 text-sm font-semibold ${period === p.id ? 'border-[var(--color-primary)] text-ink' : 'border-transparent text-neutral-500 hover:text-ink'}`}>
            {p.label}
          </button>
        ))}
      </div>
      {editing ? (
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={sheet.stopEditing}>Cancel</Button>
          <Button type="button" disabled={!draft || !valid || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving...' : 'Save changes'}</Button>
        </div>
      ) : (
        <Button type="button" variant="outline" onClick={sheet.startEditing}>Edit Charges</Button>
      )}
    </div>
  );
}

/** The loaded sheet: toolbar, status, then the period's three tables. */
function SubconRateSheetView({ subcon, sheet, rates }: { subcon: LimousineSubcon; sheet: SubconRateSheet; rates: SubconRateValues }) {
  const { period, editing, message, save } = sheet;
  const active = subconPeriodTab(period);
  const valid = subconSheetValid(rates);
  return (
    <div className="grid gap-3">
      <SubconSheetToolbar subcon={subcon} sheet={sheet} valid={valid} />
      {(message || save.error) && <p role="status" className={`text-xs ${save.error ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'}`}>{save.error?.message ?? message}</p>}

      <div role="tabpanel" aria-label={`${subcon.name} ${active.label}`} className="grid gap-4">
        <SubconVehicleTable rates={rates} models={subconModels(sheet.vehicleTypes, rates)} period={period} periodLabel={active.label} editing={editing} onCell={sheet.setCell} />
        <SubconMalaysiaTable malaysia={rates[active.malaysia]} period={period} periodLabel={active.label} editing={editing} onChange={sheet.setMalaysia} />
        <SubconChauffeurTable chauffeur={subconChauffeur(rates)} editing={editing} onChange={sheet.setChauffeur} />
        {editing && !valid && <p className="text-xs text-[var(--status-danger-fg)]">Use SGD amounts with up to 2 decimals, whole hours for Minimum Disposal Hours, and hours with up to 1 decimal for Malaysia minimum booking.</p>}
      </div>
    </div>
  );
}

/** One subcon's rate sheet, one period at a time — laid out like General Rates:
 *  read-only until Edit Charges, then Save changes stores the whole sheet. */
function SubconRateEditor({ subcon }: { subcon: LimousineSubcon }) {
  const sheet = useSubconRateSheet(subcon);
  if (sheet.loading) return <p className="px-1 py-6 text-sm text-neutral-500">Loading Subcon rates...</p>;
  if (sheet.loadError || !sheet.rates) return <EmptyState bare tone="error" title="Could not load Subcon rates" description={sheet.loadError?.message ?? 'Try again.'} />;
  return <SubconRateSheetView subcon={subcon} sheet={sheet} rates={sheet.rates} />;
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
    <section className="card space-y-4 p-5" aria-labelledby="lj-subcon-rates-heading">
      <div>
        <p className="label-th">Rate tables</p>
        <h2 id="lj-subcon-rates-heading" className="mt-1 text-lg font-semibold text-ink">Subcon Rates</h2>
      </div>
      {list.isLoading && <p className="text-sm text-neutral-500">Loading subcons...</p>}
      {list.isError && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{list.error.message}</p>}
      {list.isSuccess && !selected && <EmptyState bare title="No subcons" description="There are no subcons set up." />}
      {selected && (
        <>
          <Tabs items={subcons.map((subcon) => ({ id: subcon.id, label: subcon.name }))} value={selected.id} onChange={setSelectedId} ariaLabel="Subcons" />
          <SubconRateEditor key={selected.id} subcon={selected} />
        </>
      )}
    </section>
  );
}
