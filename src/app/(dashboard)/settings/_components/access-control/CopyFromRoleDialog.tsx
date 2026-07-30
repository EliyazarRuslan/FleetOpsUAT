'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import Button from '@/components/ui/Button';
import { roleLabel, type RoleEntry } from '../../_lib/useRoles';

interface CopyFromRoleDialogProps {
  isOpen: boolean;
  /** Role being edited — the copy target. */
  target: RoleEntry;
  /** Selectable sources (target and hidden roles already excluded). */
  sources: RoleEntry[];
  onClose: () => void;
  onConfirm: (sourceKey: string) => Promise<void>;
}

/**
 * Copy every grant from one role onto the role being edited. Destructive on the
 * target — its existing grants are replaced — so it always confirms first.
 */
export default function CopyFromRoleDialog({
  isOpen, target, sources, onClose, onConfirm,
}: CopyFromRoleDialogProps) {
  const [source, setSource] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const close = () => {
    if (pending) return;
    setSource('');
    setError('');
    onClose();
  };

  async function handleConfirm() {
    if (!source) return;
    setPending(true);
    setError('');
    try {
      await onConfirm(source);
      setSource('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to copy permissions');
    } finally {
      setPending(false);
    }
  }

  const sourceEntry = sources.find((r) => r.key === source);

  return (
    <Dialog
      isOpen={isOpen}
      onClose={close}
      variant="modal"
      ariaLabel={`Copy permissions into ${roleLabel(target)}`}
      blockBackdropClose={pending}
    >
      <div className="p-6">
        <p className="label-eyebrow">Access control</p>
        <h3 className="mt-1 text-base font-semibold text-charcoal">
          Copy permissions into {roleLabel(target)}
        </h3>
        <p className="mt-1 text-xs text-neutral-500">
          Every module, field and action grant is cloned from the source role.
          {' '}<strong className="font-semibold text-charcoal">{roleLabel(target)}</strong>’s current grants are replaced.
        </p>

        <label htmlFor="copy-from-role" className="label-th mt-5 block">Source role</label>
        <select
          id="copy-from-role"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          disabled={pending}
          className="mt-1 h-9 w-full rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-xs text-charcoal focus:border-charcoal focus:outline-none"
        >
          <option value="">Select a role…</option>
          {sources.map((r) => (
            <option key={r.key} value={r.key}>{roleLabel(r)}</option>
          ))}
        </select>

        {sourceEntry && (
          <p className="mt-3 rounded-lg bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-fg)]">
            {roleLabel(target)} will end up with exactly {roleLabel(sourceEntry)}’s access. This cannot be undone.
          </p>
        )}
        {error && (
          <p className="mt-3 rounded-lg bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={close} disabled={pending}>Cancel</Button>
          <Button type="button" onClick={handleConfirm} disabled={!source || pending} loading={pending}>
            {pending ? 'Copying…' : 'Copy permissions'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
