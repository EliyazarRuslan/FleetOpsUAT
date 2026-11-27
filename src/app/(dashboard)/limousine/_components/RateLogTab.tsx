'use client';

import { useEffect, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import Select from '@/components/ui/Select';
import { matchesRateLogSearch, RATE_LOG_SOURCE_LABEL, RATE_LOG_SOURCES, rateLogSearchTokens, type RateLogEntry, type RateLogSource } from '@/lib/limousineRateLog';

interface RateLogResponse { data: RateLogEntry[]; more: boolean; items: string[] }

const PAGE = 200;
const SUGGESTIONS_MAX = 10;
const TH = 'border border-[var(--color-warm-border)] px-3 py-2.5 text-left font-bold text-charcoal';
const TD = 'border border-[var(--color-warm-border)] px-3 py-2 align-top';
const SOURCE_OPTIONS = [{ value: '', label: 'General and Subcon Rates' }, ...RATE_LOG_SOURCES.map((s) => ({ value: s, label: RATE_LOG_SOURCE_LABEL[s] }))];

const whenText = (iso: string) => new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
}).format(new Date(iso));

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
  return cut < 0 ? <span className="font-semibold text-charcoal">{path}</span>
    : <>{path.slice(0, cut + 3)}<span className="font-semibold text-charcoal">{path.slice(cut + 3)}</span></>;
}

/** Limousine → Rates → Rate Log: every change to General Rates and Subcon Rates,
 *  cell by cell (before → after, who, when), newest first, with an item search. */
export default function RateLogTab() {
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<RateLogSource | ''>('');
  const [shown, setShown] = useState({ key: '', limit: PAGE });
  const [suggesting, setSuggesting] = useState(false);
  const q = useSettled(query.trim());
  const listId = useId();

  // A new search starts from the newest page again.
  const searchKey = `${source}|${q}`;
  const limit = shown.key === searchKey ? shown.limit : PAGE;

  const log = useQuery<RateLogResponse>({
    queryKey: ['limousine-rate-log', q, source, limit],
    queryFn: async () => {
      const params = new URLSearchParams({ q, limit: String(limit) });
      if (source) params.set('source', source);
      const res = await fetch(`/api/limousine/rate-log?${params}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) throw new Error(json.error || 'Unable to load the Rate Log');
      return json;
    },
    placeholderData: (previous) => previous,
  });

  const tokens = rateLogSearchTokens(query);
  const suggestions = suggesting && query.trim().length >= 2
    ? (log.data?.items ?? []).filter((p) => matchesRateLogSearch(p, tokens) && p.toLowerCase() !== query.trim().toLowerCase()).slice(0, SUGGESTIONS_MAX)
    : [];
  const rows = log.data?.data ?? [];

  return (
    <section className="limousine-rates card overflow-hidden p-0" aria-labelledby="lj-rate-log-heading">
      <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
        <p className="label-th">Rates history</p>
        <h2 id="lj-rate-log-heading" className="text-lg font-bold text-charcoal">Rate Log</h2>
      </div>

      <div className="flex flex-wrap items-end gap-3 border-b border-[var(--color-warm-border)] px-5 py-4">
        <div className="relative min-w-[18rem] flex-1">
          <label htmlFor="lj-rate-log-search" className="mb-1.5 block text-sm font-medium text-charcoal">Search item changed</label>
          <input id="lj-rate-log-search" type="search" role="combobox" aria-expanded={suggestions.length > 0} aria-controls={listId} aria-autocomplete="list"
            className="dashboard-control h-9 w-full rounded-md border bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
            placeholder="e.g. General Rates - Normal Period - 44-Seater - Transfer Standard"
            value={query} maxLength={400}
            onChange={(e) => { setQuery(e.target.value); setSuggesting(true); }}
            onFocus={() => setSuggesting(true)}
            onBlur={() => setSuggesting(false)}
            onKeyDown={(e) => { if (e.key === 'Escape') setSuggesting(false); }} />
          {suggestions.length > 0 && (
            <ul id={listId} role="listbox" aria-label="Logged items" className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border border-[var(--color-primary)] bg-neutral-700 py-1 shadow-lg">
              {suggestions.map((p) => (
                <li key={p} role="option" aria-selected={false}
                  className="cursor-pointer px-3 py-1.5 text-sm hover:bg-neutral-600"
                  // mousedown, so the pick lands before the field's blur closes the list
                  onMouseDown={(e) => { e.preventDefault(); setQuery(p); setSuggesting(false); }}>
                  {p}
                </li>
              ))}
            </ul>
          )}
        </div>
        <Select id="lj-rate-log-source" className="w-64" label="Rates" options={SOURCE_OPTIONS} value={source} onChange={(e) => setSource(e.target.value as RateLogSource | '')} />
        {(query || source) && <Button type="button" variant="outline" onClick={() => { setQuery(''); setSource(''); }}>Clear</Button>}
      </div>

      <div className="px-5 py-4">
        {log.isLoading ? <p className="text-sm text-neutral-500">Loading the Rate Log…</p>
          : log.isError ? <EmptyState bare tone="error" title="Could not load the Rate Log" description={log.error.message} />
          : rows.length === 0 ? <EmptyState bare title={q || source ? 'No changes match' : 'No rate changes logged yet'} description={q || source ? 'Try fewer words, or another Rates filter.' : 'Changes saved in General Rates or Subcon Rates will appear here.'} />
          : (
            <>
              <p className="mb-2 text-xs text-neutral-500" role="status">{rows.length}{log.data?.more ? '+' : ''} change{rows.length === 1 ? '' : 's'}{q ? ` matching “${q}”` : ''}, newest first.</p>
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
                      <tr key={r.id} className="bg-white">
                        <td className={`${TD} whitespace-nowrap`}>{whenText(r.changedAt)}</td>
                        <td className={TD}>{r.changedBy || '—'}</td>
                        <td className={TD}><ItemPath path={r.path} /></td>
                        <td className={`${TD} whitespace-pre-wrap`}>{r.oldValue || <span className="text-neutral-400">Not set</span>}</td>
                        <td className={`${TD} whitespace-pre-wrap font-semibold`}>{r.newValue || <span className="font-normal text-neutral-400">Not set</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {log.data?.more && (
                <div className="mt-3">
                  <Button type="button" variant="outline" disabled={log.isFetching} onClick={() => setShown({ key: searchKey, limit: limit + PAGE })}>{log.isFetching ? 'Loading…' : 'Show older changes'}</Button>
                </div>
              )}
            </>
          )}
      </div>
    </section>
  );
}
