'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface CompanySearchAccount { id: string; accountCode: string; companyName: string }
export interface CompanySearchValue { text: string; account: CompanySearchAccount | null }

/** Suggestions open from this many characters (as the New Job account search). */
const MIN_CHARS = 2;
const MAX_SUGGESTIONS = 12;

const norm = (v: string) => v.trim().toLocaleLowerCase();

/** Accounts whose code or company name contains the text. */
export function matchingAccounts(accounts: CompanySearchAccount[], text: string): CompanySearchAccount[] {
  const q = norm(text);
  if (q.length < MIN_CHARS) return [];
  return accounts.filter((a) => norm(a.accountCode).includes(q) || norm(a.companyName).includes(q)).slice(0, MAX_SUGGESTIONS);
}

/** Company search — type an account code or company name, then pick from the
 *  suggestions (same look and 2-character trigger as New Job → Company Name). */
export default function CompanySearchField({ id, label, accounts, value, onChange }: {
  id: string; label: string; accounts: CompanySearchAccount[]; value: CompanySearchValue; onChange: (v: CompanySearchValue) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [position, setPosition] = useState<{ left: number; top: number; width: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestions = open && !value.account ? matchingAccounts(accounts, value.text) : [];
  const listId = `${id}-options`;
  const showList = open && !value.account && norm(value.text).length >= MIN_CHARS;

  // The list floats over the page (the calendar card clips overflow), under the input.
  useEffect(() => {
    if (!showList) return;
    function place() {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(Math.max(rect.width, 420), window.innerWidth - 16);
      setPosition({ left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)), top: rect.bottom + 4, width });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [showList]);

  function choose(account: CompanySearchAccount) {
    onChange({ text: account.accountCode || account.companyName, account });
    setOpen(false);
    setActive(-1);
  }

  return (
    <div className="flex w-64 flex-col gap-1.5">
      <label htmlFor={id} className="label-th">{label}</label>
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          type="search"
          role="combobox"
          aria-expanded={showList && suggestions.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 && suggestions[active] ? `${listId}-${suggestions[active].id}` : undefined}
          autoComplete="off"
          placeholder="Search account code or company"
          value={value.text}
          onChange={(e) => { onChange({ text: e.target.value, account: null }); setOpen(true); setActive(-1); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && suggestions.length) { e.preventDefault(); setOpen(true); setActive((i) => (i + 1) % suggestions.length); }
            else if (e.key === 'ArrowUp' && suggestions.length) { e.preventDefault(); setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1)); }
            else if (e.key === 'Enter' && active >= 0 && suggestions[active]) { e.preventDefault(); choose(suggestions[active]); }
            else if (e.key === 'Escape') setOpen(false);
          }}
          className="dashboard-control h-9 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
        />
      </div>
      {showList && (suggestions.length === 0
        ? <p className="text-xs text-[var(--color-warning)]">No matching accounts.</p>
        : position && createPortal(
          <div className="max-h-64 overflow-auto rounded-lg border border-[var(--color-primary)] bg-neutral-700 text-white shadow-lg"
            style={{ position: 'fixed', left: position.left, top: position.top, width: position.width, zIndex: 1000 }}>
            <table className="w-full table-fixed border-collapse border-y border-[var(--color-primary)] text-sm">
              <thead className="sticky top-0 border-b border-[var(--color-primary)] bg-neutral-800 text-left text-white">
                <tr>
                  <th scope="col" className="w-2/5 px-3 py-2 label-th !text-2xs !text-white">Company Account Code</th>
                  <th scope="col" className="w-3/5 px-3 py-2 label-th !text-2xs !text-white">Company Name</th>
                </tr>
              </thead>
              <tbody id={listId} role="listbox" aria-label={`${label} suggestions`}>
                {suggestions.map((a, i) => (
                  <tr key={a.id} id={`${listId}-${a.id}`} role="option" aria-selected={i === active}
                    onMouseDown={(e) => { e.preventDefault(); choose(a); }}
                    onMouseEnter={() => setActive(i)}
                    className={`interactive cursor-pointer border-t border-[var(--color-primary)] text-white ${i === active ? 'bg-neutral-600' : 'hover:bg-neutral-600'}`}>
                    <td className="break-words px-3 py-2 !text-xs">{a.accountCode || '—'}</td>
                    <td className="break-words px-3 py-2 !text-xs">{a.companyName || 'Unnamed company'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
          document.body,
        ))}
    </div>
  );
}
