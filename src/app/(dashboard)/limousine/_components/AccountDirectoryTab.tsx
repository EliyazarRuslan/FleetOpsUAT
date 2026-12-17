'use client';

import EmptyState from '@/components/ui/EmptyState';
import Input from '@/components/ui/Input';
import type { LimousineAccount } from '../_lib/limousineBookings';
import { withOccurrenceKeys } from '../_lib/occurrenceKeys';
import AccountMxCustomerField from './AccountMxCustomerField';

const personName = (p: LimousineAccount['contacts'][number]) => [p.prefix, p.first_name, p.last_name].filter(Boolean).join(' ');

function AccountDetails({ item }: { item: LimousineAccount }) {
  const contacts = withOccurrenceKeys(item.contacts, (person) => `${person.email}-${person.phone}`);
  return (
    <dl id={`account-details-${item.id}`} className="mt-4 grid gap-x-4 gap-y-3 rounded-lg border border-[var(--color-warm-border)] bg-[var(--color-cream)] p-4 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]">
      <dt className="label-th">Company Name</dt><dd className="break-words text-ink">{item.company_name || '—'}</dd>
      <dt className="label-th">Account Code</dt><dd className="break-words text-ink">{item.account_code || '—'}</dd>
      <dt className="label-th">Maximo customer no.</dt><dd><AccountMxCustomerField accountId={item.id} saved={item.mx_customer ?? null} /></dd>
      <dt className="label-th">Email</dt><dd className="break-words text-ink">{item.email || '—'}</dd>
      <dt className="label-th">Phone</dt><dd className="break-words text-ink">{item.phone || '—'}</dd>
      <dt className="label-th">Street</dt><dd className="break-words text-ink">{item.street || '—'}</dd>
      <dt className="label-th">ZIP</dt><dd className="break-words text-ink">{item.zip || '—'}</dd>
      <dt className="label-th">Contacts</dt>
      <dd className="space-y-1 break-words text-ink">
        {contacts.length ? contacts.map(({ item: person, key }) => (
          <p key={key}>
            {personName(person) || '—'}
            {person.email && <> · {person.email}</>}
            {person.phone && <> · {person.phone}</>}
          </p>
        )) : '—'}
      </dd>
    </dl>
  );
}

function AccountRow({ item, expanded, onToggle }: { item: LimousineAccount; expanded: boolean; onToggle: () => void }) {
  return (
    <div className="px-5 py-4">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink">{item.company_name || '—'}</p>
          <p className="mt-1 text-sm text-neutral-500">
            <span>{item.account_code || 'No account code'}</span>
            <span aria-hidden="true"> · </span>
            <span>{item.phone || 'No phone number'}</span>
          </p>
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={`account-details-${item.id}`}
          onClick={onToggle}
          className="interactive dashboard-touch inline-flex shrink-0 items-center gap-2 rounded-lg border border-[var(--color-warm-border)] px-3 py-2 text-sm font-semibold text-ink hover:border-[var(--color-primary)]"
        >
          {expanded ? 'Hide details' : 'Details'}
          <svg className={`size-4 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </div>
      {expanded && <AccountDetails item={item} />}
    </div>
  );
}

function AccountList({ accounts, loading, error, filter, expandedId, onExpand }: {
  accounts: LimousineAccount[] | undefined; loading: boolean; error: boolean; filter: string;
  expandedId: string | null; onExpand: (id: string | null) => void;
}) {
  if (loading) return <p className="px-5 py-8 text-sm text-neutral-500">Loading accounts...</p>;
  if (error) return <EmptyState bare tone="error" title="Could not load accounts" description="The accounts service is unavailable." />;
  const query = filter.trim().toLocaleLowerCase();
  const visible = (accounts ?? []).filter((item) => item.company_name.toLocaleLowerCase().includes(query));
  if (!visible.length) {
    return accounts?.length
      ? <EmptyState bare title="No matching accounts" description="Try a different company name." />
      : <EmptyState bare title="No existing accounts" description="Synced account records will appear here." />;
  }
  return (
    <div className="divide-y divide-neutral-100">
      {visible.map((item) => {
        const expanded = expandedId === item.id;
        return <AccountRow key={item.id} item={item} expanded={expanded} onToggle={() => onExpand(expanded ? null : item.id)} />;
      })}
    </div>
  );
}

/** Accounts → Account Directory: every synced account, filtered by company name, details on demand. */
export default function AccountDirectoryTab(props: {
  accounts: LimousineAccount[] | undefined;
  loading: boolean;
  error: boolean;
  filter: string;
  onFilter: (value: string) => void;
  expandedId: string | null;
  onExpand: (id: string | null) => void;
}) {
  return (
    <section role="tabpanel" aria-labelledby="existing-accounts-heading">
      <div className="card overflow-hidden p-0">
        <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
          <p className="label-th">Account directory</p>
          <h2 id="existing-accounts-heading" className="mt-1 text-lg font-semibold text-ink">Accounts</h2>
          <div className="mt-4 max-w-md">
            <Input id="account-name-filter" label="Filter by company name" value={props.filter} onChange={(event) => props.onFilter(event.target.value)} placeholder="Type a company name" />
          </div>
        </div>
        <AccountList {...props} />
      </div>
    </section>
  );
}
