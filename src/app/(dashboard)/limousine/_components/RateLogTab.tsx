'use client';

import { fmtMoney } from '@/lib/format/number';
import { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ErrorState from '@/components/ui/ErrorState';
import EmptyState from '@/components/ui/EmptyState';
import Select from '@/components/ui/Select';
import { formatJobDateTimeOfInstant } from '@/lib/limousineTrip';
import { fetchCheckedJson } from '../_lib/limoFetch';
import { rateLogCountText, rateLogEmptyText, rateLogSuggestions } from '../_lib/rateLogView';
import { RATE_LOG_SOURCE_LABEL, RATE_LOG_SOURCES, type RateLogEntry, type RateLogSource } from '@/lib/limousineRateLog';

interface RateLogResponse { data: RateLogEntry[]; more: boolean; items: string[] }

const PAGE = 200;
const TH = 'border border-[var(--color-warm-border)] px-3 py-2.5 text-left font-bold text-ink';
const TD = 'border border-[var(--color-warm-border)] px-3 py-2 align-top';
const SOURCE_OPTIONS = [{ value: '', label: 'General and Subcon Rates' }, ...RATE_LOG_SOURCES.map((s) => ({ value: s, label: RATE_LOG_SOURCE_LABEL[s] }))];

const whenText = formatJobDateTimeOfInstant;

/** The search, applied a moment after typing stops. */
function useSettled<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

/** Item path with its last part (the rate changed) in bold. */
function ItemPath({ path }: { path: string }) {
  const cut = path.lastIndexOf(' - ');
  return cut < 0 ? <span className="font-semibold text-ink">{path}</span>
    : <>{path.slice(0, cut + 3)}<span className="font-semibold text-ink">{path.slice(cut + 3)}</span></>;
}

/** One page of the log for a settled search + Rates filter. */
function useRateLog(q: string, source: RateLogSource | '', limit: number) {
  return useQuery<RateLogResponse>({
    queryKey: ['limousine-rate-log', q, source, limit],
    queryFn: async () => {
      const params = new URLSearchParams({ q, limit: String(limit) });
      if (source) params.set('source', source);
      const json = await fetchCheckedJson<RateLogResponse & { success?: boolean; error?: string }>(`/api/limousine/rate-log?${params}`, 'Unable to load the Rate Log');
      if (json.success === false) throw new Error(json.error || 'Unable to load the Rate Log');
      return json;
    },
    placeholderData: (previous) => previous,
  });
}

/** "Search item changed" with logged-item suggestions under it. */
function RateLogSearchField({ query, items, onQueryChange }: { query: string; items: readonly string[]; onQueryChange: (q: string) => void }) {
  const [suggesting, setSuggesting] = useState(false);
  const listId = useId();
  const suggestions = suggesting ? rateLogSuggestions(items, query) : [];
  return (
    <div className="relative min-w-[18rem] flex-1">
      <label htmlFor="lj-rate-log-search" className="mb-1.5 block text-sm font-medium text-ink">Search item changed</label>
      <input id="lj-rate-log-search" type="search" role="combobox" aria-expanded={suggestions.length > 0} aria-controls={listId} aria-autocomplete="list"
        className="dashboard-control h-10 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        placeholder="e.g. General Rates - Normal Period - 44-Seater - Transfer Standard"
        value={query} maxLength={400}
        onChange={(e) => { onQueryChange(e.target.value); setSuggesting(true); }}
        onFocus={() => setSuggesting(true)}
        onBlur={() => setSuggesting(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') setSuggesting(false); }} />
      {suggestions.length > 0 && (
        <ul id={listId} role="listbox" aria-label="Logged items" className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border border-[var(--color-warm-border)] bg-surface-overlay py-1 shadow-[var(--shadow-overlay)]">
          {suggestions.map((p) => (
            <li key={p} role="option" aria-selected={false}
              className="cursor-pointer px-3 py-1.5 text-sm text-neutral-700 hover:bg-[var(--color-muted-bg)] hover:text-ink"
              // mousedown, so the pick lands before the field's blur closes the list
              onMouseDown={(e) => { e.preventDefault(); onQueryChange(p); setSuggesting(false); }}>
              {p}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Audit entries keep the text recorded at save time. Only format monetary cells.
function rateLabel(value: string) {
  const amount = /^S\$(-?\d+\.\d{2})$/.exec(value);
  return amount ? fmtMoney(amount[1]) : value;
}

function RateLogTable({ rows }: { rows: RateLogEntry[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[52rem] border-collapse text-sm">
        <thead>
          <tr className="bg-[var(--color-cream)]">
            <th scope="col" className={`${TH} w-44`}>When</th>
            <th scope="col" className={`${TH} w-40`}>Changed by</th>
            <th scope="col" className={TH}>Item changed</th>
            <th scope="col" className={`${TH} w-32`}>Before</th>
            <th scope="col" className={`${TH} w-32`}>After</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="bg-surface-raised">
              <td className={`${TD} whitespace-nowrap`}>{whenText(r.changedAt)}</td>
              <td className={TD}>{r.changedBy || '—'}</td>
              <td className={TD}><ItemPath path={r.path} /></td>
              <td className={`${TD} whitespace-pre-wrap`}>{rateLabel(r.oldValue) || <span className="text-neutral-500">Not set</span>}</td>
              <td className={`${TD} whitespace-pre-wrap font-semibold`}>{rateLabel(r.newValue) || <span className="font-normal text-neutral-500">Not set</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Loading / error / empty, else the count, the table and "Show older changes". */
function RateLogResults({ log, q, filtered, onShowOlder }: {
  log: ReturnType<typeof useRateLog>; q: string; filtered: boolean; onShowOlder: () => void;
}) {
  const rows = log.data?.data ?? [];
  const more = Boolean(log.data?.more);
  if (log.isLoading) return <p className="text-sm text-neutral-500">Loading the Rate Log…</p>;
  if (log.isError) return <ErrorState bare role="alert" what="the Rate Log" title="Could not load the Rate Log" error={log.error} onRetry={log.refetch} />;
  if (rows.length === 0) return <EmptyState bare {...rateLogEmptyText(filtered)} />;
  return (
    <>
      <p className="mb-2 text-xs text-neutral-500" role="status">{rateLogCountText(rows.length, more, q)}</p>
      <RateLogTable rows={rows} />
      {more && (
        <div className="mt-3">
          <Button type="button" variant="outline" disabled={log.isFetching} onClick={onShowOlder}>{log.isFetching ? 'Loading…' : 'Show older changes'}</Button>
        </div>
      )}
    </>
  );
}

/** Limousine → Rates → Rate Log: every change to General Rates and Subcon Rates,
 *  cell by cell (before → after, who, when), newest first, with an item search. */
export default function RateLogTab() {
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<RateLogSource | ''>('');
  const [shown, setShown] = useState({ key: '', limit: PAGE });
  const q = useSettled(query.trim());

  // A new search starts from the newest page again.
  const searchKey = `${source}|${q}`;
  const limit = shown.key === searchKey ? shown.limit : PAGE;
  const log = useRateLog(q, source, limit);

  return (
    <section className="card overflow-hidden p-0" aria-labelledby="lj-rate-log-heading">
      <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
        <p className="label-th">Rates history</p>
        <h2 id="lj-rate-log-heading" className="text-lg font-bold text-ink">Rate Log</h2>
      </div>

      <div className="flex flex-wrap items-end gap-3 border-b border-[var(--color-warm-border)] px-5 py-4">
        <RateLogSearchField query={query} items={log.data?.items ?? []} onQueryChange={setQuery} />
        <Select id="lj-rate-log-source" className="w-64" label="Rates" options={SOURCE_OPTIONS} value={source} onChange={(e) => setSource(e.target.value as RateLogSource | '')} />
        {(query || source) && <Button type="button" variant="outline" onClick={() => { setQuery(''); setSource(''); }}>Clear</Button>}
      </div>

      <div className="px-5 py-4">
        <RateLogResults log={log} q={q} filtered={Boolean(q || source)} onShowOlder={() => setShown({ key: searchKey, limit: limit + PAGE })} />
      </div>
    </section>
  );
}
