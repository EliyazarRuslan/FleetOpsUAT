'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import EmptyState from '@/components/ui/EmptyState';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import SettingsSection from '@/components/settings/SettingsSection';
import { fmtCount } from '@/lib/format/number';

import { useSettingsUsers } from '../_lib/useSettingsUsers';
import { ErrorBanner, TableRowSkeleton } from './skeletons';
import ServiceAccountBadge from './ServiceAccountBadge';
import LegacyQuotationLinkSetting from './LegacyQuotationLinkSetting';

interface Approver {
  id: number;
  userId: number;
  name: string;
  email: string;
  isServiceAccount?: boolean;
}

/**
 * Quotation approval workflow — manage the pool of users who may approve or
 * reject workshop quotations. When a quotation is routed to a specific person
 * from this pool, only that person (or a super admin) can decide it. An empty
 * pool falls back to role-based approval.
 */
export default function ApprovalsSection() {
  const queryClient = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState('');
  const [actionError, setActionError] = useState('');

  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: Approver[] }>({
    // includeService: admins must still see (and remove) a service login already in the pool.
    queryKey: ['quotation-approvers', 'admin'],
    queryFn: async () => {
      const res = await fetch('/api/settings/quotation-approvers?includeService=1');
      if (!res.ok) throw new Error('Failed to load approvers');
      return res.json();
    },
  });
  const approvers = data?.data ?? [];

  const { data: usersData } = useSettingsUsers();
  const allUsers = usersData?.data ?? [];
  const approverUserIds = new Set(approvers.map((a) => a.userId));
  const candidates = allUsers.filter(
    (u) => u.status === 'active' && !u.is_service_account && !approverUserIds.has(u.id),
  );

  const addMutation = useMutation({
    mutationFn: async (userId: number) => {
      const res = await fetch('/api/settings/quotation-approvers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to add approver');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Failed to add approver');
      return json;
    },
    onSuccess: () => {
      setSelectedUserId('');
      setActionError('');
      queryClient.invalidateQueries({ queryKey: ['quotation-approvers'] });
    },
    onError: (e) => setActionError(e instanceof Error ? e.message : 'Failed to add approver'),
  });

  const removeMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await fetch(`/api/settings/quotation-approvers?id=${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to remove approver');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error ?? 'Failed to remove approver');
      return json;
    },
    onSuccess: () => {
      setActionError('');
      queryClient.invalidateQueries({ queryKey: ['quotation-approvers'] });
    },
    onError: (e) => setActionError(e instanceof Error ? e.message : 'Failed to remove approver'),
  });

  return (
    <SettingsSection
      eyebrow="Workflow"
      title="Quotation Approvals"
      description={`Users allowed to approve or reject workshop quotations. A quotation routed to a specific person can only be decided by them (or a super admin). Empty list = role-based approval. Service and test logins are never offered.${approvers.length ? ` · ${fmtCount(approvers.length, 'approver')}` : ''}`}
    >
      <LegacyQuotationLinkSetting />
      {isError && <ErrorBanner message="Failed to load approvers" onRetry={() => refetch()} />}
      {actionError && <ErrorInlineAlert className="mb-3" message={actionError} />}

      {/* Add approver */}
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <Select
          id="approver-user"
          label="Add approver"
          className="min-w-56"
          placeholder={candidates.length ? 'Select a person…' : 'Everyone eligible is already an approver'}
          disabled={candidates.length === 0}
          value={selectedUserId}
          options={candidates.map((u) => ({ value: String(u.id), label: u.full_name?.trim() || u.email }))}
          onChange={(e) => setSelectedUserId(e.target.value)}
        />
        <Button
          size="compact"
          disabled={!selectedUserId || addMutation.isPending}
          loading={addMutation.isPending}
          onClick={() => addMutation.mutate(Number(selectedUserId))}
        >
          Add
        </Button>
      </div>

      {/* Approver list */}
      {isLoading && !data ? (
        <div className="card overflow-hidden p-0" aria-busy="true" aria-label="Loading approvers">
          {Array.from({ length: 3 }).map((_, i) => <TableRowSkeleton key={i} cols={3} />)}
        </div>
      ) : approvers.length === 0 ? (
        <EmptyState
          title="No approvers configured"
          description="Quotation approval falls back to role-based rules (managers, CCE) until approvers are added."
        />
      ) : (
        <div className="card overflow-hidden p-0">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-neutral-50/80">
                <th className="px-4 py-3 text-left label-th">Name</th>
                <th className="px-4 py-3 text-left label-th">Email</th>
                <th className="px-4 py-3 text-right label-th">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {approvers.map((a) => (
                <tr key={a.id} className="hover:bg-neutral-50/50">
                  <td className="px-4 py-2.5 font-semibold text-charcoal">
                    {a.name}
                    {a.isServiceAccount && <ServiceAccountBadge className="ml-2" />}
                  </td>
                  <td className="px-4 py-2.5 text-neutral-600">{a.email}</td>
                  <td className="px-4 py-2.5 text-right">
                    <Button
                      variant="danger"
                      size="compact"
                      onClick={() => removeMutation.mutate(a.id)}
                      disabled={removeMutation.isPending}
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SettingsSection>
  );
}
