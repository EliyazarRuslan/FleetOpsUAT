'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { useDebounced } from '@/hooks/useDebounced';
import { MX_CUSTOMER_RE } from '@/lib/limoInvoice/types';
import { saveAccountMxCustomer } from '../_lib/mxInvoices';

interface CustomerHit { code: string; name: string }

/** Customers FleetOps already knows (name or number), as suggestions while typing. */
async function searchCustomers(text: string): Promise<CustomerHit[]> {
  const response = await fetch(`/api/customers?${new URLSearchParams({ q: text, limit: '10' })}`);
  // No access to Customers (or it is down) → no suggestions; typing still works.
  if (!response.ok) return [];
  const body = (await response.json().catch(() => null)) as { data?: { code?: unknown; name?: unknown }[] } | null;
  return (body?.data ?? []).flatMap((c) => (typeof c.code === 'string' && c.code ? [{ code: c.code, name: typeof c.name === 'string' ? c.name : '' }] : []));
}

/** Suggestions for what is being typed (nothing until two characters are in). */
function useCustomerHits(draft: string | null): CustomerHit[] {
  const search = useDebounced(draft?.trim() ?? '');
  const hits = useQuery({ queryKey: ['limousine-mx-customer-search', search], queryFn: () => searchCustomers(search), enabled: search.length >= 2, staleTime: 60_000 });
  return hits.data ?? [];
}

/** The line under the field: a save error, the typed customer's name, or what the number is for. */
function helpText(saveError: string | null, matchName: string | undefined, hasNumber: boolean): string {
  if (saveError) return saveError;
  if (matchName) return matchName;
  return hasNumber ? 'Jobs of this account are invoiced to this Maximo customer.' : 'Needed before a job of this account can be invoiced.';
}

/** Accounts → an account's details: the Maximo customer number its jobs are
 *  invoiced to. Typed in; known customers are suggested by name or number. */
export default function AccountMxCustomerField({ accountId, saved }: { accountId: string; saved: string | null }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? saved ?? '';
  const typed = value.trim().toUpperCase();
  const hits = useCustomerHits(draft);
  const save = useMutation({
    mutationFn: () => saveAccountMxCustomer(accountId, typed),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['limousine-accounts'] });
      setDraft(null);
    },
  });

  const inputId = `account-mx-customer-${accountId}`;
  const listId = `${inputId}-options`;
  const invalid = typed !== '' && !MX_CUSTOMER_RE.test(typed);
  const dirty = typed !== (saved ?? '');
  const match = hits.find((hit) => hit.code.toUpperCase() === typed);
  const saveError = save.isError ? save.error.message : null;
  return (
    // react-doctor-disable-next-line react-doctor/no-prevent-default -- client-only form using TanStack Query mutation, no SSR submission; onSubmit keeps Enter-to-submit semantics
    <form className="flex flex-wrap items-start gap-2" onSubmit={(e) => { e.preventDefault(); if (dirty && !invalid) save.mutate(); }}>
      <div className="w-56">
        <Input id={inputId} aria-label="Maximo customer number" list={listId} inputSize="sm" autoComplete="off" spellCheck={false}
          value={value} placeholder="e.g. C00000430" maxLength={30}
          onChange={(event) => { setDraft(event.target.value); save.reset(); }}
          error={invalid ? 'Letters, digits, - _ ~ only (3 to 30)' : undefined} />
        <datalist id={listId}>
          {hits.map((hit) => <option key={hit.code} value={hit.code}>{hit.name}</option>)}
        </datalist>
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={!dirty || invalid || save.isPending}>{save.isPending ? 'Saving...' : 'Save'}</Button>
      <p role="status" className={`w-full text-xs ${saveError ? 'text-[var(--status-danger-fg)]' : 'text-neutral-500'}`}>
        {helpText(saveError, match?.name, Boolean(saved) || dirty)}
      </p>
    </form>
  );
}
