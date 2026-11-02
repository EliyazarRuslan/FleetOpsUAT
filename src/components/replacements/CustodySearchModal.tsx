'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Dialog from '@/components/ui/Dialog';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import { formatDate } from '@/lib/utils';

/**
 * Driver Custody search — summons tracing for CCEs.
 *
 * A CCE gets a summons dated e.g. 14:32, enters the vehicle number and that
 * instant, and sees exactly who had physical custody. Custody legs are opened
 * ("Drive Out") and closed ("Returned HQ") from the mobile app; this screen is
 * read-only. Backed by GET /api/fleet/custody.
 */

interface CustodyRow {
  id: number;
  vehicleNo: string;
  driverName: string;
  mobileUserId: string | null;
  jobId: string | null;
  /** Human-readable context for the job the leg belongs to. */
  job: { detailId: string | null; vehicleNumber: string | null; jobDate: string | null } | null;
  purpose: string;
  outAt: string;
  inAt: string | null;
  notes: string | null;
}

interface CustodyResponse {
  success: boolean;
  data: CustodyRow[];
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

interface SearchParams {
  vehicle: string;
  at: string;
}

function fmtTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return `${formatDate(iso)} · ${d.toLocaleTimeString('en-SG', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Singapore',
  })}`;
}

export default function CustodySearchModal({ isOpen, onClose }: Props) {
  const [vehicle, setVehicle] = useState('');
  const [at, setAt] = useState('');
  // Holds the last submitted query — the fetch runs only after Search, never
  // on every keystroke, so a partial plate never hits the endpoint.
  const [submitted, setSubmitted] = useState<SearchParams | null>(null);

  const { data, isLoading, isError, isFetching } = useQuery<CustodyResponse>({
    queryKey: ['fleet-custody', submitted?.vehicle, submitted?.at],
    enabled: isOpen && submitted != null,
    queryFn: async () => {
      const params = new URLSearchParams({ vehicle: submitted!.vehicle });
      if (submitted!.at) params.set('at', submitted!.at);
      const res = await fetch(`/api/fleet/custody?${params}`);
      if (!res.ok) throw new Error('Failed to load custody records');
      return res.json();
    },
  });

  const rows = data?.data ?? [];

  const submit = () => {
    const v = vehicle.trim();
    if (!v) return;
    setSubmitted({ vehicle: v, at: at.trim() });
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      variant="modal"
      size="xl"
      ariaLabel="Driver Custody"
      header={
        <div>
          <p className="label-section text-neutral-400">Replacement Pool</p>
          <h2 className="text-lg font-semibold text-ink">Driver Custody</h2>
          <p className="text-xs text-neutral-500 mt-0.5">
            Trace who physically drove a vehicle — enter the plate and the time on a summons
          </p>
        </div>
      }
    >
      <div className="px-6 py-4 space-y-4">
        {/* Search form */}
        <form
          className="flex flex-col sm:flex-row sm:items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="flex-1 min-w-0">
            <label htmlFor="custody-vehicle" className="label-section text-neutral-400">
              Vehicle number
            </label>
            <Input
              id="custody-vehicle"
              type="text"
              placeholder="e.g. SMU2422M"
              value={vehicle}
              onChange={(e) => setVehicle(e.target.value)}
              className="mt-1"
              required
            />
          </div>
          <div className="flex-1 min-w-0">
            <label htmlFor="custody-at" className="label-section text-neutral-400">
              At time (optional)
            </label>
            <Input
              id="custody-at"
              type="datetime-local"
              value={at}
              onChange={(e) => setAt(e.target.value)}
              className="mt-1"
            />
          </div>
          <Button type="submit" variant="primary" size="md" disabled={!vehicle.trim()}>
            Search
          </Button>
        </form>
        <p className="text-xs text-neutral-400">
          Leave the time blank to see every custody leg for the vehicle, newest first.
        </p>

        {/* Body */}
        {submitted == null ? (
          <EmptyState
            title="Search to trace custody"
            description="Enter a vehicle number to see who has driven it out via the mobile app."
          />
        ) : isLoading || isFetching ? (
          <div className="flex items-center justify-center py-12">
            <Spinner />
          </div>
        ) : isError ? (
          <EmptyState
            tone="error"
            title="Couldn't load custody records"
            description="The custody service returned an error. Try again in a moment."
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No custody records"
            description="Nobody has driven this vehicle out via the mobile app."
          />
        ) : (
          <div className="rounded-xl border border-neutral-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 bg-neutral-50">
                    <th className="px-3 py-2.5 label-th text-left">Driver</th>
                    <th className="px-3 py-2.5 label-th text-left">Vehicle</th>
                    <th className="px-3 py-2.5 label-th text-left">Out</th>
                    <th className="px-3 py-2.5 label-th text-left">In</th>
                    <th className="px-3 py-2.5 label-th text-left">Purpose</th>
                    <th className="px-3 py-2.5 label-th text-left">Job</th>
                    <th className="px-3 py-2.5 label-th text-left">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {rows.map((r) => (
                    <tr key={r.id} className="align-top">
                      <td className="px-3 py-2.5 font-semibold text-ink">{r.driverName}</td>
                      <td className="px-3 py-2.5 text-neutral-600 whitespace-nowrap">{r.vehicleNo}</td>
                      <td className="px-3 py-2.5 text-neutral-600 whitespace-nowrap tabular-nums">{fmtTime(r.outAt)}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {r.inAt ? (
                          <span className="text-neutral-600 tabular-nums">{fmtTime(r.inAt)}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--status-warning-bg)] px-2 py-0.5 text-3xs font-bold uppercase tracking-label text-[var(--status-warning-fg)]">
                            Out now
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-neutral-500">{r.purpose}</td>
                      <td className="px-3 py-2.5 text-neutral-500 whitespace-nowrap">
                        {r.job ? (
                          <span className="leading-tight">
                            {r.job.detailId && (
                              <span className="block font-mono text-2xs font-semibold text-neutral-600">{r.job.detailId}</span>
                            )}
                            <span className="block">
                              {[r.job.vehicleNumber, r.job.jobDate].filter(Boolean).join(' · ') || (r.job.detailId ? '' : '—')}
                            </span>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-neutral-500 whitespace-pre-wrap">{r.notes ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
