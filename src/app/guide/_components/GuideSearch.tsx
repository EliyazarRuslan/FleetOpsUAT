'use client';

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { GUIDE_MODULES } from '../_content/registry';
import { EXTRA_SEARCH_ENTRIES, pageSearchEntries } from '../_content/pages';
import { listKeys } from '../_lib/anchors';
import { buildSearchIndex, searchGuide } from '../_lib/search';

const noopSubscribe = () => () => {};
const isApple = () => /Mac|iPhone|iPad/.test(navigator.platform);

export default function GuideSearch() {
  const router = useRouter();
  const mac = useSyncExternalStore(noopSubscribe, isApple, () => false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const openRef = useRef(false);
  const listId = useId();

  const index = useMemo(() => buildSearchIndex(GUIDE_MODULES, [...EXTRA_SEARCH_ENTRIES, ...pageSearchEntries(GUIDE_MODULES)]), []);
  const results = useMemo(() => searchGuide(index, query), [index, query]);
  const resultKeys = useMemo(() => listKeys(results.map((r) => `${r.path} ${r.title}`)), [results]);
  const current = Math.min(active, Math.max(results.length - 1, 0));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        // Already open: the focused element is the dialog's own input, not the opener.
        if (!openRef.current) openerRef.current = document.activeElement as HTMLElement | null;
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    openRef.current = open;
    if (!open) return;
    inputRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery('');
    setActive(0);
    openerRef.current?.focus();
  };

  const go = (path: string) => {
    close();
    router.push(path);
  };

  const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Tab') {
      // The input is the only tab stop in the dialog; keep focus on it.
      e.preventDefault();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(Math.min(current + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(Math.max(current - 1, 0));
    } else if (e.key === 'Enter' && results[current]) {
      e.preventDefault();
      go(results[current].path);
    }
  };

  return (
    <>
      <button
        type="button"
        className="ug-search-trigger"
        onClick={(e) => {
          openerRef.current = e.currentTarget;
          setOpen(true);
        }}
        aria-haspopup="dialog"
      >
        <svg className="ug-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="9" cy="9" r="5.5" />
          <path d="M13.2 13.2 17 17" strokeLinecap="round" />
        </svg>
        <span className="ug-search-label">Search the guide</span>
        <kbd className="ug-kbd">{mac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>

      {open && (
        <div className="ug-overlay">
          <button type="button" className="ug-overlay-dismiss" tabIndex={-1} aria-label="Close search" onClick={close} />
          <div role="dialog" aria-modal="true" aria-label="Search the guide" className="ug-dialog">
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls={listId}
              aria-activedescendant={results[current] ? `${listId}-${current}` : undefined}
              aria-autocomplete="list"
              className="ug-dialog-input"
              aria-label="Search pages, steps and words"
              placeholder="Search pages, steps and words"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }}
              onKeyDown={onInputKey}
              autoComplete="off"
              spellCheck={false}
            />
            <ul id={listId} role="listbox" aria-label="Results" className="ug-results">
              {results.map((r, i) => (
                <li
                  key={resultKeys[i]}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === current}
                  className="ug-result"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(r.path)}
                >
                  <span className="ug-result-title">{r.title}</span>
                  <span className="ug-result-section">{r.section}</span>
                </li>
              ))}
            </ul>
            {query.trim() !== '' && results.length === 0 && (
              <p className="ug-no-match" role="status">No matches. Try a shorter word, like the screen name.</p>
            )}
            {query.trim() === '' && (
              <p className="ug-no-match">Type a screen, a button or a word you heard.</p>
            )}
            <div className="ug-dialog-foot" aria-hidden="true">
              <span><kbd className="ug-kbd">↑↓</kbd> move</span>
              <span><kbd className="ug-kbd">Enter</kbd> open</span>
              <span><kbd className="ug-kbd">Esc</kbd> close</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
