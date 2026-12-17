'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import HoldToConfirmButton from '@/components/ui/HoldToConfirmButton';
import { OPTION_KIND_META, sameOptionName, type OptionKind } from '@/lib/limousineTrip';

interface OptionRow { id: string; name: string }

interface OptionPickerFieldProps {
  kind: OptionKind;
  value: string;
  onChange: (value: string) => void;
  label?: string;
  /** Marked compulsory (*) and blocks submit while blank. Default true. */
  required?: boolean;
}

async function readJson(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function OptionList({ id, suggestions, selectedId, onPick }: {
  id: string; suggestions: OptionRow[]; selectedId: string | undefined; onPick: (option: OptionRow) => void;
}) {
  return (
    <ul id={id} role="listbox" className="absolute left-0 right-0 top-[4.25rem] z-20 max-h-56 overflow-y-auto rounded-md border border-[var(--color-warm-border)] bg-surface-overlay shadow-[var(--shadow-overlay)]">
      {suggestions.map((o) => (
        <li
          key={o.id}
          role="option"
          aria-selected={selectedId === o.id}
          // mousedown, not click — fires before the input's blur closes the list.
          onMouseDown={(e) => { e.preventDefault(); onPick(o); }}
          className="interactive block w-full cursor-pointer px-3 py-2 text-left text-sm text-ink hover:bg-[var(--color-muted-bg)]"
        >
          {o.name}
        </li>
      ))}
    </ul>
  );
}

/** "New … detected. Add it to the list?" — shown after leaving the field with an unknown name. */
function AddPrompt({ id, noun, list, text, onYes, onNo }: {
  id: string; noun: string; list: string; text: string; onYes: () => void; onNo: () => void;
}) {
  return (
    <dialog open role="alertdialog" aria-labelledby={id} className="static m-0 w-auto rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-ink">
      <p id={id} className="text-sm font-semibold text-ink">New {noun} detected.</p>
      <p className="mt-0.5 text-sm text-neutral-700">Add &ldquo;{text}&rdquo; to {list}?</p>
      <div className="mt-2 flex gap-2">
        <Button type="button" size="sm" onClick={onYes}>Yes</Button>
        <Button type="button" size="sm" variant="outline" onClick={onNo}>No</Button>
      </div>
    </dialog>
  );
}

/** The kind's stored options, plus add / delete. */
function useOptionList(kind: OptionKind, onChange: (value: string) => void) {
  const queryClient = useQueryClient();
  const queryKey = ['limousine-options', kind];
  const list = useQuery<{ success: boolean; data: OptionRow[] }>({
    queryKey,
    queryFn: async () => readJson(await fetch(`/api/limousine/options?kind=${kind}`)),
  });
  const add = useMutation({
    mutationFn: async (name: string) => readJson(await fetch('/api/limousine/options', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, name }),
    })),
    onSuccess: (data: { data: OptionRow }) => { onChange(data.data.name); void queryClient.invalidateQueries({ queryKey }); },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => readJson(await fetch(`/api/limousine/options/${id}`, { method: 'DELETE' })),
    onSuccess: () => { onChange(''); void queryClient.invalidateQueries({ queryKey }); },
  });
  return { list, options: list.data?.data ?? [], add, remove };
}

/** The typed text, its exact stored match (case-insensitive) and the suggestions containing it. */
function matchOptions(options: OptionRow[], value: string) {
  const text = value.trim();
  if (!text) return { text, exact: undefined, suggestions: options };
  const needle = text.toLowerCase();
  return {
    text,
    exact: options.find((o) => sameOptionName(o.name, text)),
    suggestions: options.filter((o) => o.name.toLowerCase().includes(needle)),
  };
}

function DeleteFromList({ option, kind, pending, onDelete }: { option: OptionRow | undefined; kind: OptionKind; pending: boolean; onDelete: (id: string) => void }) {
  if (!option || kind === 'VEHICLE_TYPE') return null;
  return (
    <div className="flex items-center justify-start text-xs">
      <HoldToConfirmButton onConfirm={() => onDelete(option.id)} loading={pending} durationMs={3000} label="Delete from list (hold 3s)" />
    </div>
  );
}

function FieldLabel({ htmlFor, text, required }: { htmlFor: string; text: string; required: boolean }) {
  return (
    <label htmlFor={htmlFor} className="label-th">
      {text}
      {required && <span className="ml-1 text-[var(--status-danger-fg)]">*</span>}
    </label>
  );
}

function ErrorText({ error }: { error: Error | null }) {
  return error ? <p className="text-xs text-[var(--status-danger-fg)]">{error.message}</p> : null;
}

/** A New Job dropdown backed by fc_limousine_options: picks from the list,
 *  autofills an exact (case-insensitive) match, offers to add an unknown name,
 *  and deletes the selected entry from the list. */
export default function OptionPickerField({ kind, value, onChange, label, required = true }: OptionPickerFieldProps) {
  const meta = OPTION_KIND_META[kind];
  const inputId = `lj-option-${kind.toLowerCase()}`;
  const [open, setOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const [addDismissed, setAddDismissed] = useState<string | null>(null);
  const { list, options, add, remove } = useOptionList(kind, onChange);

  const { text, exact, suggestions } = matchOptions(options, value);

  // Autofill: an exact match snaps to the stored spelling when leaving the field.
  function settle() {
    setOpen(false);
    setTouched(true);
    if (exact && exact.name !== value) onChange(exact.name);
  }
  function pick(option: OptionRow) {
    onChange(option.name);
    setOpen(false);
    setTouched(true);
  }

  const settledOnUnknown = touched && !open && Boolean(text) && !exact;
  const showAddPrompt = settledOnUnknown && list.isSuccess && addDismissed !== text && !add.isPending;
  const showList = open && suggestions.length > 0;

  return (
    <div className="relative flex flex-col gap-1.5">
      <FieldLabel htmlFor={inputId} text={label ?? meta.field} required={required} />
      <input
        id={inputId}
        role="combobox"
        aria-expanded={showList}
        aria-controls={`${inputId}-options`}
        aria-autocomplete="list"
        autoComplete="off"
        required={required}
        maxLength={meta.max}
        value={value}
        onChange={(e) => { onChange(e.target.value); setOpen(true); add.reset(); }}
        onFocus={() => setOpen(true)}
        onBlur={settle}
        placeholder={`Pick or type a ${meta.noun}`}
        className="dashboard-control h-10 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 text-sm text-ink placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1"
      />

      {showList && <OptionList id={`${inputId}-options`} suggestions={suggestions} selectedId={exact?.id} onPick={pick} />}

      <ErrorText error={list.error} />
      <DeleteFromList option={exact} kind={kind} pending={remove.isPending} onDelete={(id) => remove.mutate(id)} />
      <ErrorText error={remove.error} />

      {showAddPrompt && (
        <AddPrompt id={`${inputId}-new`} noun={meta.noun} list={meta.list} text={text} onYes={() => add.mutate(text)} onNo={() => setAddDismissed(text)} />
      )}
      {add.isPending && <p className="text-xs text-neutral-500">Adding to {meta.list}…</p>}
      <ErrorText error={add.error} />
    </div>
  );
}
