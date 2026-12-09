'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { POPOVER_DIVIDER, POPOVER_HEAD, POPOVER_PANEL, popoverOptionClass } from './popoverStyles';

export interface CompanySearchAccount { id: string; accountCode: string; companyName: string }
export interface CompanySearchValue { text: string; account: CompanySearchAccount | null }

/** Suggestions open from this many characters (as the New Job account search). */
const MIN_CHARS = 2;
const MAX_SUGGESTIONS = 12;

const norm = (v: string) => v.trim().toLocaleLowerCase();

/** Accounts whose code or company name contains the text. */
function matchingAccounts(accounts: CompanySearchAccount[], text: string): CompanySearchAccount[] {
  const q = norm(text);
  if (q.length < MIN_CHARS) return [];
  const contains = (field: string) => field.trim().toLocaleLowerCase().includes(q);
  return accounts.filter((a) => contains(a.accountCode) || contains(a.companyName)).slice(0, MAX_SUGGESTIONS);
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
          className="dashboard-control h-10 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1"
        />
      </div>
      {showList && (suggestions.length === 0
        ? <p className="text-xs text-[var(--status-warning-fg)]">No matching accounts.</p>
        : position && createPortal(
          <div className={`fixed z-[1000] max-h-64 ${POPOVER_PANEL}`}
            style={{ left: position.left, top: position.top, width: position.width }}>
            <table className="w-full table-fixed border-collapse text-sm">
              <thead className={POPOVER_HEAD}>
                <tr>
                  <th scope="col" className="w-2/5 px-3 py-2 label-th">Company Account Code</th>
                  <th scope="col" className="w-3/5 px-3 py-2 label-th">Company Name</th>
                </tr>
              </thead>
              {/* react-doctor-disable-next-line react-doctor/no-noninteractive-element-to-interactive-role -- WAI-ARIA combobox: focus stays on the input, options are referenced by aria-activedescendant; table rows keep the two-column layout */}
              <tbody id={listId} role="listbox" aria-label={`${label} suggestions`}>
                {suggestions.map((a, i) => (
                  <tr key={a.id} id={`${listId}-${a.id}`} role="option" aria-selected={i === active}
                    onMouseDown={(e) => { e.preventDefault(); choose(a); }}
                    onMouseEnter={() => setActive(i)}
                    className={`interactive cursor-pointer ${POPOVER_DIVIDER} ${popoverOptionClass(i === active)}`}>
                    <td className="break-words px-3 py-2 text-xs">{a.accountCode || '—'}</td>
                    <td className="break-words px-3 py-2 text-xs">{a.companyName || 'Unnamed company'}</td>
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
