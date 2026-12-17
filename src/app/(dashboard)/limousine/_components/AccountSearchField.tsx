'use client';

import QueryState from '@/components/ui/QueryState';
import SuggestionPopover, { SuggestionField } from './SuggestionPopover';
import { accountCode, contactName, contactsFor, type AccountContact, type AccountMatch, type SearchField } from '../_lib/newJobAccountDraft';
import { POPOVER_DIVIDER, POPOVER_HEAD, popoverOptionClass } from './popoverStyles';
import type { PopoverPosition } from './useAnchoredPopover';

interface AccountSuggestion {
  account: AccountMatch;
  contact: AccountContact;
  index: number;
}

export interface AccountSearchState {
  /** The search has an answer to show (typed 2+ characters, not fetching). */
  showResults: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
  isFetching: boolean;
  matches: AccountMatch[];
  /** The selected account's contacts matching the Billing Contact text. */
  billingMatches: AccountContact[];
  selectedAccount: AccountMatch | null;
  position: PopoverPosition | null;
}

function suggestionsFor(field: SearchField, state: AccountSearchState): AccountSuggestion[] {
  const { selectedAccount } = state;
  return field === 'billing' && selectedAccount
    ? state.billingMatches.map((contact, index) => ({ account: selectedAccount, contact, index }))
    : state.matches.flatMap((account) => contactsFor(account).map((contact, index) => ({ account, contact, index })));
}

function SuggestionTable({ resultsId, suggestions, onChoose }: {
  resultsId: string; suggestions: AccountSuggestion[]; onChoose: (account: AccountMatch, contact: AccountContact) => void;
}) {
  return (
    <table className="w-full table-fixed border-collapse text-sm">
      <thead className={POPOVER_HEAD}>
        <tr>
          <th scope="col" className="w-1/3 px-3 py-2 label-th">Company Account Code</th>
          <th scope="col" className="w-1/3 px-3 py-2 label-th">Company Name</th>
          <th scope="col" className="w-1/3 px-3 py-2 label-th">Contact Name</th>
        </tr>
      </thead>
      {/* react-doctor-disable-next-line react-doctor/no-noninteractive-element-to-interactive-role -- WAI-ARIA APG listbox pattern on the table body: options are the rows (three aligned columns), focusable with Enter/Space; no native drop-in element */}
      <tbody id={resultsId} role="listbox">
        {suggestions.map(({ account, contact, index }) => (
          <tr
            key={`${account.id}-${contact.email}-${contact.phone}-${index}`}
            role="option"
            aria-selected={false}
            tabIndex={0}
            onMouseDown={(event) => {
              event.preventDefault();
              onChoose(account, contact);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onChoose(account, contact);
              }
            }}
            className={`interactive cursor-pointer ${POPOVER_DIVIDER} ${popoverOptionClass(false)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink`}
          >
            <td className="break-words px-3 py-2 text-xs">{accountCode(account)}</td>
            <td className="break-words px-3 py-2 text-xs">{account.company_name || 'Unnamed company'}</td>
            <td className="break-words px-3 py-2 text-xs">{contactName(contact) || 'Unnamed contact'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AccountSuggestions({ field, state, onChoose }: { field: SearchField; state: AccountSearchState; onChoose: (account: AccountMatch, contact: AccountContact) => void }) {
  if (!state.position || (!state.showResults && !state.isError && !state.isFetching)) return null;
  const suggestions = suggestionsFor(field, state);
  const hasResults = suggestions.length > 0;
  return (
    <SuggestionPopover position={state.position}>
      <QueryState
        bare
        what="accounts"
        query={{
          isPending: state.isFetching && !hasResults,
          isError: state.isError,
          error: state.error,
          refetch: state.refetch,
        }}
        hasData={hasResults}
        isEmpty={!hasResults}
        empty={{
          title: field === 'billing' && state.selectedAccount ? 'No matching billing contacts' : 'No matching accounts',
          description: 'Try another search.',
        }}
      >
        <SuggestionTable resultsId={`lj-account-${field}-options`} suggestions={suggestions} onChoose={onChoose} />
      </QueryState>
    </SuggestionPopover>
  );
}

/** Account number / Billing Contact / Company Name — type, then pick an account (and contact) from the table. */
export default function AccountSearchField({ field, label, value, active, state, onType, onFocus, onBlur, onChoose }: {
  field: SearchField;
  label: string;
  value: string;
  active: boolean;
  state: AccountSearchState;
  onType: (value: string) => void;
  onFocus: () => void;
  onBlur: () => void;
  onChoose: (account: AccountMatch, contact: AccountContact) => void;
}) {
  const id = `lj-new-job-${field}`;
  return (
    <SuggestionField onBlur={onBlur} className={`relative flex flex-col gap-1.5 ${active ? 'z-30' : 'z-0'}`}>
      <label htmlFor={id} className="label-th !text-2xs">{label}</label>
      <input
        id={id}
        role="combobox"
        aria-expanded={active && (state.isFetching || state.matches.length > 0)}
        aria-controls={`lj-account-${field}-options`}
        aria-autocomplete="list"
        autoComplete="off"
        value={value}
        onChange={(event) => onType(event.target.value)}
        onFocus={onFocus}
        className="dashboard-control h-8 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-2 md:!text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1"
      />
      {active && <AccountSuggestions field={field} state={state} onChoose={onChoose} />}
    </SuggestionField>
  );
}
