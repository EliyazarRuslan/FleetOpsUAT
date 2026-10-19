'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/modal';
import { toast } from '@/components/ui/Toast';
import { ErrorBanner } from './skeletons';
import AddVendorUserForm from './AddVendorUserForm';
import TempPasswordBox from './TempPasswordBox';
import VendorUserRow from './VendorUserRow';
import {
  ACTION_CONFIRM, vendorUsersRequest,
  type NewVendorUser, type VendorUser, type VendorUserAction,
} from './vendorUsers.helpers';

interface VendorUsersPanelProps {
  vendor: { id: string; name: string };
  onClose: () => void;
}

type Pending = { user: VendorUser; action: VendorUserAction };
type IssuedPassword = { username: string; password: string };

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/**
 * Vendor portal logins for one WORKSHOP vendor (drawer from Settings → Vendors).
 * Mounted only while open, so an issued temp password never outlives the drawer.
 */
export default function VendorUsersPanel({ vendor, onClose }: VendorUsersPanelProps) {
  const queryClient = useQueryClient();
  const base = `/api/settings/vendors/${encodeURIComponent(vendor.id)}/users`;
  const queryKey = ['vendor-users', vendor.id];
  const [pending, setPending] = useState<Pending | null>(null);
  const [issued, setIssued] = useState<IssuedPassword | null>(null);

  const { data: users = [], isLoading, isError, error, refetch } = useQuery({
    queryKey,
    queryFn: () => vendorUsersRequest<VendorUser[]>(base),
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey });

  const createMutation = useMutation({
    mutationFn: (values: NewVendorUser) => vendorUsersRequest<{ user: VendorUser; tempPassword: string }>(base, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        username: values.username.trim(),
        displayName: values.displayName.trim(),
        email: values.email.trim() || null,
      }),
    }),
    onSuccess: ({ user, tempPassword }) => {
      setIssued({ username: user.username, password: tempPassword });
      toast.success(`Added ${user.displayName}`);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const actionMutation = useMutation({
    mutationFn: ({ user, action }: Pending) =>
      vendorUsersRequest<{ tempPassword?: string }>(`${base}/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: JSON_HEADERS,
        body: JSON.stringify({ action }),
      }),
    onSuccess: (data, { user, action }) => {
      if (action === 'reset' && data.tempPassword) setIssued({ username: user.username, password: data.tempPassword });
      toast.success(`${ACTION_CONFIRM[action].confirmLabel} · ${user.displayName}`);
      setPending(null);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const create = async (values: NewVendorUser): Promise<boolean> => {
    try {
      await createMutation.mutateAsync(values);
      return true;
    } catch {
      return false; // onError already surfaced the message
    }
  };

  const confirm = pending ? ACTION_CONFIRM[pending.action] : null;

  return (
    <Modal
      open
      onClose={pending ? () => {} : onClose}
      variant="drawer"
      size="lg"
      title={`Portal users · ${vendor.name}`}
      description="Logins for this workshop's vendor portal. Passwords are issued once and never shown again."
      dirty={issued !== null}
    >
      <div className="space-y-4">
        {issued && (
          <TempPasswordBox username={issued.username} password={issued.password} onDismiss={() => setIssued(null)} />
        )}

        {isError ? (
          <ErrorBanner message={(error as Error)?.message ?? 'Failed to load users'} onRetry={refetch} />
        ) : (
          <div className="card overflow-hidden p-0">
            <div className="crm-list-table overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-neutral-200">
                    <th className="label-th px-4 py-2.5 text-left">Name</th>
                    <th className="label-th px-4 py-2.5 text-left">Username</th>
                    <th className="label-th px-4 py-2.5 text-left">Last login</th>
                    <th className="label-th px-4 py-2.5 text-left">Status</th>
                    <th className="label-th px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {isLoading ? (
                    <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-neutral-400">Loading users…</td></tr>
                  ) : users.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8">
                        <EmptyState bare title="No portal users" description="Add the first login for this workshop below." />
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
                      <VendorUserRow key={u.id} user={u} busy={actionMutation.isPending} onAction={(user, action) => setPending({ user, action })} />
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <AddVendorUserForm saving={createMutation.isPending} onCreate={create} />
      </div>

      <ConfirmDialog
        open={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => pending && actionMutation.mutate(pending)}
        variant={confirm?.variant ?? 'info'}
        title={`${confirm?.title ?? ''} · ${pending?.user.displayName ?? ''}`}
        description={confirm?.description}
        confirmLabel={confirm?.confirmLabel}
        loading={actionMutation.isPending}
      />
    </Modal>
  );
}
