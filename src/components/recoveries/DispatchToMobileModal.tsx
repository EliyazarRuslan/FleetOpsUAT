'use client';

import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { useState } from 'react';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import StatusBadge from '@/components/ui/StatusBadge';
import { modalTitle } from '@/components/ui/dialogClose';
import { statusLabel } from '@/lib/status/statusTone';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';

interface MobileUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  lastLoginAt: string | null;
  webUserId: number | null;
}

interface Props {
  /** Source case id — kept on the prop surface so call sites stay symmetrical with other modals; not read here. */
  caseId: string;
  /** Backend path to POST {mobileUserId} to. */
  dispatchPath: string;
  vehicleNumber: string | null;
  /** Optional subtitle override. Defaults to a generic "Assign this case". */
  title?: string;
  /** Tanstack query keys to invalidate after a successful dispatch. */
  invalidateKeys?: readonly (readonly string[])[];
  onClose: () => void;
}

interface MobileUsersResponse {
  success: boolean;
  data?: MobileUser[];
  error?: string;
}

interface DispatchResponse {
  success: boolean;
  data?: {
    assignedMobileUser: { id: string; email: string; fullName: string };
  };
  error?: string;
}

/**
 * Modal that lists active mobile_users and dispatches a breakdown case to one.
 * The driver discovers the assignment when their app pulls /api/mobile/assignments
 * on next refresh (FCM push not wired yet).
 *
 * Drivers without a matching web User row are visible but disabled — backend
 * /dispatch would reject them with a 409. The UI surfaces this up-front so the
 * dispatcher knows to provision a web account first.
 */
export default function DispatchToMobileModal({
  dispatchPath,
  vehicleNumber,
  title = 'Dispatch to mobile app',
  invalidateKeys = [['breakdowns']],
  onClose,
}: Props) {
  const [selected, setSelected] = useState<string>('');
  const queryClient = useQueryClient();
  const { data, isLoading, error: loadError } = useQuery<MobileUser[], Error>({
    queryKey: ['mobile-users'],
    queryFn: async () => {
      const res = await fetch('/api/mobile-users');
      if (!res.ok) {
        const err: MobileUsersResponse = await res.json().catch(() => ({ success: false }) as MobileUsersResponse);
        throw new Error(err.error || 'Failed to load');
      }
      const json: MobileUsersResponse = await res.json();
      if (!json.success) throw new Error(json.error || 'Failed to load');
      return json.data ?? [];
    },
  });

  const dispatchMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(dispatchPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileUserId: selected }),
      });
      if (!res.ok) {
        const err: DispatchResponse = await res.json().catch(() => ({ success: false }) as DispatchResponse);
        throw new Error(err.error || 'Dispatch failed');
      }
      const json: DispatchResponse = await res.json();
      if (!json.success) throw new Error(json.error || 'Dispatch failed');
      return json.data;
    },
    onSuccess: (result) => {
      const name = result?.assignedMobileUser.fullName ?? 'driver';
      toast.success(`Dispatched to ${name}`);
      invalidateKeys.forEach((key) =>
        queryClient.invalidateQueries({ queryKey: [...key] }),
      );
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Dispatch failed');
    },
  });

  const users = data ?? [];
  const selectedUser = users.find((u) => u.id === selected);
  const canDispatch = !!selectedUser && selectedUser.webUserId !== null && !dispatchMutation.isPending;

  return (
    <Modal
      open
      onClose={onClose}
      title={modalTitle(title, vehicleNumber)}
      description={vehicleNumber ? `Assign ${vehicleNumber} to a field officer's mobile app.` : "Assign this case to a field officer's mobile app."}
      dirty={selected !== '' && !dispatchMutation.isPending}
      footer={
        <ModalFooter
          primaryLabel={dispatchMutation.isPending ? 'Dispatching…' : 'Dispatch'}
          onPrimary={() => dispatchMutation.mutate()}
          loading={dispatchMutation.isPending}
          disabled={!canDispatch}
        />
      }
    >
      <UserList users={users} loading={isLoading} loadError={loadError} selected={selected} onSelect={setSelected} />
    </Modal>
  );
}

function UserList({ users, loading, loadError, selected, onSelect }: {
  users: MobileUser[];
  loading: boolean;
  loadError: Error | null;
  selected: string;
  onSelect: (id: string) => void;
}) {
  if (loading) return <p className="py-6 text-center text-sm text-neutral-500">Loading field crew…</p>;
  if (loadError) return <p role="alert" className="py-6 text-center text-sm text-[var(--status-danger-fg)]">{loadError.message}</p>;
  if (users.length === 0) {
    return <p className="py-6 text-center text-sm text-neutral-500">No active mobile users yet. A field officer appears here after signing in to the mobile app once.</p>;
  }
  return (
    <ul className="max-h-64 space-y-1 overflow-y-auto">
      {users.map((u) => <UserOption key={u.id} user={u} selected={selected === u.id} onSelect={() => onSelect(u.id)} />)}
    </ul>
  );
}

function userOptionClass(selected: boolean, disabled: boolean): string {
  if (selected) return 'border-[var(--color-primary)] bg-[var(--color-primary-50)]';
  if (disabled) return DISABLED_CONTROL;
  return 'border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50';
}

function UserOption({ user: u, selected, onSelect }: { user: MobileUser; selected: boolean; onSelect: () => void }) {
  const disabled = u.webUserId === null;
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={onSelect}
        aria-pressed={selected}
        className={`interactive flex w-full items-start justify-between rounded-md border px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${userOptionClass(selected, disabled)}`}
      >
        <span>
          <span className={`block text-sm font-medium ${disabled ? 'text-disabled-fg' : 'text-ink'}`}>{u.fullName}</span>
          <span className={`block text-xs ${disabled ? 'text-disabled-fg' : 'text-neutral-500'}`}>{u.email}</span>
          {disabled && <span className="mt-1 block text-xs text-[var(--status-danger-fg)]">No web account yet — create one before dispatching.</span>}
        </span>
        <StatusBadge tone="neutral" size="sm">{statusLabel(u.role)}</StatusBadge>
      </button>
    </li>
  );
}
