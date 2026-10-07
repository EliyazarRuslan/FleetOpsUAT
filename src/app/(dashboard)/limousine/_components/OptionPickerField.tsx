'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { OPTION_KIND_META, sameOptionName, type OptionKind } from '@/lib/limousineTrip';

interface OptionRow { id: string; name: string }

interface OptionPickerFieldProps {
  kind: OptionKind;
  value: string;
  onChange: (value: string) => void;
  /** Marked compulsory (*) and blocks submit while blank. Default true. */
  required?: boolean;
}

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

/** A New Job dropdown backed by fc_limousine_options: picks from the list,
 *  autofills an exact (case-insensitive) match, offers to add an unknown name,
 *  and deletes the selected entry from the list. */
export default function OptionPickerField({ kind, value, onChange, required = true }: OptionPickerFieldProps) {
  const meta = OPTION_KIND_META[kind];
  const inputId = `lj-option-${kind.toLowerCase()}`;
  const queryClient = useQueryClient();
  const queryKey = ['limousine-options', kind];
  const [open, setOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const [addDismissed, setAddDismissed] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const list = useQuery<{ success: boolean; data: OptionRow[] }>({
    queryKey,
    queryFn: async () => readJson(await fetch(`/api/limousine/options?kind=${kind}`)),
  });
  const options = list.data?.data ?? [];
  const text = value.trim();
  const exact = text ? options.find((o) => sameOptionName(o.name, text)) : undefined;
  const suggestions = text ? options.filter((o) => o.name.toLowerCase().includes(text.toLowerCase())) : options;

  const add = useMutation({
    mutationFn: async () => readJson(await fetch('/api/limousine/options', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, name: text }),
    })),
    onSuccess: (data: { data: OptionRow }) => { onChange(data.data.name); void queryClient.invalidateQueries({ queryKey }); },
  });

  const remove = useMutation({
    mutationFn: async (id: string) => readJson(await fetch(`/api/limousine/options/${id}`, { method: 'DELETE' })),
    onSuccess: () => { setConfirmDelete(false); onChange(''); void queryClient.invalidateQueries({ queryKey }); },
  });

  // Autofill: an exact match snaps to the stored spelling when leaving the field.
  function settle() {
    setOpen(false);
    setTouched(true);
    if (exact && exact.name !== value) onChange(exact.name);
  }

  const showAddPrompt = touched && !open && Boolean(text) && list.isSuccess && !exact && addDismissed !== text && !add.isPending;

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor={inputId} className="label-th">
        {meta.field}
        {required && <span className="ml-1 text-[var(--color-danger)]">*</span>}
      </label>
      <input
        id={inputId}
        role="combobox"
        aria-expanded={open && suggestions.length > 0}
        aria-controls={`${inputId}-options`}
        aria-autocomplete="list"
        autoComplete="off"
        required={required}
        maxLength={meta.max}
        value={value}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setConfirmDelete(false); add.reset(); }}
        onFocus={() => setOpen(true)}
        onBlur={settle}
        placeholder={`Pick or type a ${meta.noun}`}
        className="dashboard-control h-9 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900 placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
      />

      {open && suggestions.length > 0 && (
        <ul id={`${inputId}-options`} role="listbox" className="absolute left-0 right-0 top-[4.25rem] z-20 max-h-56 overflow-y-auto rounded-lg border border-[var(--color-warm-border)] bg-white shadow-lg">
          {suggestions.map((o) => (
            <li key={o.id} role="option" aria-selected={exact?.id === o.id}>
              <button
                type="button"
                // mousedown, not click — fires before the input's blur closes the list.
                onMouseDown={(e) => { e.preventDefault(); onChange(o.name); setOpen(false); setTouched(true); }}
                className="interactive block w-full px-3 py-2 text-left text-sm text-charcoal hover:bg-amber-50"
              >
                {o.name}
              </button>
            </li>
          ))}
        </ul>
      )}

      {list.isError && <p className="text-xs text-[var(--color-danger)]">{list.error.message}</p>}
      {exact && !confirmDelete && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[var(--color-success)]">In {meta.list}</span>
          {/* Vehicle types carry rates — they are removed from Limousine → Rates only. */}
          {kind !== 'VEHICLE_TYPE' && (
            <button type="button" onClick={() => setConfirmDelete(true)} className="interactive font-semibold text-[var(--color-danger)] underline-offset-2 hover:underline">
              Delete from list
            </button>
          )}
        </div>
      )}
      {exact && confirmDelete && kind !== 'VEHICLE_TYPE' && (
        <div role="alertdialog" aria-labelledby={`${inputId}-delete`} className="rounded-lg border border-red-200 bg-red-50 p-3">
          <p id={`${inputId}-delete`} className="text-sm text-charcoal">Delete &ldquo;{exact.name}&rdquo; from {meta.list}?</p>
          <div className="mt-2 flex gap-2">
            <Button type="button" size="sm" variant="danger" loading={remove.isPending} onClick={() => remove.mutate(exact.id)}>Delete</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {remove.isError && <p className="text-xs text-[var(--color-danger)]">{remove.error.message}</p>}

      {showAddPrompt && (
        <div role="alertdialog" aria-labelledby={`${inputId}-new`} className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p id={`${inputId}-new`} className="text-sm font-semibold text-charcoal">New {meta.noun} detected.</p>
          <p className="mt-0.5 text-sm text-neutral-700">Add &ldquo;{text}&rdquo; to {meta.list}?</p>
          <div className="mt-2 flex gap-2">
            <Button type="button" size="sm" onClick={() => add.mutate()}>Yes</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setAddDismissed(text)}>No</Button>
          </div>
        </div>
      )}
      {add.isPending && <p className="text-xs text-neutral-500">Adding to {meta.list}…</p>}
      {add.isError && <p className="text-xs text-[var(--color-danger)]">{add.error.message}</p>}
    </div>
  );
}
