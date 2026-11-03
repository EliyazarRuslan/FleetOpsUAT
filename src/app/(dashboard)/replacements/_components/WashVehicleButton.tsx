'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';

async function queueWash(vehicleNumber: string): Promise<unknown> {
  const res = await fetch('/api/wash-jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vehicleNumber, washVendor: 'TBA', notes: 'Queued from Replacement Pool' }),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error((j as { error?: string }).error || 'Failed to queue wash job');
  }
  const json = await res.json();
  if (!json.success) throw new Error(json.error || 'Failed to queue wash job');
  return json.data;
}

/**
 * "Wash vehicle" — creates a job in the Wash Jobs module after a confirm.
 * (Was a checkbox, which read like a reversible toggle but wrote immediately.)
 */
export default function WashVehicleButton({ vehicleNumber }: { vehicleNumber: string }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [sent, setSent] = useState(false);

  const mutation = useMutation({
    mutationFn: () => queueWash(vehicleNumber),
    onSuccess: () => {
      setSent(true);
      setConfirming(false);
      queryClient.invalidateQueries({ queryKey: ['wash-jobs'] });
      toast.success(`${vehicleNumber} queued for wash`);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (sent) return <span className="text-xs font-semibold text-[var(--color-primary-dark)]">Queued for wash</span>;

  return (
    <>
      <Button variant="command" size="sm" onClick={() => setConfirming(true)} title="Create a wash job in the Wash Jobs module">
        Wash vehicle
      </Button>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => mutation.mutate()}
        variant="info"
        title={`Queue ${vehicleNumber} for a wash?`}
        description="This creates a wash job (vendor TBA) in the Wash Jobs module. Cancel or reassign it there if needed."
        confirmLabel="Queue wash"
        loading={mutation.isPending}
      />
    </>
  );
}
