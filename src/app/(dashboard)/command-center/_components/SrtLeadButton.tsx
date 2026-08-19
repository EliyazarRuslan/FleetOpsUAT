'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { toast } from '@/components/ui/Toast';
import Spinner from '@/components/ui/spinner';

/** One assignable SRT from GET /api/recoveries/srt-lead. */
interface RosterEntry {
  mobileUserId: string;
  webUserId: number;
  name: string;
  email: string;
}

interface SrtLeadData {
  weekStart: string;
  lead: { mobileUserId: string; name: string } | null;
  roster: RosterEntry[];
}

async function fetchSrtLead(): Promise<SrtLeadData> {
  const res = await fetch('/api/recoveries/srt-lead');
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error ?? 'Failed to load the SRT lead');
  return json.data as SrtLeadData;
}

/**
 * "No. 1 SRT" nomination control on the Breakdown Jobs panel header.
 *
 * Shows the current week's nominated lead (or a Set prompt); clicking opens a
 * picker over the assignable SRT roster. The nominated SRT gets the assign
 * controls on the mobile Recovery surface for the week.
 */
export default function SrtLeadButton() {
  const [open, setOpen] = useState(false);
  const { data } = useQuery<SrtLeadData, Error>({
    queryKey: ['srt-week-lead'],
    queryFn: fetchSrtLead,
    staleTime: 60_000,
  });

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Nominate the No. 1 SRT for this week"
        className="interactive flex shrink-0 items-center gap-1.5 rounded-lg border border-white/25 px-2.5 py-1 text-[11px] font-semibold text-[var(--color-band-fg)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] transition-colors"
      >
        <CrownIcon className="size-3.5 text-[var(--color-primary)]" />
        {data?.lead ? (
          <span>
            No. 1 SRT: <span className="text-[var(--color-primary)]">{data.lead.name}</span>
          </span>
        ) : (
          <span>Set No. 1 SRT</span>
        )}
      </button>
      {open && <SrtLeadModal data={data} onClose={() => setOpen(false)} />}
    </>
  );
}

function SrtLeadModal({ data, onClose }: { data: SrtLeadData | undefined; onClose: () => void }) {
  useLockBodyScroll();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(data?.lead?.mobileUserId ?? null);
  const [serverError, setServerError] = useState<string | null>(null);

  const { mutate: save, isPending } = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/recoveries/srt-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileUserId: selectedId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error ?? 'Failed to set the SRT lead');
      return json.data.lead as { name: string };
    },
    onSuccess: (lead) => {
      toast.success(`${lead.name} is No. 1 SRT this week`);
      void queryClient.invalidateQueries({ queryKey: ['srt-week-lead'] });
      onClose();
    },
    onError: (err: unknown) => {
      setServerError(err instanceof Error ? err.message : 'Failed to set the SRT lead');
    },
  });

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4 animate-fade-in backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Nominate No. 1 SRT"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isPending) onClose();
      }}
    >
      <div className="card w-full max-w-sm overflow-hidden p-0">
        <div className="border-b border-[var(--color-warm-border)] bg-[var(--color-band-bg)] px-5 py-3.5">
          <p className="font-display text-sm font-semibold text-[var(--color-band-fg)]">
            No. 1 SRT — this week
          </p>
          <p className="mt-0.5 text-[11px] text-neutral-400">
            Week of {data?.weekStart ?? '…'} · the nominee can assign recovery jobs from the mobile app
          </p>
        </div>

        <div className="max-h-72 overflow-y-auto px-5 py-4">
          {serverError && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {serverError}
            </div>
          )}
          {!data ? (
            <div className="flex justify-center py-6">
              <Spinner size="md" />
            </div>
          ) : data.roster.length === 0 ? (
            <p className="py-4 text-center text-xs text-neutral-500">
              No SRTs with a mobile account found.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="SRT roster">
              {data.roster.map((srt) => {
                const selected = srt.mobileUserId === selectedId;
                return (
                  <button
                    key={srt.mobileUserId}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setSelectedId(srt.mobileUserId)}
                    className={`interactive flex min-h-10 w-full items-center gap-3 rounded-xl border px-3 text-left transition-colors ${
                      selected
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-charcoal'
                        : 'border-neutral-200 bg-white text-neutral-700 hover:border-[var(--color-warm-border)] hover:bg-[var(--color-muted-bg)]'
                    }`}
                  >
                    <span
                      aria-hidden
                      className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${
                        selected ? 'border-[var(--color-primary)]' : 'border-neutral-300'
                      }`}
                    >
                      {selected && <span className="size-2 rounded-full bg-[var(--color-primary)]" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{srt.name}</span>
                      <span className="block truncate text-[11px] text-neutral-400">{srt.email}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex gap-3 border-t border-[var(--color-warm-border)] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isPending}
            className="interactive flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              setServerError(null);
              save();
            }}
            disabled={!selectedId || isPending}
            className="interactive flex-1 rounded-lg bg-[var(--color-primary)] px-3 py-2 text-sm font-bold text-charcoal hover:brightness-95 disabled:opacity-60"
          >
            {isPending ? 'Saving…' : 'Nominate'}
          </button>
        </div>
      </div>
    </div>
  );
}

function CrownIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path d="M5 16L3 6l5.5 4L12 4l3.5 6L21 6l-2 10H5zm0 2h14v2H5v-2z" />
    </svg>
  );
}
