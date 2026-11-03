'use client';

import { useId, useState } from 'react';
import { MAX_DESCRIPTION } from './editorModel';

interface DescriptionComboboxProps {
  value: string;
  onChange: (value: string) => void;
  templates: readonly string[];
  label: string;
  error?: string;
  errorId?: string;
  inputId: string;
}

const MAX_OPTIONS = 8;

/** Free-text description with the vendor's recent lines as suggestions (ARIA 1.2 combobox). */
export default function DescriptionCombobox({ value, onChange, templates, label, error, errorId, inputId }: DescriptionComboboxProps) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const needle = value.trim().toLowerCase();
  const options = templates
    .filter((t) => t.toLowerCase() !== needle && (needle === '' || t.toLowerCase().includes(needle)))
    .slice(0, MAX_OPTIONS);
  const expanded = open && options.length > 0;

  function choose(option: string) {
    onChange(option);
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!expanded) {
        setOpen(true);
        setActive(e.key === 'ArrowDown' ? 0 : options.length - 1);
        return;
      }
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a + delta + options.length) % options.length);
    } else if (e.key === 'Enter') {
      // Never submits; picks the highlighted suggestion when there is one.
      e.preventDefault();
      if (expanded && active >= 0) choose(options[active]);
    } else if (e.key === 'Escape' && expanded) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setActive(-1);
    }
  }

  return (
    <div className="relative">
      <label htmlFor={inputId} className="sr-only">{label}</label>
      <input
        id={inputId}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        autoComplete="off"
        maxLength={MAX_DESCRIPTION + 50}
        placeholder="Describe the part or work"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className={
          'block h-11 w-full rounded-md border border-neutral-500 bg-surface-raised px-3 text-mobile-body text-charcoal ' +
          'placeholder:text-neutral-500 transition-[border-color,box-shadow] duration-150 hover:border-charcoal ' +
          'focus-visible:border-charcoal focus-visible:outline-none focus-visible:shadow-[0_0_0_3px_var(--color-primary)] ' +
          'aria-[invalid=true]:border-danger'
        }
      />
      <ul
        id={listId}
        role="listbox"
        aria-label={`${label} suggestions`}
        hidden={!expanded}
        className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-md border border-charcoal bg-surface-raised py-1 shadow-[var(--shadow-overlay)]"
      >
        {options.map((o, i) => (
          <li
            key={o}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            // mousedown, not click: keeps focus in the input so blur doesn't close first.
            onMouseDown={(e) => {
              e.preventDefault();
              choose(o);
            }}
            className="cursor-pointer px-3 py-2 text-mobile-support text-charcoal aria-selected:bg-command-active-bg hover:bg-command-hover-bg"
          >
            {o}
          </li>
        ))}
      </ul>
    </div>
  );
}
