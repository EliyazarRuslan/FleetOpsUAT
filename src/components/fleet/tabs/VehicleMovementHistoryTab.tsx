'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Spinner from '@/components/ui/spinner';

interface MovementRow {
  id: string;
  vehicleNumber: string | null;
  vehicleModel: string | null;
  movement: 'RENTED_OUT' | 'RETURNED';
  customer: string | null;
  date: string | null;
  active: boolean;
  actor: string | null;
}

interface MovementResponse {
  success: boolean;
  data: MovementRow[];
  meta?: { total: number };
}

function fmtDate(v: string | null): string {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

export default function VehicleMovementHistoryTab() {
  const [search, setSearch] = useState('');

  const { data, isLoading, isError } = useQuery<MovementResponse>({
    queryKey: ['movement-history', search],
    queryFn: async () => {
      const qs = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
      const res = await fetch(`/api/fleet/movement-history${qs}`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const rows = data?.data ?? [];

  return (
    <>
      <div className="border-b border-neutral-100 px-4 py-2">
        <input
          type="text"
          aria-label="Search plate or customer"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search plate or customer..."
          className="h-8 w-full max-w-xs rounded-lg border border-neutral-200 bg-surface-raised px-3 text-xs focus:border-ink focus:outline-none"
        />
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-16"><Spinner size="sm" /></div>
      ) : isError ? (
        <div className="p-4"><EmptyState tone="error" title="Failed to load movement history" /></div>
      ) : rows.length === 0 ? (
        <div className="p-4"><EmptyState title="No movement records" description="Vehicle returns and rentals will appear here." /></div>
      ) : (
        <div className="crm-list-table rt-scroll">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-100">
                <th className="px-4 py-3 text-left label-th">Vehicle</th>
                <th className="px-4 py-3 text-left label-th">Movement</th>
                <th className="px-4 py-3 text-left label-th">Customer</th>
                <th className="px-4 py-3 text-left label-th">Date</th>
                <th className="px-4 py-3 text-left label-th">By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-[var(--status-warning-bg)]/30 transition-colors">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-ink">{r.vehicleNumber ?? '—'}</p>
                    <p className="text-xs text-neutral-400 truncate max-w-[180px]">{r.vehicleModel ?? '—'}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                        r.movement === 'RETURNED'
                          ? 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
                          : 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)]'
                      }`}
                    >
                      {r.movement === 'RETURNED' ? 'Returned' : 'Rented Out'}
                    </span>
                    {r.active && <span className="ml-1.5 text-3xs font-medium uppercase text-neutral-400">active</span>}
                  </td>
                  <td className="px-4 py-3 text-neutral-700">{r.customer ?? '—'}</td>
                  <td className="px-4 py-3 text-xs text-neutral-600">{fmtDate(r.date)}</td>
                  <td className="px-4 py-3 text-xs text-neutral-500">{r.actor ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
