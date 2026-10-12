'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/Toast';

export interface SalespersonRow {
  id: number;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SalespersonsResponse {
  success: boolean;
  data?: SalespersonRow[];
  error?: string;
}

export interface SalespersonMutationResponse {
  success: boolean;
  data?: SalespersonRow;
  error?: string;
  rowsAffected?: number;
}

export type SalespersonPatch = { name?: string; active?: boolean };

export function useSalespersons() {
  return useQuery<SalespersonsResponse>({
    queryKey: ['salespersons'],
    queryFn: async () => {
      const res = await fetch('/api/salespersons');
      if (!res.ok) throw new Error('Failed to load salespersons');
      return res.json();
    },
  });
}

export function formatSalespersonDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Singapore' });
}

interface SalespersonMutationCallbacks {
  /** After a successful create — the section closes the add dialog. */
  onCreated: () => void;
  /** After a successful rename — the section closes the rename dialog. */
  onRenamed: () => void;
}

/** Create + update (rename / toggle active) mutations with the toast copy the
 *  section relies on. Renames report the Fleet Listing cascade row count. */
export function useSalespersonMutations({ onCreated, onRenamed }: SalespersonMutationCallbacks) {
  const queryClient = useQueryClient();

  const createMutation = useMutation<SalespersonMutationResponse, Error, string>({
    mutationFn: async (name: string) => {
      const res = await fetch('/api/salespersons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to create salesperson');
      }
      const payload: SalespersonMutationResponse = await res.json();
      if (!payload.success) {
        throw new Error(payload.error ?? 'Failed to create salesperson');
      }
      return payload;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['salespersons'] });
      onCreated();
      toast.success('Salesperson created');
    },
    onError: (err) => {
      toast.error(err.message);
    },
  });

  const updateMutation = useMutation<
    SalespersonMutationResponse,
    Error,
    { id: number; payload: SalespersonPatch }
  >({
    mutationFn: async ({ id, payload }) => {
      const res = await fetch(`/api/salespersons/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error ?? 'Failed to update salesperson');
      }
      const body: SalespersonMutationResponse = await res.json();
      if (!body.success) {
        throw new Error(body.error ?? 'Failed to update salesperson');
      }
      return body;
    },
    onSuccess: (payload, variables) => {
      queryClient.invalidateQueries({ queryKey: ['salespersons'] });
      if (variables.payload.name !== undefined) {
        const rows = payload.rowsAffected ?? 0;
        if (rows > 0) {
          toast.success(`Salesperson renamed • ${rows} rows updated in Fleet Listing`);
        } else {
          toast.success('Salesperson renamed');
        }
        onRenamed();
      } else if (variables.payload.active !== undefined) {
        toast.success(variables.payload.active ? 'Salesperson reactivated' : 'Salesperson deactivated');
      }
    },
    onError: (err) => {
      toast.error(err.message);
    },
  });

  return { createMutation, updateMutation };
}

export type SalespersonMutations = ReturnType<typeof useSalespersonMutations>;
