'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { POPOVER_DIVIDER, POPOVER_PANEL, popoverOptionClass } from './popoverStyles';

export interface HeaderSearchOption {
  key: string;
  /** Bold text, e.g. the account code or "#7P0UVT". */
  primary: string;
  secondary?: string | null;
  /** Right-aligned, muted, e.g. "Limousine · Assigned". */
  meta?: string | null;
}

const MAX_RESULTS = 10;

/** A header search box: suggestions as you type; Enter submits the highlighted
 *  suggestion (or the typed text when none is highlighted). `onSubmit` may return
 *  a message to show under the box, e.g. "No job #X". */
export default function HeaderSearchField({ id, label, placeholder, className = 'w-56', options, onSubmit }: {
  id: string; label: string; placeholder: string; className?: string;
  /** The suggestions for the typed text (already filtered). */
  options: (text: string) => HeaderSearchOption[];
  onSubmit: (text: string, option: HeaderSearchOption | null) => string | void;
}) {
  const listId = `${id}-options`;
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [message, setMessage] = useState('');
  const [position, setPosition] = useState<{ left: number; top: number; width: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const query = text.trim();
  const all = query ? options(query) : [];
  const results = all.slice(0, MAX_RESULTS);
  const showList = open && query.length > 0 && !message;

  // The list floats over the page (the tab card clips overflow), under the input, right-aligned.
  useEffect(() => {
    if (!showList) return;
    function place() {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(Math.max(rect.width, 420), window.innerWidth - 16);
      setPosition({ left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)), top: rect.bottom + 4, width });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [showList]);

  function submit(option: HeaderSearchOption | null) {
    if (!query && !option) return;
    const problem = onSubmit(query, option);
    if (problem) { setMessage(problem); return; }
    setText('');
    setOpen(false);
    setActive(-1);
    setMessage('');
    inputRef.current?.blur();
  }

  return (
    <div className={`relative shrink-0 self-center ${className}`}>
      <label htmlFor={id} className="sr-only">{label}</label>
      <svg className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-4.35-4.35M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14Z" />
      </svg>
      <input
        ref={inputRef}
        id={id}
        type="search"
        role="combobox"
        aria-expanded={showList && results.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 && results[active] ? `${listId}-${results[active].key}` : undefined}
        aria-describedby={message ? `${id}-message` : undefined}
        aria-invalid={message ? true : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={text}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(-1); setMessage(''); }}
        onFocus={() => setOpen(true)}
        onBlur={() => { setOpen(false); setMessage(''); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && results.length) { e.preventDefault(); setOpen(true); setActive((i) => (i + 1) % results.length); }
          else if (e.key === 'ArrowUp' && results.length) { e.preventDefault(); setActive((i) => (i <= 0 ? results.length - 1 : i - 1)); }
          else if (e.key === 'Enter') { e.preventDefault(); submit(active >= 0 ? results[active] ?? null : null); }
          else if (e.key === 'Escape') setOpen(false);
        }}
        className="dashboard-control h-10 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised pl-8 pr-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1"
      />
      {message && <p id={`${id}-message`} role="alert" className="absolute left-0 right-0 top-full z-10 mt-1 rounded-md border border-[var(--color-warm-border)] bg-surface-overlay px-2 py-1 text-xs text-ink shadow-[var(--shadow-raised)]">{message}</p>}
      {showList && position && createPortal(
        <div className={`fixed z-[1000] max-h-80 ${POPOVER_PANEL}`}
          style={{ left: position.left, top: position.top, width: position.width }}>
          {results.length === 0
            ? <p className="px-3 py-2 text-xs text-neutral-500">No matches for “{query}”.</p>
            : <>
              <ul id={listId} role="listbox" aria-label={`${label} suggestions`}>
                {results.map((option, i) => (
                  <li key={option.key} id={`${listId}-${option.key}`} role="option" aria-selected={i === active}
                    onMouseDown={(e) => { e.preventDefault(); submit(option); }}
                    onMouseEnter={() => setActive(i)}
                    className={`interactive flex cursor-pointer items-center gap-2 px-3 py-2 text-xs first:border-t-0 ${POPOVER_DIVIDER} ${popoverOptionClass(i === active)}`}>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-semibold">{option.primary}</span>
                      {option.secondary && <span className="text-neutral-500"> · {option.secondary}</span>}
                    </span>
                    {option.meta && <span className="shrink-0 text-neutral-500">{option.meta}</span>}
                  </li>
                ))}
              </ul>
              {all.length > results.length && <p className={`px-3 py-1.5 text-2xs text-neutral-500 ${POPOVER_DIVIDER}`}>{all.length - results.length} more — type more to narrow down.</p>}
            </>}
        </div>,
        document.body,
      )}
    </div>
  );
}
