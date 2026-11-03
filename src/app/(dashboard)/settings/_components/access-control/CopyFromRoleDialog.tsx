'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Select from '@/components/ui/Select';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import SubmitHint from '@/components/ui/form/SubmitHint';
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
    <Modal
      open={isOpen}
      onClose={close}
      size="sm"
      title={`Copy permissions into ${roleLabel(target)}`}
      description={`Every module, field and action grant is cloned from the source role. ${roleLabel(target)}’s current grants are replaced.`}
      dirty={source !== '' && !pending}
      footer={
        <ModalFooter
          primaryLabel="Copy permissions"
          primaryVariant="danger"
          onPrimary={() => void handleConfirm()}
          loading={pending}
          disabled={!source}
          hint={source ? undefined : <SubmitHint missing={['Source role']} />}
        />
      }
    >
      <div className="space-y-3">
        <Select
          id="copy-from-role"
          label="Source role"
          required
          placeholder="Select a role…"
          value={source}
          options={sources.map((r) => ({ value: r.key, label: roleLabel(r) }))}
          onChange={(e) => setSource(e.target.value)}
          disabled={pending}
        />

        {sourceEntry && (
          <p className="rounded-md bg-[var(--status-warning-bg)] px-3 py-2 text-xs text-[var(--status-warning-fg)]">
            {roleLabel(target)} will end up with exactly {roleLabel(sourceEntry)}’s access. This cannot be undone.
          </p>
        )}
        {error && <ErrorInlineAlert message={error} />}
      </div>
    </Modal>
  );
}
