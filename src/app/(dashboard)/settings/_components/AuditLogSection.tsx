'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import SettingsSection from '@/components/settings/SettingsSection';
import { ErrorBanner, TableRowSkeleton, MobileCardSkeleton } from './skeletons';

const ACTION_COLOR: Record<string, string> = {
  CREATE: 'bg-emerald-100 text-emerald-700',
  UPDATE: 'bg-amber-100 text-amber-700',
  DELETE: 'bg-red-100 text-red-700',
};

const AUDIT_MODULES = ['detailing', 'fleet-listing', 'accidents', 'replacements', 'vep', 'obu', 'my-vep', 'vehicle-keys', 'car-track', 'avp', 'recalls', 'cce-assignment', 'fmp', 'lta'] as const;

/** Paginated audit log viewer with module + free-text filters. */
export default function AuditLogSection() {
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [page, setPage] = useState(1);

  const params = new URLSearchParams({ page: String(page) });
  if (search) params.set('q', search);
  if (moduleFilter) params.set('module', moduleFilter);

  const { data, isLoading, isError, error, refetch } = useQuery<{ success: boolean; data: Record<string, unknown>[]; meta: { total: number; page: number; totalPages: number } }>({
    queryKey: ['audit-log', search, moduleFilter, page],
    queryFn: async () => {
      const res = await fetch(`/api/audit?${params}`);
      if (!res.ok) throw new Error('Failed to load audit log');
      return res.json();
    },
  });

  const logs = data?.data ?? [];
  const meta = data?.meta ?? { total: 0, page: 1, totalPages: 0 };
  const errorMsg = isError ? (error instanceof Error ? error.message : 'Failed to load audit log') : null;

  return (
    <SettingsSection
      eyebrow="Activity"
      title="Audit Log"
      description="Track every data change by user, module, and field. Useful for diagnosing edits and compliance reviews."
      toolbar={
        <>
          <input
            type="text"
            aria-label="Search audit log"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search user, record, field..."
            className="flex-1 min-w-0 h-9 sm:h-8 rounded-lg border border-neutral-200 px-3 text-xs focus:border-charcoal focus:outline-none"
          />
          <select
            value={moduleFilter}
            onChange={(e) => { setModuleFilter(e.target.value); setPage(1); }}
            className="h-9 sm:h-8 w-full sm:w-auto min-w-0 rounded-lg border border-neutral-200 px-2 text-xs"
          >
            <option value="">All modules</option>
            {AUDIT_MODULES.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <span className="text-xs text-neutral-400 shrink-0">{isLoading && !data ? '— entries' : `${meta.total.toLocaleString()} entries`}</span>
        </>
      }
    >
      {errorMsg && !isLoading && (
        <ErrorBanner message={errorMsg} onRetry={() => refetch()} />
      )}

      {errorMsg ? null : isLoading && !data ? (
        <div className="card overflow-hidden p-0">
          <div className="hidden md:block" aria-busy="true" aria-label="Loading audit entries">
            {Array.from({ length: 8 }).map((_, i) => (
              <TableRowSkeleton key={i} cols={6} />
            ))}
          </div>
          <div className="md:hidden" aria-busy="true" aria-label="Loading audit entries">
            {Array.from({ length: 6 }).map((_, i) => (
              <MobileCardSkeleton key={i} />
            ))}
          </div>
        </div>
      ) : logs.length === 0 ? (
        <EmptyState
          title={search || moduleFilter ? 'No audit entries match your filters' : 'No audit entries yet'}
          description={search || moduleFilter ? 'Try clearing the search or selecting a different module.' : 'Changes will appear here as users edit data.'}
        />
      ) : (
      <div className="card overflow-hidden p-0">
        {/* Mobile stacked entry list */}
        <div className="md:hidden divide-y divide-neutral-100">
          {logs.map((log) => (
            <div key={String(log.id)} className="px-4 py-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-charcoal">{String(log.user_name)}</span>
                <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${ACTION_COLOR[String(log.action)] || 'bg-neutral-100'}`}>{String(log.action)}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-neutral-500">
                <span>{String(log.module)}</span>
                {String(log.field_name) && String(log.field_name) !== '—' && (
                  <>
                    <span className="text-neutral-300">/</span>
                    <span>{String(log.field_name)}</span>
                  </>
                )}
              </div>
              {String(log.new_value) && String(log.new_value) !== '—' && (
                <p className="text-xs text-neutral-700 truncate" title={String(log.new_value)}>{String(log.new_value)}</p>
              )}
              {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
              <p className="text-xs text-neutral-400" suppressHydrationWarning>{new Date(String(log.created_at)).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
            </div>
          ))}
        </div>

        {/* Desktop / Tablet table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-neutral-50/80">
                <th className="px-3 py-2 text-left label-th whitespace-nowrap">Time</th>
                <th className="px-3 py-2 text-left label-th whitespace-nowrap">User</th>
                <th className="px-3 py-2 text-left label-th whitespace-nowrap">Action</th>
                <th className="px-3 py-2 text-left label-th whitespace-nowrap">Module</th>
                <th className="px-3 py-2 text-left label-th whitespace-nowrap">Record</th>
                <th className="px-3 py-2 text-left label-th whitespace-nowrap">Field</th>
                <th className="px-3 py-2 text-left label-th whitespace-nowrap">New Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {logs.map((log) => (
                <tr key={String(log.id)} className="hover:bg-neutral-50/50">
                  {/* react-doctor-disable-next-line react-doctor/rendering-hydration-mismatch-time -- locale formatting of a server-provided ISO string; element already suppresses hydration warning */}
                  <td className="px-3 py-2 text-neutral-500 whitespace-nowrap" suppressHydrationWarning>{new Date(String(log.created_at)).toLocaleString('en-SG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  <td className="px-3 py-2 font-medium text-charcoal whitespace-nowrap">{String(log.user_name)}</td>
                  <td className="px-3 py-2"><span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${ACTION_COLOR[String(log.action)] || 'bg-neutral-100'}`}>{String(log.action)}</span></td>
                  <td className="px-3 py-2 text-neutral-600 whitespace-nowrap">{String(log.module)}</td>
                  <td className="px-3 py-2 text-neutral-500 font-mono text-xs max-w-[120px] truncate" title={String(log.record_id)}>{String(log.record_id).substring(0, 16)}</td>
                  <td className="px-3 py-2 text-neutral-600 whitespace-nowrap">{String(log.field_name || '—')}</td>
                  <td className="px-3 py-2 text-neutral-700 max-w-[200px] truncate" title={String(log.new_value || '')}>{String(log.new_value || '—')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {meta.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-neutral-500">{((page - 1) * 50) + 1}–{Math.min(page * 50, meta.total)} of {meta.total}</p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} className="rounded-lg border border-neutral-200 px-3 py-1 text-xs disabled:opacity-40 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal">Prev</button>
            <span className="text-xs text-neutral-500">{page}/{meta.totalPages}</span>
            <button type="button" onClick={() => setPage(p => Math.min(meta.totalPages, p + 1))} disabled={page >= meta.totalPages} className="rounded-lg border border-neutral-200 px-3 py-1 text-xs disabled:opacity-40 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal">Next</button>
          </div>
        </div>
      )}
    </SettingsSection>
  );
}
