'use client';

import { fmtDateTime } from '@/lib/format/date';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ErrorState from '@/components/ui/ErrorState';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';
import { useUrlString } from '@/hooks/useUrlState';
import {
  QUEUE_PARAM, QUEUE_VALUE, VENDOR_NOT_SET_KEY, WORKSHOP_VENDORS_KEY,
  assignVendorRequest, fetchVendorNotSet, fetchWorkshopVendors, withoutJob,
  type VendorNotSetJob, type WorkshopVendorOption,
} from './vendorNotSet';

const COLUMNS: readonly { label: string; right?: boolean }[] = [
  { label: 'Vehicle' }, { label: 'Workshop (CCR)' }, { label: 'Checked in' }, { label: 'Vendor', right: true },
];

interface RowProps {
  job: VendorNotSetJob;
  vendors: WorkshopVendorOption[];
  canAssign: boolean;
}

function VendorNotSetRow({ job, vendors, canAssign }: RowProps) {
  const queryClient = useQueryClient();
  const [vendorId, setVendorId] = useState('');
  const assign = useMutation({
    mutationFn: () => assignVendorRequest(job.workshopJobId, vendorId),
    onSuccess: () => {
      queryClient.setQueryData<VendorNotSetJob[]>(VENDOR_NOT_SET_KEY, (prev) => withoutJob(prev, job.workshopJobId));
      queryClient.invalidateQueries({ queryKey: ['workshop'] });
      toast.success(`Sent to ${vendors.find((v) => v.id === vendorId)?.name ?? 'the vendor'}`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not assign the vendor'),
  });
  const plate = job.vehicleNumber ?? 'Vehicle';
  return (
    <tr>
      <td className="px-4 py-2.5 font-mono font-semibold text-ink">{plate}</td>
      <td className="px-4 py-2.5 text-neutral-600">{job.workshopName ?? <span className="text-neutral-500">Not given</span>}</td>
      <td className="px-4 py-2.5 whitespace-nowrap tabular-nums text-neutral-500">{fmtDateTime(job.checkedInAt)}</td>
      <td className="px-4 py-2.5">
        <div className="flex items-center justify-end gap-2">
          <div className="w-56">
            <Select
              selectSize="sm"
              aria-label={`Vendor for ${plate}`}
              placeholder="Choose vendor"
              value={vendorId}
              disabled={!canAssign || assign.isPending}
              onChange={(e) => setVendorId(e.target.value)}
              options={vendors.map((v) => ({ value: v.id, label: v.name }))}
            />
          </div>
          <Button
            size="sm"
            onClick={() => assign.mutate()}
            disabled={!canAssign || !vendorId || assign.isPending}
            title={canAssign ? undefined : 'You do not have permission to change workshop jobs'}
          >
            {assign.isPending ? 'Sending…' : 'Send'}
          </Button>
        </div>
      </td>
    </tr>
  );
}

/**
 * "Vendor not set (N)" chip + queue: planner jobs whose workshop text matched
 * no vendor. Picking a vendor releases the job to that vendor's portal.
 * Hidden while the queue is empty.
 */
export default function VendorNotSetQueue({ canAssign }: { canAssign: boolean }) {
  const [queue, setQueue] = useUrlString(QUEUE_PARAM);
  const open = queue === QUEUE_VALUE;
  const jobsQuery = useQuery({ queryKey: VENDOR_NOT_SET_KEY, queryFn: fetchVendorNotSet, staleTime: 30_000 });
  const vendorsQuery = useQuery({ queryKey: WORKSHOP_VENDORS_KEY, queryFn: fetchWorkshopVendors, enabled: open });
  const jobs = jobsQuery.data ?? [];

  if (jobs.length === 0 && !open) return null;

  return (
    <section aria-label="Jobs without a vendor" className="flex flex-col gap-2">
      <div>
        <button
          type="button"
          aria-pressed={open}
          aria-controls="vendor-not-set-queue"
          onClick={() => setQueue(open ? null : QUEUE_VALUE)}
          className={`interactive touch-hit inline-flex items-center gap-2 rounded-md border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${open ? 'border-inverse bg-inverse text-on-inverse' : 'border-[var(--color-warning)] bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] hover:border-ink'}`}
        >
          <span aria-hidden className={`size-1.5 rounded-full ${open ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-warning)]'}`} />
          Vendor not set ({jobs.length})
        </button>
      </div>
      {open && (
        <div id="vendor-not-set-queue" className="card overflow-x-auto p-0">
          {jobsQuery.isError || vendorsQuery.isError ? (
            <div className="p-4">
              <ErrorState
                what="jobs without a vendor"
                error={jobsQuery.error ?? vendorsQuery.error}
                onRetry={() => { jobsQuery.refetch(); vendorsQuery.refetch(); }}
                compact
              />
            </div>
          ) : jobs.length === 0 ? (
            <p className="p-4 text-sm text-neutral-500">Every released job has a vendor.</p>
          ) : (
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">Workshop jobs waiting for a vendor</caption>
              <thead>
                <tr className="border-b border-neutral-200">
                  {COLUMNS.map((c) => (
                    <th key={c.label} className={`label-th px-4 py-2.5 ${c.right ? 'text-right' : 'text-left'}`}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {jobs.map((job) => (
                  <VendorNotSetRow key={job.workshopJobId} job={job} vendors={vendorsQuery.data ?? []} canAssign={canAssign} />
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  );
}
