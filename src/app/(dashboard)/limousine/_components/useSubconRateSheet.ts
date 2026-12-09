'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChauffeurRateKey } from '@/lib/limousineRates';
import type { MalaysiaDestination } from '@/lib/limousineTrip';
import type { LimousineSubcon, SubconRateFieldKey, SubconRateValues } from '@/lib/limousineSubconRates';
import { withSubconCell, withSubconChauffeur, withSubconMalaysia, type SubconPeriod } from '../_lib/subconSheet';
import { subconRatesKey, type SubconRatesResponse } from './useNewJobCosts';

interface VehicleTypeResponse { success: boolean; data: { id: string; name: string }[] }

async function readJson<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
  if (!response.ok || result.success !== true) throw new Error(result.error ?? 'Request failed');
  return result as T;
}

/** One subcon's rate sheet: its saved rates, the vehicle types, the draft being
 *  edited (whole sheet), the period shown, and Save. */
export function useSubconRateSheet(subcon: LimousineSubcon) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<SubconRateValues | null>(null);
  const [period, setPeriod] = useState<SubconPeriod>('standard');
  const [message, setMessage] = useState('');
  const details = useQuery<SubconRatesResponse>({
    queryKey: subconRatesKey(subcon.id),
    queryFn: async () => readJson(await fetch(`/api/limousine/subcons/${encodeURIComponent(subcon.id)}`)),
  });
  const vehicles = useQuery<VehicleTypeResponse>({
    queryKey: ['limousine-options', 'VEHICLE_TYPE'],
    queryFn: async () => readJson(await fetch('/api/limousine/options?kind=VEHICLE_TYPE')),
  });

  const rates = draft ?? details.data?.data.rates ?? null;
  const save = useMutation({
    mutationFn: async () => readJson(await fetch(`/api/limousine/subcons/${encodeURIComponent(subcon.id)}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rates }),
    })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: subconRatesKey(subcon.id) });
      setDraft(null);
      setEditing(false);
      setMessage(`${subcon.name} rates saved.`);
    },
  });

  const update = (change: (current: SubconRateValues) => SubconRateValues) => {
    if (!rates) return;
    setDraft(change(rates));
    setMessage('');
    save.reset();
  };

  return {
    details, vehicles, rates, draft, editing, period, message, save, setPeriod,
    loading: details.isLoading || vehicles.isLoading,
    loadError: details.error ?? vehicles.error,
    vehicleTypes: (vehicles.data?.data ?? []).map((vehicle) => vehicle.name),
    setCell: (model: string, key: SubconRateFieldKey, value: string) => update((r) => withSubconCell(r, period, model, key, value)),
    setMalaysia: (destination: MalaysiaDestination, field: 'minHours' | 'rate', value: string) =>
      update((r) => withSubconMalaysia(r, period, destination, field, value)),
    setChauffeur: (key: ChauffeurRateKey, value: string) => update((r) => withSubconChauffeur(r, key, value)),
    startEditing: () => { setEditing(true); setMessage(''); },
    stopEditing: () => { setEditing(false); setDraft(null); save.reset(); },
  };
}

export type SubconRateSheet = ReturnType<typeof useSubconRateSheet>;
