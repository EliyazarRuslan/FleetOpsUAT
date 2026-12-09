'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isRateValueValid, type AdditionalCharge } from '@/lib/limousineRates';
import { ADDITIONAL_CHARGES_QUERY_KEY } from '../_lib/queryKeys';
import type { AdditionalChargeDraft } from './AdditionalChargeRows';

export type AdditionalChargeScope = 'chauffeur' | 'other';

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}

const isChauffeurRow = (r: AdditionalCharge) => Boolean(r.code?.startsWith('CHAUFFEUR_'));

/** The rows a tab shows: chauffeur ones on Rates → Chauffeur, the rest elsewhere. */
export const rowsInScope = (rows: readonly AdditionalCharge[], scope: AdditionalChargeScope) =>
  rows.filter((r) => (scope === 'chauffeur' ? isChauffeurRow(r) : !isChauffeurRow(r)));

const isDraftValid = (draft: AdditionalChargeDraft | null) =>
  Boolean(draft && draft.item.trim() && draft.charge.trim() && isRateValueValid(draft.charge));

/** Additional charges: the list, the row being added/edited, and save/remove. */
export function useAdditionalChargeEditor(scope: AdditionalChargeScope) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<AdditionalChargeDraft | null>(null);
  const [removing, setRemoving] = useState<AdditionalCharge | null>(null);
  const [message, setMessage] = useState('');

  const charges = useQuery<{ data: AdditionalCharge[] }>({
    queryKey: ADDITIONAL_CHARGES_QUERY_KEY,
    queryFn: async () => readJson(await fetch('/api/limousine/additional-charges')),
  });

  const save = useMutation({
    mutationFn: async (d: AdditionalChargeDraft) => readJson(await fetch('/api/limousine/additional-charges', {
      method: d.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(d.id ? { id: d.id } : {}), item: d.item, charge: d.charge, description: d.description }),
    })),
    onSuccess: async (_data, d) => {
      await queryClient.invalidateQueries({ queryKey: ADDITIONAL_CHARGES_QUERY_KEY });
      setMessage(d.id ? `Saved ${d.item.trim()}.` : `Added ${d.item.trim()}.`);
      setDraft(null);
    },
  });
  const remove = useMutation({
    mutationFn: async (row: AdditionalCharge) => readJson(await fetch(`/api/limousine/additional-charges?id=${row.id}`, { method: 'DELETE' })),
    onSuccess: async (_data, row) => {
      setRemoving(null);
      await queryClient.invalidateQueries({ queryKey: ADDITIONAL_CHARGES_QUERY_KEY });
      setMessage(`Removed ${row.item}.`);
    },
  });

  const open = (next: AdditionalChargeDraft) => { setDraft(next); setMessage(''); save.reset(); };

  return {
    charges,
    rows: rowsInScope(charges.data?.data ?? [], scope),
    draft,
    draftValid: isDraftValid(draft),
    setDraft,
    removing,
    setRemoving,
    message,
    error: save.error ?? remove.error,
    save,
    remove,
    startEdit: (row: AdditionalCharge) => open({ id: row.id, item: row.item, charge: row.charge, description: row.description }),
    startAdd: () => open({ id: null, item: '', charge: '', description: '' }),
    cancelEdit: () => { setDraft(null); save.reset(); },
  };
}
