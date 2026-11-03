'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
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

  const selectOptions = assignees.map((u) => ({
    label: u.full_name ? `${u.full_name} (${u.email})` : u.email,
    value: String(u.id),
  }));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Assign sales exec"
      description={jobTitle}
      size="sm"
      dirty={selectedUserId !== '' && !assignMutation.isPending}
      footer={
        <ModalFooter
          primaryLabel="Assign"
          onPrimary={submit}
          loading={assignMutation.isPending}
          disabled={!selectedUserId || assigneesIsPending || assigneesIsError || assignees.length === 0 || !canSubmit}
          primaryTitle={canSubmit ? undefined : 'Not permitted for your role'}
        />
      }
    >
      <div className="space-y-4">
        <AssigneeField
          pending={assigneesIsPending}
          error={assigneesIsError}
          empty={assigneesIsSuccess && assignees.length === 0}
          value={selectedUserId}
          onChange={setSelectedUserId}
          options={selectOptions}
        />
      </div>
    </Modal>
  );
}

interface AssigneeFieldProps {
  pending: boolean;
  error: boolean;
  empty: boolean;
  value: string;
  onChange: (value: string) => void;
  options: { label: string; value: string }[];
}

function AssigneeField({ pending, error, empty, value, onChange, options }: AssigneeFieldProps) {
  if (pending) return <p className="text-sm text-neutral-500">Loading customer service users…</p>;
  if (error) {
    return (
      <p role="alert" className="text-sm text-[var(--status-danger-fg)]">
        Could not load customer service users. Please try again.
      </p>
    );
  }
  if (empty) {
    return (
      <p className="text-sm text-[var(--status-warning-fg)]">
        No active customer service users found. Add users with the Customer Service role in Settings.
      </p>
    );
  }
  return (
    <Select
      label="Customer service user"
      placeholder="Select a user"
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={options}
    />
  );
}
