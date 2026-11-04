'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

const CONFIRM_PHRASE = 'WIPE';

interface DataSyncDangerZoneProps {
  /** Another sync is running — the destructive action waits. */
  disabled: boolean;
  running: boolean;
  onWipeResync: () => void;
}

/** Destructive Data Sync actions, kept apart from the safe imports and gated by a typed phrase. */
export default function DataSyncDangerZone({ disabled, running, onWipeResync }: DataSyncDangerZoneProps) {
  const [open, setOpen] = useState(false);
  return (
    <section
      aria-labelledby="data-sync-danger-heading"
      className="mt-2 rounded-xl border border-[color-mix(in_srgb,var(--status-danger-fg)_35%,transparent)] bg-[color-mix(in_srgb,var(--status-danger-bg)_35%,var(--color-surface-raised))] p-5"
    >
      <h3 id="data-sync-danger-heading" className="label-eyebrow text-[var(--status-danger-fg)]">Danger zone</h3>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">Wipe &amp; resync workshop</p>
          <p className="mt-0.5 text-xs text-neutral-600">
            Deletes every workshop job, then rebuilds them from the detailing table. Manual workshop edits are lost.
            This cannot be undone.
          </p>
        </div>
        <Button variant="danger" size="sm" disabled={disabled} loading={running} onClick={() => setOpen(true)}>
          {running ? 'Wiping…' : 'Wipe & resync…'}
        </Button>
      </div>

      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          onWipeResync();
        }}
        title="Wipe and resync workshop?"
        description="This DELETES all existing workshop jobs and rebuilds them from the detailing table. Manual workshop edits are lost. This cannot be undone."
        confirmLabel="Wipe & resync"
        variant="danger"
        typedConfirmation={CONFIRM_PHRASE}
      />
    </section>
  );
}
