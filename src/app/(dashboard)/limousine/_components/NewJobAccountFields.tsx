'use client';

import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDebounced } from '@/hooks/useDebounced';
import type { LimousineSubcon } from '@/lib/limousineSubconRates';
import type { NewJobAccount } from '../_lib/newJob';
import {
  CLEARED_CONTACT_DETAILS, contactName, contactsFor, JOB_DETAIL_FIELDS, searchValuesOf,
  type AccountContact, type AccountMatch, type NewJobAccountInitial, type SearchField,
} from '../_lib/newJobAccountDraft';
import AccountSearchField, { type AccountSearchState } from './AccountSearchField';
import AssignmentPanel from './AssignmentPanel';
import JobDetailField from './JobDetailField';
import { useAccountParts } from './useAccountParts';
import { useAnchoredPopover } from './useAnchoredPopover';
import { useJobContactsPanel } from './useJobContactsPanel';
import { useLinkedSubcon } from './useLinkedSubcon';

export type { NewJobAccountInitial };

interface AccountSearchResponse {
  success: boolean;
  data: AccountMatch[];
}

const BOOKED_BY_FIELDS = JOB_DETAIL_FIELDS.slice(0, 3);
const PASSENGER_FIELDS = JOB_DETAIL_FIELDS.slice(3, 6);
const CLIENT_REF_FIELD = JOB_DETAIL_FIELDS[6];
const SEARCH_FIELDS: readonly [SearchField, string][] = [['account', 'Account number'], ['billing', 'Billing Contact'], ['company', 'Company Name']];

interface NewJobAccountFieldsProps {
  preJobCharges?: ReactNode;
  /** Farm-Out: the subcon price comparison, shown under Farm-Out Details. Picking
   *  a subcon there sets the Sub-Con field. */
  farmOutQuotes?: (pick: (subcon: LimousineSubcon) => void, selectedId: string | null) => ReactNode;
  /** Rendered under PO/Client Ref (job attachments). */
  attachments?: ReactNode;
  /** Start from a saved job (Edit Details) instead of blank. */
  initial?: NewJobAccountInitial;
  /** Every change to the account, contacts and assignment, for Create job — called from the change itself.
   *  The subcon is as picked (a saved one by name until linked — see useLinkedSubcon). */
  onChange?: (draft: NewJobAccount) => void;
}

/** Account number / Billing Contact / Company Name: one search over the accounts. */
function useAccountSearch(activeField: SearchField | null, searchText: string, selectedAccount: AccountMatch | null, sectionRef: RefObject<HTMLElement | null>): AccountSearchState {
  const term = useDebounced(searchText.trim());
  const search = useQuery<AccountSearchResponse>({
    queryKey: ['limousine-new-job-account-search', term],
    queryFn: async () => {
      const response = await fetch(`/api/limousine/accounts?q=${encodeURIComponent(term)}`);
      if (!response.ok) throw new Error('Unable to search accounts');
      return response.json();
    },
    enabled: activeField !== null && term.length >= 2,
  });
  const position = useAnchoredPopover(sectionRef, activeField ? `lj-new-job-${activeField}` : null);
  const billingMatches = activeField === 'billing' && selectedAccount
    ? contactsFor(selectedAccount).filter((contact) =>
      `${contactName(contact)} ${contact.email} ${contact.phone}`.toLocaleLowerCase().includes(searchText.toLocaleLowerCase()))
    : [];
  return {
    showResults: activeField !== null && term.length >= 2 && search.isSuccess && !search.isFetching,
    isError: search.isError,
    error: search.error,
    refetch: search.refetch,
    isFetching: search.isFetching,
    matches: search.data?.data ?? [],
    billingMatches,
    selectedAccount,
    position,
  };
}

export default function NewJobAccountFields({ preJobCharges, farmOutQuotes, attachments, initial, onChange }: NewJobAccountFieldsProps) {
  const { parts, update } = useAccountParts(initial, onChange);
  const [values, setValues] = useState<Record<SearchField, string>>(() => searchValuesOf(initial?.account));
  const [activeField, setActiveField] = useState<SearchField | null>(null);
  const [searchText, setSearchText] = useState('');
  const accountSectionRef = useRef<HTMLElement>(null);
  const linkedSubcon = useLinkedSubcon(parts.subcon);
  const contacts = useJobContactsPanel(parts, update, accountSectionRef);
  const search = useAccountSearch(activeField, searchText, parts.selectedAccount, accountSectionRef);

  /** Another account (or none): its Booked By / Passenger contacts are cleared. */
  function selectAccount(account: AccountMatch | null) {
    contacts.reset();
    update((current) => ({ selectedAccount: account, jobDetails: { ...current.jobDetails, ...CLEARED_CONTACT_DETAILS } }));
  }

  function chooseAccount(account: AccountMatch, preferredContact?: AccountContact) {
    selectAccount(account);
    setValues(searchValuesOf(account, preferredContact));
    setActiveField(null);
    setSearchText('');
  }

  function typeSearch(field: SearchField, value: string) {
    setValues({ account: '', billing: '', company: '', [field]: value });
    selectAccount(null);
    setActiveField(field);
    setSearchText(value);
  }

  const detailField = (def: (typeof JOB_DETAIL_FIELDS)[number]) => (
    <JobDetailField key={def.key} def={def} parts={parts} panel={contacts} onFocusContact={() => setActiveField(null)} />
  );

  return (
    <div className="grid w-[724px] content-start gap-3">
      <section ref={accountSectionRef} aria-labelledby="lj-account-details-heading" className="h-fit rounded-lg border border-[var(--color-warm-border)] p-3">
        <h3 id="lj-account-details-heading" className="mb-2 text-xs font-semibold text-ink">Account</h3>
        <div className="grid w-full grid-cols-[1fr_1fr_1.2fr] gap-3 justify-self-start">
          {SEARCH_FIELDS.map(([field, label]) => (
            <AccountSearchField
              key={field}
              field={field}
              label={label}
              value={values[field]}
              active={activeField === field}
              state={search}
              onType={(value) => typeSearch(field, value)}
              onFocus={() => { contacts.close(); setActiveField(field); setSearchText(values[field]); }}
              onBlur={() => setActiveField((current) => (current === field ? null : current))}
              onChoose={chooseAccount}
            />
          ))}
          <div className="col-span-3 grid grid-cols-1 gap-3 border-t border-[var(--color-warm-border)] pt-3">
            <section aria-labelledby="lj-booked-by-heading" className="grid content-start gap-2">
              <h3 id="lj-booked-by-heading" className="text-xs !text-xs font-semibold text-ink">Booked By Detail</h3>
              <div className="grid grid-cols-3 gap-3">{BOOKED_BY_FIELDS.map(detailField)}</div>
            </section>
            <section aria-labelledby="lj-passenger-heading" className="grid content-start gap-2 border-t border-[var(--color-warm-border)] pt-3">
              <h3 id="lj-passenger-heading" className="text-xs !text-xs font-semibold text-ink">Passenger:</h3>
              <div className="grid grid-cols-3 gap-3">{PASSENGER_FIELDS.map(detailField)}</div>
            </section>
            {detailField(CLIENT_REF_FIELD)}
            {attachments}
          </div>
        </div>
      </section>
      <AssignmentPanel parts={parts} update={update} linkedSubcon={linkedSubcon} farmOutQuotes={farmOutQuotes} />
      {preJobCharges}
    </div>
  );
}
