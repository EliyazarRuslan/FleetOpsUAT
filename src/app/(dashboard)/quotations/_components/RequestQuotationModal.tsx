'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { toast } from '@/components/ui/Toast';
import { useModulePermissions } from '@/hooks/useModulePermissions';

import { TENANT } from '@/lib/tenant';
interface WorkshopJob {
  id: string;
  workshopName: string | null;
  status: string;
  vehicle?: { vehicleNumber: string | null; model: string | null } | null;
  vehicleNumber?: string | null;
}

const reg = (j: WorkshopJob): string => j.vehicle?.vehicleNumber ?? j.vehicleNumber ?? '—';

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

  // Open workshop jobs to mint a quotation link for. Errors degrade to an empty
  // list (same as the previous effect's catch) — the modal has no error surface.
  const { data: jobs = [], isLoading: loading } = useQuery<WorkshopJob[]>({
    queryKey: ['workshop', 'open-jobs'],
    queryFn: async () => {
      const res = await fetch('/api/workshop');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      return j.success ? (j.data ?? []) : [];
    },
  });

  const q = search.trim().toLowerCase();
  const rows = q
    ? jobs.filter((j) => `${reg(j)} ${j.workshopName ?? ''}`.toLowerCase().includes(q))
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
    <Modal open onClose={onClose} title="Request quotation from workshop">
      {link ? (
        <div className="space-y-4">
          <p className="text-sm text-neutral-600">Send this private link to the workshop for <span className="font-semibold text-charcoal">{link.vehicle}</span>. Valid 7 days.</p>
          <div className="break-all rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-muted-bg)] p-3 text-xs text-neutral-700">{link.url}</div>
          <div className="flex gap-2">
            <Button type="button" variant="command" onClick={copy} className="flex-1">Copy link</Button>
            <Button type="button" variant="primary" onClick={whatsapp} className="flex-1">Share via WhatsApp</Button>
          </div>
          <Button type="button" variant="link" onClick={() => setLink(null)}>← Pick another job</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vehicle or workshop…"
            aria-label="Search workshop jobs"
            className="h-9 w-full rounded-lg border border-neutral-200 px-3 text-sm focus-visible:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal/20"
          />
          <div className="max-h-[50vh] divide-y divide-neutral-100 overflow-y-auto">
            {loading ? (
              <p className="py-6 text-center text-sm text-neutral-400">Loading open workshop jobs…</p>
            ) : rows.length === 0 ? (
              <p className="py-6 text-center text-sm text-neutral-400">No open workshop jobs.</p>
            ) : (
              rows.map((j) => (
                <div key={j.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-charcoal">{reg(j)}</p>
                    <p className="flex min-w-0 items-center gap-1.5 text-xs text-neutral-500"><span className="truncate">{j.workshopName ?? '—'}</span><StatusBadge status={j.status} size="sm" /></p>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    size="compact"
                    onClick={() => mint(j)}
                    disabled={minting === j.id || !canDo('portal-link')}
                    title={canDo('portal-link') ? undefined : 'Not permitted for your role'}
                    aria-label={`Get quotation link for ${reg(j)}`}
                    className="shrink-0"
                  >
                    {minting === j.id ? 'Creating…' : 'Get link'}
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
