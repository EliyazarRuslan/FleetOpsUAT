'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';

interface UserRow {
  id: number;
  email: string;
  full_name: string;
  role: string;
  status: string;
}

interface UsersResponse {
  success: boolean;
  data?: UserRow[];
  error?: string;
}

interface AssignSalesModalProps {
  open: boolean;
  jobId: string | null;
  jobTitle: string;
  /** When true, prefer the rich Select sourced from /api/settings/users. */
  canListUsers: boolean;
  onClose: () => void;
}

/**
 * Modal for CCE / branch_manager / super_admin to assign a sales exec to an
 * OPEN_RENTAL_HANDOFF job. When the viewer is super_admin we fetch the user
 * list; otherwise we fall back to a free-text user id input (v1 acceptable).
 */
export default function AssignSalesModal({ open, jobId, jobTitle, canListUsers, onClose }: AssignSalesModalProps) {
  const queryClient = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState('');

  // Reset selection on each open transition.
  const [lastOpen, setLastOpen] = useState(false);
  if (open && !lastOpen) { setLastOpen(true); setSelectedUserId(''); }
  if (!open && lastOpen) { setLastOpen(false); }

  const {
    data: usersData,
    isError: usersIsError,
    isSuccess: usersIsSuccess,
  } = useQuery<UsersResponse>({
    queryKey: ['settings-users'],
    queryFn: async () => {
      const res = await fetch('/api/settings/users');
      const json = (await res.json()) as UsersResponse;
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      return json;
    },
    enabled: open && canListUsers,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const salesExecUsers = (usersData?.data ?? []).filter(
    (u) => u.role === 'sales_exec' && u.status === 'active',
  );

  const assignMutation = useMutation({
    mutationFn: async (salesExecUserId: number) => {
      if (!jobId) throw new Error('No job selected');
      const res = await fetch(`/api/jobs/${jobId}/open-rental/assign-sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ salesExecUserId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Assign failed');
      return json;
    },
    onSuccess: () => {
      toast.success('Sales exec assigned');
      queryClient.invalidateQueries({ queryKey: ['open-rentals'] });
      onClose();
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : 'Failed to assign sales exec');
    },
  });

  const submit = () => {
    const id = parseInt(selectedUserId, 10);
    if (Number.isNaN(id) || id <= 0) {
      toast.error('Enter a valid sales exec user ID');
      return;
    }
    assignMutation.mutate(id);
  };

  // Build options for the Select (when allowed and loaded).
  const selectOptions = salesExecUsers.length > 0
    ? [
        { label: 'Select sales exec…', value: '' },
        ...salesExecUsers.map((u) => ({
          label: `${u.full_name} (${u.email})`,
          value: String(u.id),
        })),
      ]
    : null;

  // Allowed to list, but request returned 403 → fall back to text input.
  const useFallback = !canListUsers || usersIsError || (usersIsSuccess && salesExecUsers.length === 0);

  return (
    <Modal open={open} onClose={onClose} title="Assign Sales Exec" size="sm">
      <div className="space-y-4">
        <p className="text-sm text-neutral-600">
          Job <span className="font-semibold text-charcoal">{jobTitle}</span>
        </p>

        {!useFallback && selectOptions ? (
          <Select
            label="Sales Executive"
            required
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            options={selectOptions}
          />
        ) : (
          <>
            <Input
              label="Sales Exec User ID"
              required
              type="number"
              min="1"
              step="1"
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              placeholder="e.g. 42"
            />
            {canListUsers && usersIsError && (
              <p className="text-xs text-amber-700">
                Could not load user list — enter the sales exec user ID manually.
              </p>
            )}
            {!canListUsers && (
              <p className="text-xs text-neutral-500">
                User directory is restricted. Enter the sales exec user ID directly.
              </p>
            )}
          </>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100">
          <Button variant="outline" onClick={onClose} disabled={assignMutation.isPending}>Cancel</Button>
          <Button onClick={submit} loading={assignMutation.isPending} disabled={!selectedUserId}>
            Assign
          </Button>
        </div>
      </div>
    </Modal>
  );
}
