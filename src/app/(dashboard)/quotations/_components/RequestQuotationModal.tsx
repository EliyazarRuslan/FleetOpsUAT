'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import SearchInput from '@/components/ui/SearchInput';
import { toast } from '@/components/ui/Toast';
import { fmtDate } from '@/lib/format/date';
import { fmtCount } from '@/lib/format/number';
import { useModulePermissions } from '@/hooks/useModulePermissions';

import { TENANT } from '@/lib/tenant';
import { fetchAllOpenWorkshopJobs, jobReference, type OpenWorkshopJob } from './openWorkshopJobs';

type WorkshopJob = OpenWorkshopJob;

const reg = (j: WorkshopJob): string => j.vehicle?.vehicleNumber ?? j.vehicleNumber ?? '—';

interface PickerState {
  loading: boolean;
  isError: boolean;
  /** Every open job (null until loaded). */
  total: number | null;
  filtering: boolean;
}

function countLabel(shown: number, state: PickerState): string {
  const total = state.total ?? 0;
  return state.filtering ? `${shown} of ${fmtCount(total, 'open job')} match` : fmtCount(total, 'open job');
}

const LINK_HELP = 'Creates a private link, valid 7 days, that the workshop opens to submit its quotation. Nothing is sent until you copy or share it.';

function JobRow({ job, minting, canMint, onMint }: { job: WorkshopJob; minting: boolean; canMint: boolean; onMint: (job: WorkshopJob) => void }) {
  const checkedIn = fmtDate(job.checkedInAt);
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="flex min-w-0 items-center gap-2">
          <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-ink">{reg(job)}</span>
          <StatusBadge status={job.status} size="sm" />
        </p>
        <p className="truncate text-xs text-neutral-600" title={job.workshopName ?? undefined}>{job.workshopName ?? '—'}</p>
        <p className="text-xs tabular-nums text-neutral-500">
          {jobReference(job)}{checkedIn && <> · Checked in {checkedIn}</>}
        </p>
      </div>
      <Button
        type="button"
        variant="command"
        size="compact"
        onClick={() => onMint(job)}
        disabled={minting || !canMint}
        title={canMint ? LINK_HELP : 'Not permitted for your role'}
        aria-label={`Create quotation link for ${reg(job)}, ${jobReference(job)}`}
        className="shrink-0"
      >
        {minting ? 'Creating…' : 'Create link'}
      </Button>
    </div>
  );
}

function PickerMessage({ state, empty }: { state: PickerState; empty: boolean }) {
  if (state.loading) return <p className="py-6 text-center text-sm text-neutral-400">Loading open workshop jobs…</p>;
  if (state.isError) return <p role="alert" className="py-6 text-center text-sm text-[var(--status-danger-fg)]">Couldn&apos;t load open workshop jobs. Close and try again.</p>;
  if (empty) return <p className="py-6 text-center text-sm text-neutral-400">No open workshop jobs.</p>;
  return null;
}

/** Every open workshop job with its count, so the list never stops silently. */
function JobPicker({ state, rows, minting, canMint, onMint }: {
  state: PickerState;
  rows: WorkshopJob[];
  minting: string | null;
  canMint: boolean;
  onMint: (job: WorkshopJob) => void;
}) {
  const showRows = !state.loading && !state.isError;
  return (
    <>
      {state.total !== null && <p className="text-xs tabular-nums text-neutral-500" aria-live="polite">{countLabel(rows.length, state)}</p>}
      <div className="max-h-[50vh] divide-y divide-neutral-100 overflow-y-auto">
        <PickerMessage state={state} empty={rows.length === 0} />
        {showRows && rows.map((j) => <JobRow key={j.id} job={j} minting={minting === j.id} canMint={canMint} onMint={onMint} />)}
      </div>
    </>
  );
}

/**
 * Staff action: mint a login-less quotation link for a workshop job and share
 * it (copy / WhatsApp). The workshop submits at /q/<token>; the result lands
 * as a PENDING quotation in the approval queue.
 */
export default function RequestQuotationModal({ onClose }: { onClose: () => void }) {
  const { canDo } = useModulePermissions('quotations');
  const [search, setSearch] = useState('');
  const [minting, setMinting] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; vehicle: string } | null>(null);

  // Every open workshop job (paged through the API, not just the newest 200).
  const { data, isLoading: loading, isError } = useQuery({
    queryKey: ['workshop', 'open-jobs', 'all'],
    queryFn: () => fetchAllOpenWorkshopJobs(),
  });
  const jobs = data?.jobs ?? [];

  const q = search.trim().toLowerCase();
  const rows = q
    ? jobs.filter((j) => `${reg(j)} ${j.workshopName ?? ''} ${jobReference(j)}`.toLowerCase().includes(q))
    : jobs;

  async function mint(job: WorkshopJob) {
    setMinting(job.id);
    try {
      const res = await fetch('/api/quotations/portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workshopJobId: job.id }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error || 'Failed to create link');
      }
      const j = await res.json();
      if (!j.success) throw new Error(j.error || 'Failed to create link');
      setLink({ url: j.data.url, vehicle: reg(job) });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to create link');
    } finally {
      setMinting(null);
    }
  }

  function copy() {
    if (link) {
      navigator.clipboard.writeText(link.url).then(() => toast.success('Link copied'));
    }
  }

  function whatsapp() {
    if (!link) return;
    const msg = `${TENANT.name} workshop quotation request for ${link.vehicle}. Please submit your quotation here (link valid 7 days):\n${link.url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  }

  return (
    <Modal open onClose={onClose} title="Request quotation from workshop" description="Pick the open workshop job the quotation is for.">
      {link ? (
        <div className="space-y-4">
          <p className="text-sm text-neutral-600">Send this private link to the workshop for <span className="font-semibold text-ink">{link.vehicle}</span>. Valid 7 days.</p>
          <div className="break-all rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-3 text-xs text-neutral-700">{link.url}</div>
          <div className="flex gap-2">
            <Button type="button" variant="command" onClick={copy} className="flex-1">Copy link</Button>
            <Button type="button" variant="primary" onClick={whatsapp} className="flex-1">Share via WhatsApp</Button>
          </div>
          <Button type="button" variant="link" onClick={() => setLink(null)}>← Pick another job</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-neutral-500">{LINK_HELP}</p>
          <SearchInput
            inputSize="md"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onClear={() => setSearch('')}
            placeholder="Search plate, workshop or WO…"
            aria-label="Search open workshop jobs"
          />
          <JobPicker
            state={{ loading, isError, total: data?.total ?? null, filtering: Boolean(q) }}
            rows={rows}
            minting={minting}
            canMint={canDo('portal-link')}
            onMint={mint}
          />

        </div>
      )}
    </Modal>
  );
}
