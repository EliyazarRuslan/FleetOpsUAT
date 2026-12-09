'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { emptyRateValues, rateKeyOf, type RateSet, type RateValues } from '@/lib/limousineRates';
import {
  buildMatrixRows, changedMatrixRows, cleanModelName, isDuplicateModel, matrixValid, matrixValuesOf, newModelValid, withoutDraftRow,
  type MatrixRow, type OptionRow, type RateRow,
} from '../_lib/rateMatrix';

interface SaveRow { vehicleType: string; values: RateValues; addVehicleType?: boolean }
export interface NewModelDraft { name: string; values: RateValues }

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.error || 'Request failed');
  return data;
}

const putRates = async (set: RateSet, rows: SaveRow[]) => readJson(await fetch('/api/limousine/rates', {
  method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ set, rows }),
}));

/** Rates → one vehicle-model matrix: Vehicle types × rate columns, edited in
 *  place, plus adding and deleting a vehicle model. */
export function useRatesMatrix(set: RateSet) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, RateValues>>({});
  const [adding, setAdding] = useState<NewModelDraft | null>(null);
  const [deleting, setDeleting] = useState<MatrixRow | null>(null);
  const [message, setMessage] = useState('');

  const types = useQuery<{ data: OptionRow[] }>({
    queryKey: ['limousine-options', 'VEHICLE_TYPE'],
    queryFn: async () => readJson(await fetch('/api/limousine/options?kind=VEHICLE_TYPE')),
  });
  const rates = useQuery<{ data: RateRow[] }>({
    queryKey: ['limousine-rates', set],
    queryFn: async () => readJson(await fetch(`/api/limousine/rates?set=${set}`)),
  });
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['limousine-options', 'VEHICLE_TYPE'] }),
    queryClient.invalidateQueries({ queryKey: ['limousine-rates'] }),
  ]);

  const rows = buildMatrixRows(types.data?.data ?? [], rates.data?.data ?? []);
  const valuesOf = (row: MatrixRow) => matrixValuesOf(row, draft);
  const changed = changedMatrixRows(rows, draft);
  const newName = cleanModelName(adding?.name);
  const duplicate = isDuplicateModel(rows, newName);

  const save = useMutation({
    mutationFn: () => putRates(set, changed.map((row) => ({ vehicleType: row.name, values: valuesOf(row) }))),
    onSuccess: async () => {
      await refresh();
      setMessage(`Saved ${changed.length} row${changed.length === 1 ? '' : 's'}.`);
      setEditing(false); setDraft({});
    },
  });
  const add = useMutation({
    mutationFn: () => putRates(set, [{ vehicleType: newName, values: adding?.values ?? emptyRateValues(), addVehicleType: true }]),
    onSuccess: async () => { await refresh(); setMessage(`Added ${newName}.`); setAdding(null); },
  });
  const remove = useMutation({
    mutationFn: async (row: MatrixRow) => (row.optionId
      ? readJson(await fetch(`/api/limousine/options/${row.optionId}`, { method: 'DELETE' }))
      : putRates(set, [{ vehicleType: row.name, values: emptyRateValues() }])),
    onSuccess: async (_data, row) => {
      setDraft((prev) => withoutDraftRow(prev, row.name));
      setDeleting(null);
      await refresh();
      setMessage(`Deleted ${row.name}.`);
    },
  });

  return {
    types, rates, rows, changed, valuesOf, editing, adding, deleting, message, duplicate, save, add, remove,
    valid: matrixValid(rows, draft),
    addValid: newModelValid(adding, newName, duplicate),
    loading: rates.isLoading || types.isLoading,
    loadError: rates.error ?? types.error,
    actionError: save.error ?? add.error ?? remove.error,
    setDeleting,
    setCell: (row: MatrixRow, key: keyof RateValues, value: string) => {
      setDraft((prev) => ({ ...prev, [rateKeyOf(row.name)]: { ...valuesOf(row), [key]: value } }));
      setMessage('');
    },
    startEditing: () => { setEditing(true); setMessage(''); },
    stopEditing: () => { setEditing(false); setDraft({}); save.reset(); },
    startAdding: () => { setAdding({ name: '', values: emptyRateValues() }); setMessage(''); add.reset(); },
    editAdding: (next: NewModelDraft) => setAdding(next),
    cancelAdding: () => { setAdding(null); add.reset(); },
  };
}

export type RatesMatrixEditor = ReturnType<typeof useRatesMatrix>;
