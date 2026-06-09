'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import Spinner from '@/components/ui/spinner';

interface PoolVehicle {
  id: string;
  vehicle: string | null;
  makeModel: string | null;
  colour: string | null;
  status: string | null;
  allocation: string | null;
  location: string | null;
  ord: string | null;
  carParkLocation: string | null;
}

interface PoolResponse {
  success: boolean;
  data: PoolVehicle[];
}

interface Props {
  sourceVehicleNumber: string;
  onClose: () => void;
}

export default function AssignReplacementModal({ sourceVehicleNumber, onClose }: Props) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const { data, isLoading, isError } = useQuery<PoolResponse>({
    queryKey: ['replacements', 'Available'],
    queryFn: async () => {
      const res = await fetch(`/api/fleet/replacements?status=Available`);
      if (!res.ok) throw new Error('Failed to load pool');
      return res.json();
    },
  });

  const assignMutation = useMutation({
    mutationFn: async (poolId: string) => {
      const res = await fetch('/api/fleet/replacements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: poolId, replacementFor: sourceVehicleNumber }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Assign failed');
      return json.data;
    },
    onSuccess: (_data, _poolId) => {
      queryClient.invalidateQueries({ queryKey: ['replacements'] });
      queryClient.invalidateQueries({ queryKey: ['command-center'] });
      queryClient.invalidateQueries({ queryKey: ['detailing'] });
      toast.success(`Assigned replacement to ${sourceVehicleNumber}`);
      onClose();
    },
    onError: (err: Error) => {
      toast.error(err.message);
    },
  });

  const all = data?.data ?? [];
  const q = search.trim().toLowerCase();
  const rows = q
    ? all.filter((v) =>
        [v.vehicle, v.makeModel, v.colour, v.allocation, v.location, v.carParkLocation]
          .some((f) => (f ?? '').toLowerCase().includes(q)),
      )
    : all;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/50 px-4 pt-16 pb-8 animate-fade-in sm:pt-20"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="assign-replacement-title"
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-2xl animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        role="document"
      >
        <div className="border-b-[3px] border-[var(--color-primary)] bg-[var(--color-band-bg)] px-5 py-4 text-[var(--color-band-fg)]">
          <p className="font-display text-xs font-bold uppercase tracking-eyebrow text-[var(--color-primary)]">
            Assign Replacement
          </p>
          <h2 id="assign-replacement-title" className="font-display mt-1 text-xl font-semibold tracking-tight">
            for {sourceVehicleNumber}
          </h2>
        </div>

        <div className="px-5 py-3 border-b border-neutral-200 bg-neutral-50">
          <input
            type="text"
            aria-label="Search replacement pool vehicles"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vehicle, model, colour, location..."
            className="h-8 w-full rounded-lg border border-neutral-200 bg-white px-3 text-xs focus:border-charcoal focus:outline-none"
          />
          <p className="mt-1.5 text-xs text-neutral-500">
            Showing {rows.length} available · pool status = Available
          </p>
        </div>

        <div className="max-h-[60vh] overflow-y-auto">
          {isLoading ? (
            <div className="flex items-center justify-center py-12"><Spinner size="sm" /></div>
          ) : isError ? (
            <div className="px-5 py-8 text-center text-sm text-red-600">Failed to load pool</div>
          ) : rows.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-neutral-500">
              No available replacement vehicles match
            </div>
          ) : (
            <ul className="divide-y divide-neutral-100">
              {rows.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-amber-50/40">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-charcoal text-sm">{v.vehicle || '—'}</span>
                      {v.allocation && (
                        <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-xs text-neutral-600">{v.allocation}</span>
                      )}
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                        Available
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-500">
                      {v.makeModel && <span>{v.makeModel}</span>}
                      {v.colour && <span>{v.colour}</span>}
                      {(v.carParkLocation || v.location) && <span>📍 {v.carParkLocation || v.location}</span>}
                      {v.ord && <span>ORD: {v.ord}</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => assignMutation.mutate(v.id)}
                    disabled={assignMutation.isPending}
                    className="interactive shrink-0 inline-flex items-center gap-1 rounded-md bg-[var(--color-primary)] px-3 py-1.5 text-xs font-bold text-black hover:bg-[var(--color-primary-dark)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40"
                  >
                    {assignMutation.isPending ? 'Assigning…' : 'Assign'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-neutral-200 bg-neutral-50 px-5 py-3 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="interactive rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-600 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
