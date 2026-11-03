import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';
import { useModulePermissions } from '@/hooks/useModulePermissions';

const INVALIDATE_KEYS = ['detailing', 'replacements', 'vehicle-availability', 'command-center', 'replacement-cover'];

async function unassign(vehicle: string) {
  const res = await fetch('/api/fleet/replacements/unassign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vehicle, releasedStatus: 'Available' }),
  });
  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    throw new Error((errJson as { error?: string }).error || 'Remove failed');
  }
  const json = await res.json();
  if (!json.success) throw new Error(json.error || 'Remove failed');
  return json;
}

/**
 * Release a wrongly-assigned replacement vehicle via
 * POST /api/fleet/replacements/unassign — pool row, chain events,
 * availability mirror and the detailing job all reset server-side.
 * `canUnassign` comes from vehicle-availability → unassign-replacement.
 */
export function useRemoveReplacement(replacementVehicle: string, onError?: () => void) {
  const queryClient = useQueryClient();
  const canUnassign = useModulePermissions('vehicle-availability').canDo('unassign-replacement');
  const mutation = useMutation({
    mutationFn: () => unassign(replacementVehicle),
    onSuccess: () => {
      toast.success(`Removed ${replacementVehicle} — back to Available`);
      for (const key of INVALIDATE_KEYS) queryClient.invalidateQueries({ queryKey: [key] });
    },
    onError: (err: Error) => {
      toast.error(err.message);
      onError?.();
    },
  });
  return { canUnassign, remove: mutation.mutate, removeAsync: mutation.mutateAsync, isPending: mutation.isPending };
}
