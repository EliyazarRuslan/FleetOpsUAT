'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { useDebounced } from '@/hooks/useDebounced';

export interface CustomerAccount {
  id: string;
  prefix: string;
  first_name: string;
  last_name: string;
  company_name: string;
  account_email: string;
}

interface CustomerAccountFieldProps {
  text: string;
  onTextChange: (text: string) => void;
  selected: CustomerAccount | null;
  onSelect: (account: CustomerAccount | null) => void;
  /** "Yes" on the not-in-record prompt — hand the typed company to Add new Account. */
  onCreateAccount: (companyName: string) => void;
}

export function accountDisplayName(a: Pick<CustomerAccount, 'first_name' | 'last_name' | 'company_name'>): string {
  const person = `${a.first_name} ${a.last_name}`.trim();
  return a.company_name ? `${person} (${a.company_name})` : person;
}

/** New Job customer — must resolve to an existing limousine account. */
export default function CustomerAccountField({ text, onTextChange, selected, onSelect, onCreateAccount }: CustomerAccountFieldProps) {
  const [open, setOpen] = useState(false);
  const [touched, setTouched] = useState(false);
  const [promptDismissed, setPromptDismissed] = useState(false);
  const term = useDebounced(text.trim());

  const search = useQuery<{ success: boolean; data: CustomerAccount[] }>({
    queryKey: ['limousine-customer-search', term],
    queryFn: async () => {
      const response = await fetch(`/api/limousine/accounts?q=${encodeURIComponent(term)}`);
      if (!response.ok) throw new Error('Unable to search accounts');
      return response.json();
    },
    enabled: term.length >= 2 && !selected,
  });

  const matches = search.data?.data ?? [];
  const settled = term === text.trim() && search.isSuccess && !search.isFetching;
  const notInRecord = !selected && touched && !promptDismissed && term.length >= 2 && settled && matches.length === 0;
  const unpicked = !selected && touched && settled && matches.length > 0 && !open;

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor="lj-customer" className="label-th">
        Company name
        <span className="ml-1 text-[var(--color-danger)]">*</span>
      </label>
      <input
        id="lj-customer"
        role="combobox"
        aria-expanded={open && matches.length > 0}
        aria-controls="lj-customer-options"
        aria-autocomplete="list"
        autoComplete="off"
        required
        value={text}
        onChange={(e) => {
          onTextChange(e.target.value);
          if (selected) onSelect(null);
          setPromptDismissed(false);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => { setOpen(false); setTouched(true); }}
        placeholder="Existing company name will appear, else you will be prompted to create if not in system."
        className="dashboard-control h-9 w-full rounded-lg border border-neutral-200 bg-white px-3 text-sm text-neutral-900 placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
      />

      {open && !selected && matches.length > 0 && (
        <ul id="lj-customer-options" role="listbox" className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-[var(--color-warm-border)] bg-white shadow-lg">
          {matches.map((a) => (
            <li key={a.id} role="option" aria-selected={false}>
              <button
                type="button"
                // mousedown, not click — fires before the input's blur closes the list.
                onMouseDown={(e) => { e.preventDefault(); onSelect(a); onTextChange(a.company_name); setOpen(false); }}
                className="interactive block w-full px-3 py-2 text-left hover:bg-amber-50"
              >
                <span className="block text-sm font-semibold text-charcoal">{a.company_name}</span>
                <span className="block text-xs text-neutral-500">{a.prefix} {a.first_name} {a.last_name} · {a.account_email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected && <p className="text-xs text-[var(--color-success)]">Linked to account · {selected.account_email}</p>}
      {unpicked && <p className="text-xs text-[var(--color-warning)]">Select a customer from the list.</p>}
      {search.isError && <p className="text-xs text-[var(--color-danger)]">Could not search accounts.</p>}

      {notInRecord && (
        <div role="alertdialog" aria-labelledby="lj-customer-missing" className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p id="lj-customer-missing" className="text-sm font-semibold text-charcoal">Customer is not in record.</p>
          <p className="mt-0.5 text-sm text-neutral-700">Create new account for &ldquo;{text.trim()}&rdquo;?</p>
          <div className="mt-2 flex gap-2">
            <Button type="button" size="sm" onClick={() => onCreateAccount(text.trim())}>Yes</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setPromptDismissed(true)}>No</Button>
          </div>
        </div>
      )}
    </div>
  );
}
