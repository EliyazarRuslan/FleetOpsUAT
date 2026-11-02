'use client';

import { useRef, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import SettingsSection from '@/components/settings/SettingsSection';
import { toast } from '@/components/ui/Toast';

const IMPORT_ITEMS: { id: string; label: string; desc: string; icon: string; endpoint?: string }[] = [
  {
    id: 'fleet',
    label: 'Fleet Listing',
    desc: 'GBCR vehicles from Maximo (~1,593 active rentals)',
    icon: 'M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6',
    endpoint: '/api/imports/fleet-listing/run',
  },
  { id: 'domains', label: 'Fleet Sub-modules', desc: '11 domain tables (Accidents, VEP, OBU, etc.)', icon: 'M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z' },
  { id: 'customers', label: 'GBCR Customers', desc: 'Active rental customers from Maximo (Fabric)', icon: 'M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z', endpoint: '/api/imports/customers/run' },
  { id: 'detailing', label: 'Detailing List', desc: '663 jobs from GBCR Detailing List Excel', icon: 'M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5' },
];

/** Bulk import / sync controls (workshop backfill, fleet imports). */
export default function DataSyncSection() {
  const [syncing, setSyncing] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [confirmWipeOpen, setConfirmWipeOpen] = useState(false);
  // Synchronous re-entry lock — `syncing` state lags a rapid double-click.
  const syncingRef = useRef(false);

  const runWorkshopBackfill = async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing('workshop-backfill');
    setResult(null);
    try {
      const res = await fetch('/api/workshop/sync-from-detailing', { method: 'POST' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed');
      }
      const payload = await res.json();
      if (!payload.success) throw new Error(payload.error ?? 'Failed');
      const { scanned, created, updated, skipped, errors } = payload.data;
      const msg = `Scanned ${scanned} • Created ${created} • Updated ${updated} • Skipped ${skipped}${errors.length ? ` • Errors ${errors.length}` : ''}`;
      setResult(msg);
      toast.success(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Backfill failed';
      setResult(msg);
      toast.error(msg);
    } finally {
      setSyncing(null);
      syncingRef.current = false;
    }
  };

  const runWorkshopWipeResync = async () => {
    setConfirmWipeOpen(false);
    setSyncing('workshop-wipe');
    setResult(null);
    try {
      const resetRes = await fetch('/api/workshop/reset', { method: 'POST' });
      if (!resetRes.ok) {
        const j = await resetRes.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Reset failed');
      }
      const resetPayload = await resetRes.json();
      if (!resetPayload.success) throw new Error(resetPayload.error ?? 'Reset failed');

      const syncRes = await fetch('/api/workshop/sync-from-detailing', { method: 'POST' });
      if (!syncRes.ok) {
        const j = await syncRes.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Resync failed');
      }
      const syncPayload = await syncRes.json();
      if (!syncPayload.success) throw new Error(syncPayload.error ?? 'Resync failed');

      const { scanned, created, skipped, errors } = syncPayload.data;
      const msg = `Deleted ${resetPayload.data.deleted} • Scanned ${scanned} • Created ${created} • Skipped ${skipped}${errors.length ? ` • Errors ${errors.length}` : ''}`;
      setResult(msg);
      toast.success(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Wipe & resync failed';
      setResult(msg);
      toast.error(msg);
    } finally {
      setSyncing(null);
    }
  };

  return (
    <SettingsSection
      eyebrow="Integrations"
      title="Data Sync"
      description="Import and refresh data from external sources. Most jobs are safe to re-run."
    >
      <div className="card p-5 flex items-start gap-4 border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/30">
        <div className="size-10 flex items-center justify-center rounded-lg bg-[var(--status-warning-bg)] shrink-0">
          <svg className="size-5 text-[var(--status-warning-fg)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z" />
          </svg>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-ink">Backfill Workshop from Detailing</p>
          <p className="text-xs text-neutral-600 mt-0.5">
            Scan all detailing jobs with &ldquo;Send To Workshop&rdquo; set and create matching Workshop jobs. Safe to re-run.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={syncing !== null}
              onClick={runWorkshopBackfill}
              className="h-8 rounded-lg bg-charcoal px-3 text-xs font-medium text-white hover:bg-neutral-800 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              {syncing === 'workshop-backfill' ? 'Running…' : 'Run Backfill'}
            </button>
            <button
              type="button"
              disabled={syncing !== null}
              onClick={() => setConfirmWipeOpen(true)}
              className="h-8 rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 text-xs font-medium text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-border)] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500"
            >
              {syncing === 'workshop-wipe' ? 'Wiping…' : 'Wipe & Resync'}
            </button>
          </div>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {IMPORT_ITEMS.map((item) => {
          const endpoint = item.endpoint;
          const runImport = async () => {
            if (syncingRef.current) return;
            syncingRef.current = true;
            setSyncing(item.id);
            setResult(null);
            if (!endpoint) {
              setTimeout(() => {
                setSyncing(null);
                syncingRef.current = false;
                setResult(`${item.label} sync not yet wired`);
                toast.error(`${item.label}: importer not yet implemented`);
              }, 600);
              return;
            }
            try {
              const res = await fetch(endpoint, { method: 'POST' });
              if (!res.ok) {
                const j = await res.json().catch(() => ({}));
                throw new Error((j as { error?: string }).error ?? 'Import failed');
              }
              const payload = await res.json();
              if (!payload.success) {
                throw new Error(payload.error ?? 'Import failed');
              }
              const { scanned = 0, created = 0, updated = 0, skipped = 0, idle, deletedStale, errors = [] } = payload.data ?? {};
              const idlePart = typeof idle === 'number' ? ` • idle ${idle}` : '';
              const stalePart = typeof deletedStale === 'number' && deletedStale > 0 ? ` • removed ${deletedStale}` : '';
              const msg = `${item.label}: scanned ${scanned} • created ${created} • updated ${updated} • skipped ${skipped}${idlePart}${stalePart}${errors.length ? ` • errors ${errors.length}` : ''}`;
              setResult(msg);
              toast.success(msg);
            } catch (err) {
              const msg = err instanceof Error ? err.message : `${item.label} import failed`;
              setResult(msg);
              toast.error(msg);
            } finally {
              setSyncing(null);
              syncingRef.current = false;
            }
          };

          return (
            <div key={item.id} className="card p-5 flex items-start gap-4">
              <div className="size-10 flex items-center justify-center rounded-lg bg-neutral-100 shrink-0">
                <svg className="size-5 text-ink" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d={item.icon} /></svg>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-ink">{item.label}</p>
                <p className="text-xs text-neutral-500 mt-0.5">{item.desc}</p>
                <button
                  type="button"
                  disabled={syncing !== null}
                  onClick={runImport}
                  className="mt-3 h-8 rounded-lg border border-neutral-200 px-3 text-xs font-medium text-ink hover:bg-neutral-50 disabled:opacity-50"
                >
                  {syncing === item.id ? 'Syncing…' : 'Run Import'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {result && <p className="text-xs text-[var(--status-success-fg)] bg-[var(--status-success-bg)] rounded-lg px-3 py-2">{result}</p>}

      <ConfirmDialog
        open={confirmWipeOpen}
        onClose={() => setConfirmWipeOpen(false)}
        onConfirm={runWorkshopWipeResync}
        title="Wipe & Resync Workshop?"
        description="This will DELETE all existing workshop jobs and rebuild them from the detailing table. This cannot be undone."
        confirmLabel="Wipe & Resync"
        variant="danger"
      />
    </SettingsSection>
  );
}
