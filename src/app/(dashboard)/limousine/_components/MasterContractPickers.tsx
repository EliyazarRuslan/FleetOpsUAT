'use client';

import EmptyState from '@/components/ui/EmptyState';
import { QueryFailure } from '@/components/ui/QueryState';
import SkeletonList from '@/components/ui/SkeletonList';
import { creditsRemaining, type AccountMasterRatePeriod } from '@/lib/limousineAccountRates';
import { masterAccountLabel, masterPeriodOptionLabel, parseCreditsInput } from '../_lib/masterContracts';
import type { CustomerAccount } from './CustomerAccountField';
import type { MasterContractSelection } from './useMasterContractSelection';

const SELECT_CLASS = 'dashboard-control mt-1 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1';

/** The open period's Limousine Credits (saved with the Master contract). */
function CreditsField({ period, onChange }: { period: AccountMasterRatePeriod; onChange: (period: AccountMasterRatePeriod) => void }) {
  return (
    <div>
      <label htmlFor="account-master-rate-credits" className="label-th">Limousine Credits</label>
      <input id="account-master-rate-credits" inputMode="numeric" placeholder="0" aria-describedby="account-master-rate-credits-note"
        className="dashboard-control mt-1 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-3 py-2 text-sm tabular-nums text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1"
        value={period.credits == null ? '' : String(period.credits)}
        onChange={(event) => onChange({ ...period, credits: parseCreditsInput(event.target.value) })} />
      <p id="account-master-rate-credits-note" className="mt-1 text-xs text-neutral-500 tabular-nums">
        {period.creditsUsed ?? 0} used · {period.creditsReserved ?? 0} held · {creditsRemaining(period)} left. Saved with the Master contract.
      </p>
    </div>
  );
}

/** Account → Active period → Limousine Credits. */
export default function MasterContractPickers({ accounts, selection }: { accounts: CustomerAccount[]; selection: MasterContractSelection }) {
  const { selectedAccount, selectedPeriodId, periods, editorPeriod } = selection;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div>
        <label htmlFor="account-master-rate-account" className="label-th">Account</label>
        <select id="account-master-rate-account" className={SELECT_CLASS}
          value={selectedAccount?.id ?? ''} onChange={(event) => selection.chooseAccount(event.target.value)}>
          <option value="">Select an account</option>
          {accounts.map((account) => <option key={account.id} value={account.id}>{masterAccountLabel(account)}</option>)}
        </select>
      </div>
      {selectedAccount && (
        <div>
          <label htmlFor="account-master-rate-period" className="label-th">Active period</label>
          <select id="account-master-rate-period" className={SELECT_CLASS}
            value={selectedPeriodId ?? ''} onChange={(event) => selection.choosePeriod(event.target.value)}>
            <option value="">Select a Master contract period</option>
            {(periods.data?.data ?? []).map((period) => (
              <option key={period.id} value={period.id}>{masterPeriodOptionLabel(period)}</option>
            ))}
          </select>
        </div>
      )}
      {selectedAccount && editorPeriod && <CreditsField period={editorPeriod} onChange={selection.setPeriodDraft} />}
    </div>
  );
}

/** Disabled queries can be pending while idle. Only a first fetch needs a skeleton. */
function RateLoadStatus({ query, what, hasData }: {
  query: MasterContractSelection['periods'] | MasterContractSelection['selectedPeriod'];
  what: string;
  hasData: boolean;
}) {
  if (query.isLoading) return <SkeletonList label={what} />;
  if (query.isError) return <QueryFailure bare query={query} what={what} hasData={hasData} />;
  return null;
}

/** Create warning and loading / error lines for the picked account and period. */
export function MasterContractStatus({ selection }: { selection: MasterContractSelection }) {
  const { createNotice, selectedAccount, periods, selectedPeriod, selectedPeriodId } = selection;
  return (
    <>
      {createNotice && <p role="alert" className="text-sm text-[var(--status-warning-fg)]">{createNotice}</p>}
      {selectedAccount && (
        <RateLoadStatus query={periods} what="rate periods" hasData={Boolean(periods.data?.data.length)} />
      )}
      {selectedAccount && !periods.isError && !periods.isLoading && periods.data?.data.length === 0 && (
        <EmptyState bare compact title="No rate periods" description="This account has no contract periods yet." />
      )}
      {selectedAccount && selectedPeriodId && (
        <RateLoadStatus query={selectedPeriod} what="period rates" hasData={Boolean(selection.editorPeriod)} />
      )}
    </>
  );
}
