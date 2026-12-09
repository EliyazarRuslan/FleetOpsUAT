'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDebounced } from '@/hooks/useDebounced';

export interface CustomerAccount {
  id: string;
  account_code?: string | null;
  prefix: string;
  first_name: string;
  last_name: string;
  company_name: string;
  account_email: string;
  cellular_phone?: string;
  address?: string;
  postal_code?: string;
  persons_in_charge?: { prefix: string; first_name: string; last_name: string; email: string; phone: string }[];
}

interface CustomerAccountFieldProps {
  text: string;
  onTextChange: (text: string) => void;
  selected: CustomerAccount | null;
  onSelect: (account: CustomerAccount | null) => void;
  showSelectedAccountDetails?: boolean;
}

export function accountDisplayName(a: Pick<CustomerAccount, 'first_name' | 'last_name' | 'company_name'> & Partial<Pick<CustomerAccount, 'account_code'>>): string {
  if (a.account_code || a.company_name) return a.account_code || a.company_name;
  const person = `${a.first_name} ${a.last_name}`.trim();
  return person;
}

function peopleForAccount(account: CustomerAccount) {
  return account.persons_in_charge?.length
    ? account.persons_in_charge
    : [{ prefix: account.prefix, first_name: account.first_name, last_name: account.last_name, email: account.account_email, phone: '' }];
}

/** New Job customer — must resolve to an existing limousine account. */
export default function CustomerAccountField({
  text, onTextChange, selected, onSelect, showSelectedAccountDetails = true,
}: CustomerAccountFieldProps) {
  const [open, setOpen] = useState(false);
  const [touched, setTouched] = useState(false);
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
  const notInRecord = !selected && touched && term.length >= 2 && settled && matches.length === 0;
  const unpicked = !selected && touched && settled && matches.length > 0 && !open;

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor="lj-customer" className="label-th">
        Account Code
        <span className="ml-1 text-[var(--status-danger-fg)]">*</span>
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
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => { setOpen(false); setTouched(true); }}
        placeholder="Search account code or contact"
        className="dashboard-control h-10 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 text-sm text-ink placeholder:text-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1"
      />

      {open && !selected && matches.length > 0 && (
        <ul id="lj-customer-options" role="listbox" className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-md border border-[var(--color-warm-border)] bg-surface-overlay shadow-[var(--shadow-overlay)]">
          {matches.map((a) => (
            <li key={a.id} role="option" aria-selected={false}>
              <button
                type="button"
                // mousedown, not click — fires before the input's blur closes the list.
                onMouseDown={(e) => { e.preventDefault(); onSelect(a); onTextChange(accountDisplayName(a)); setOpen(false); }}
                className="interactive block w-full px-3 py-2 text-left hover:bg-[var(--color-muted-bg)]"
              >
                <span className="mb-1 block text-sm font-semibold text-ink">{accountDisplayName(a)}</span>
                <span className="block space-y-1 text-xs text-neutral-600">
                  {peopleForAccount(a).map((person, index) => (
                    <span key={`${person.email}-${index}`} className="block">
                      {[person.prefix, person.first_name, person.last_name].filter(Boolean).join(' ')}
                      {person.email && <> · {person.email}</>}
                    </span>
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected && showSelectedAccountDetails && (
        <div className="mt-1 space-y-1 text-xs text-[var(--status-success-fg)]">
          <p className="font-semibold">Existing account</p>
          {peopleForAccount(selected).map((person, index) => (
            <p key={`${person.email}-${index}`}>
              {[person.prefix, person.first_name, person.last_name].filter(Boolean).join(' ')}
              {person.email && <> · {person.email}</>}
            </p>
          ))}
        </div>
      )}
      {unpicked && <p className="text-xs text-[var(--status-warning-fg)]">Select a customer from the list.</p>}
      {search.isError && <p className="text-xs text-[var(--status-danger-fg)]">Could not search accounts.</p>}

      {notInRecord && (
        <div role="status" className="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3">
          <p id="lj-customer-missing" className="text-sm font-semibold text-ink">Account not found.</p>
          <p className="mt-0.5 text-sm text-neutral-700">Accounts are read-only. Check the code or contact an administrator to sync it from the upstream source.</p>
        </div>
      )}
    </div>
  );
}
