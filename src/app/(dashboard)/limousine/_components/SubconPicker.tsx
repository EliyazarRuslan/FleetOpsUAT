'use client';

import { useId, useState, type KeyboardEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SUBCON_NAME_MAX, type LimousineSubcon } from '@/lib/limousineSubconRates';
import { filterSubcons, subconPickerKeyAction, subconPickerPlaceholder, subconPickerValue } from '../_lib/subconPicker';
import { SUBCONS_QUERY_KEY } from './useNewJobCosts';

interface SubconListResponse { success: boolean; data: LimousineSubcon[] }

async function readJson<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
  if (!response.ok || result.success !== true) throw new Error(result.error ?? 'Request failed');
  return result as T;
}

/** The picker's text, open state, highlighted row and the subcon list. */
function useSubconPicker(selected: LimousineSubcon | null, onSelect: (subcon: LimousineSubcon) => void) {
  const [text, setText] = useState(selected?.name ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  // A closed box shows the picked subcon; follow selection changes made from outside.
  const selectedName = selected?.name ?? '';
  const [syncedName, setSyncedName] = useState(selectedName);
  if (!open && selectedName !== syncedName) {
    setSyncedName(selectedName);
    setText(selectedName);
  }

  const list = useQuery<SubconListResponse>({
    queryKey: SUBCONS_QUERY_KEY,
    queryFn: async () => readJson(await fetch('/api/limousine/subcons')),
  });
  const choices = filterSubcons(list.data?.data ?? [], text);
  const activeIndex = Math.min(active, Math.max(choices.length - 1, 0));

  function close() {
    setOpen(false);
    setText(selectedName);
  }
  function choose(index: number) {
    const choice = choices[index];
    if (!choice) return;
    onSelect(choice);
    setText(choice.name);
    setOpen(false);
    setActive(0);
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const action = subconPickerKeyAction(event.key, open, activeIndex, choices.length);
    if (action?.kind === 'close') { close(); return; }
    if (!action) return;
    event.preventDefault();
    if (action.kind === 'choose') { choose(activeIndex); return; }
    setOpen(true);
    setActive(action.index);
  }

  return {
    text, open, list, choices, activeIndex, query: text.trim(), close, choose, onKeyDown, setActive,
    onType: (value: string) => { setText(value); setOpen(true); setActive(0); },
    onFocus: () => {
      setOpen(true);
      if (!text && selected) setText(selected.name);
    },
  };
}

type Picker = ReturnType<typeof useSubconPicker>;

function SubconChoiceList({ picker, listId, selectedId }: { picker: Picker; listId: string; selectedId: string | undefined }) {
  return (
    <ul id={listId} role="listbox" aria-label="Subcons" className="absolute left-0 right-0 z-30 mt-1 max-h-60 overflow-y-auto rounded-md border border-[var(--color-warm-border)] bg-surface-overlay shadow-[var(--shadow-overlay)]">
      {picker.choices.map((subcon, index) => (
        <li key={subcon.id} id={`${listId}-${index}`} role="option"
          aria-selected={index === picker.activeIndex}
          // mousedown, not click — fires before the input's blur closes the list.
          onMouseDown={(event) => { event.preventDefault(); picker.choose(index); }}
          onMouseEnter={() => picker.setActive(index)}
          className={`cursor-pointer px-3 py-2 text-sm text-ink ${index === picker.activeIndex ? 'bg-[var(--color-muted-bg)]' : ''}`}>
          {subcon.name}{selectedId === subcon.id && <span className="ml-2 text-xs text-neutral-500">(selected)</span>}
        </li>
      ))}
    </ul>
  );
}

/** Loading / error / no-match lines under the box. */
function SubconPickerStatus({ picker }: { picker: Picker }) {
  const { list, open, query, choices } = picker;
  return (
    <>
      {list.isLoading && <p className="mt-1 text-xs text-neutral-500">Loading subcons...</p>}
      {list.isError && <p role="alert" className="mt-1 text-sm text-[var(--status-danger-fg)]">{list.error.message}</p>}
      {open && query && !choices.length && list.isSuccess && <p className="mt-1 text-xs text-neutral-500">No subcon matches.</p>}
    </>
  );
}

/** Search the subcon list and pick one. The list is fixed — no new subcons are
 *  added from here. compact: the New Job Farm-Out field (small, shows the picked name). */
export default function SubconPicker({ selected, onSelect, label = 'Subcon', compact = false }: {
  selected: LimousineSubcon | null;
  onSelect: (subcon: LimousineSubcon) => void;
  label?: string;
  compact?: boolean;
}) {
  const inputId = useId();
  const listId = `${inputId}-list`;
  const picker = useSubconPicker(selected, onSelect);
  const listShown = picker.open && picker.choices.length > 0;

  return (
    <div className={`relative ${compact ? 'flex min-w-0 flex-col gap-1.5' : 'max-w-md'}`}>
      <label htmlFor={inputId} className={compact ? 'label-th !text-2xs' : 'label-th'}>{label}</label>
      <input
        id={inputId}
        role="combobox"
        aria-expanded={listShown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={listShown ? `${listId}-${picker.activeIndex}` : undefined}
        autoComplete="off"
        maxLength={SUBCON_NAME_MAX}
        value={subconPickerValue(compact, picker.open, selected, picker.text)}
        placeholder={subconPickerPlaceholder(compact, selected)}
        onChange={(event) => picker.onType(event.target.value)}
        onFocus={picker.onFocus}
        onBlur={picker.close}
        onKeyDown={picker.onKeyDown}
        className={`dashboard-control w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised text-ink placeholder:text-neutral-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1 ${compact ? 'h-8 px-2 md:!text-xs' : 'mt-1 h-10 px-3 text-sm'}`}
      />
      {listShown && <SubconChoiceList picker={picker} listId={listId} selectedId={selected?.id} />}
      <SubconPickerStatus picker={picker} />
    </div>
  );
}
