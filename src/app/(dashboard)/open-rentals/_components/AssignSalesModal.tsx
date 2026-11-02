'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { toast } from '@/components/ui/Toast';

interface AssigneeRow {
  id: number;
  email: string;
  full_name: string;
  role: string;
  roles: string[];
  status: string;
}

interface AssigneesResponse {
  success: boolean;
  data?: AssigneeRow[];
  error?: string;
}

interface AssignSalesModalProps {
  open: boolean;
  jobId: string | null;
  jobTitle: string;
  onClose: () => void;
  /** Access Control v2 gate for the 'assign-sales' action — defaults to allow. */
  canSubmit?: boolean;
}

/**
 * Modal for CCE / customer_service / branch_manager / super_admin to assign a
 * Customer Service user as the sales exec on an OPEN_RENTAL_HANDOFF job.
 */
export default function AssignSalesModal({ open, jobId, jobTitle, onClose, canSubmit = true }: AssignSalesModalProps) {
  const queryClient = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState('');

  // Reset selection on each open transition.
  const [lastOpen, setLastOpen] = useState(false);
  if (open && !lastOpen) { setLastOpen(true); setSelectedUserId(''); }
  if (!open && lastOpen) { setLastOpen(false); }

  const {
    data: assigneesData,
    isError: assigneesIsError,
    isPending: assigneesIsPending,
    isSuccess: assigneesIsSuccess,
  } = useQuery<AssigneesResponse>({
    queryKey: ['open-rental-assignees'],
    queryFn: async () => {
      const res = await fetch('/api/jobs/open-rental/assignees');
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || `HTTP ${res.status}`);
      }
      const json = (await res.json()) as AssigneesResponse;
      if (!json.success) throw new Error(json.error || `HTTP ${res.status}`);
      return json;
    },
    enabled: open,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const assignees = assigneesData?.data ?? [];

  const assignMutation = useMutation({
    mutationFn: async (salesExecUserId: number) => {
      if (!jobId) throw new Error('No job selected');
      const res = await fetch(`/api/jobs/${jobId}/open-rental/assign-sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ salesExecUserId }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || 'Assign failed');
      }
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Assign failed');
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
      toast.error('Select a customer service user');
      return;
    }
    assignMutation.mutate(id);
  };

  const selectOptions = [
    { label: 'Select customer service user…', value: '' },
    ...assignees.map((u) => ({
      label: `${u.full_name} (${u.email})`,
      value: String(u.id),
    })),
  ];

  return (
    <Modal open={open} onClose={onClose} title="Assign Sales Exec" size="sm">
      <div className="space-y-4">
        <p className="text-sm text-neutral-600">
          Job <span className="font-semibold text-ink">{jobTitle}</span>
        </p>

        {assigneesIsPending ? (
          <p className="text-sm text-neutral-500">Loading customer service users…</p>
        ) : assigneesIsError ? (
          <p className="text-sm text-[var(--status-danger-fg)]">
            Could not load customer service users. Please try again.
          </p>
        ) : assigneesIsSuccess && assignees.length === 0 ? (
          <p className="text-sm text-[var(--status-warning-fg)]">
            No active Customer Service users found. Add users with the Customer Service role in Settings.
          </p>
        ) : (
          <Select
            label="Customer Service"
            required
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            options={selectOptions}
          />
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100">
          <Button variant="outline" onClick={onClose} disabled={assignMutation.isPending}>Cancel</Button>
          <Button
            onClick={submit}
            loading={assignMutation.isPending}
            disabled={!selectedUserId || assigneesIsPending || assigneesIsError || assignees.length === 0 || !canSubmit}
            title={canSubmit ? undefined : 'Not permitted for your role'}
          >
            Assign
          </Button>
        </div>
      </div>
    </Modal>
  );
}
