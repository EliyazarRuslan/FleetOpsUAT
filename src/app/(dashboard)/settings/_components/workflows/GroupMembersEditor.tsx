'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';

import { useSettingsUsers } from '../../_lib/useSettingsUsers';
import { ErrorBanner, TableRowSkeleton } from '../skeletons';
import {
  useAddGroupMember,
  useGroupMembers,
  useRemoveGroupMember,
} from './useWorkflowAdmin';

interface GroupMembersEditorProps {
  /** Numeric id of the group whose membership is being edited. */
  groupId: number;
  /** Display key/name for accessible labelling. */
  groupKey?: string;
}

/**
 * Manage the membership of a single workflow approval group. Add a user from
 * the active-user pool, remove existing members. Markup mirrors
 * ApprovalsSection's add-select + member table near-verbatim so the two
 * surfaces stay visually identical.
 */
export default function GroupMembersEditor({ groupId, groupKey }: GroupMembersEditorProps) {
  const [selectedUserId, setSelectedUserId] = useState('');
  const [actionError, setActionError] = useState('');

  const { data: members = [], isLoading, isError, refetch } = useGroupMembers(groupId);

  const { data: usersData } = useSettingsUsers();
  const allUsers = usersData?.data ?? [];
  const memberUserIds = new Set(members.map((m) => m.userId));
  const candidates = allUsers.filter(
    (u) => u.status === 'active' && !memberUserIds.has(u.id),
  );

  const addMutation = useAddGroupMember(groupId);
  const removeMutation = useRemoveGroupMember(groupId);

  const handleAdd = () => {
    setActionError('');
    addMutation.mutate(Number(selectedUserId), {
      onSuccess: () => setSelectedUserId(''),
      onError: (e) =>
        setActionError(e instanceof Error ? e.message : 'Failed to add member'),
    });
  };

  const handleRemove = (userId: number) => {
    setActionError('');
    removeMutation.mutate(userId, {
      onError: (e) =>
        setActionError(e instanceof Error ? e.message : 'Failed to remove member'),
    });
  };

  const selectId = `group-member-${groupId}`;

  return (
    <div className="space-y-3">
      {isError && <ErrorBanner message="Failed to load group members" onRetry={() => refetch()} />}
      {actionError && <p className="text-xs font-medium text-red-600">{actionError}</p>}

      {/* Add member */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-56">
          <label htmlFor={selectId} className="label-th block mb-1">
            Add member{groupKey ? ` to ${groupKey}` : ''}
          </label>
          <select
            id={selectId}
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            className="h-9 w-full rounded-lg border border-neutral-200 bg-white px-2.5 text-xs focus-visible:border-charcoal focus-visible:outline-none"
          >
            <option value="">(select user)</option>
            {candidates.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name?.trim() || u.email}
              </option>
            ))}
          </select>
        </div>
        <Button
          size="compact"
          disabled={!selectedUserId || addMutation.isPending}
          loading={addMutation.isPending}
          onClick={handleAdd}
        >
          Add
        </Button>
      </div>

      {/* Member list */}
      {isLoading ? (
        <div className="card overflow-hidden p-0" aria-busy="true" aria-label="Loading members">
          {Array.from({ length: 3 }).map((_, i) => <TableRowSkeleton key={i} cols={3} />)}
        </div>
      ) : members.length === 0 ? (
        <EmptyState
          title="No members yet"
          description="Add an active user above to populate this approval group."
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
              {members.map((m) => (
                <tr key={m.id} className="hover:bg-neutral-50/50">
                  <td className="px-4 py-2.5 font-semibold text-charcoal">{m.name}</td>
                  <td className="px-4 py-2.5 text-neutral-600">{m.email}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => handleRemove(m.userId)}
                      disabled={removeMutation.isPending}
                      className="rounded-lg px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
