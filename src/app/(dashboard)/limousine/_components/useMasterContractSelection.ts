'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccountMasterRatePeriod } from '@/lib/limousineAccountRates';
import { ENDING_CONTRACTS_QUERY_KEY } from '../_lib/queryKeys';
import type { CustomerAccount } from './CustomerAccountField';

interface AccountListResponse { success: boolean; data: CustomerAccount[] }
export type AccountMasterRateSummary = Pick<AccountMasterRatePeriod, 'id' | 'effectiveFrom' | 'effectiveTo' | 'updatedAt'>;
interface PeriodListResponse { success: boolean; data: AccountMasterRateSummary[] }
interface PeriodDetailsResponse { success: boolean; data: AccountMasterRatePeriod }

async function readJson<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => ({})) as { success?: boolean; error?: string };
  if (!response.ok || result.success !== true) throw new Error(result.error ?? 'Request failed');
  return result as T;
}

const accountUrl = (accountId: string) => `/api/limousine/accounts/${encodeURIComponent(accountId)}/master-rates`;

/** Master Contracts: the accounts with contracts, the picked account and period,
 *  that period's rates and the unsaved edits to them. */
export function useMasterContractSelection() {
  const queryClient = useQueryClient();
  const [selectedAccount, setSelectedAccount] = useState<CustomerAccount | null>(null);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string | null>(null);
  const [periodDraft, setPeriodDraft] = useState<AccountMasterRatePeriod | null>(null);
  const [createNotice, setCreateNotice] = useState<string | null>(null);
  const accountId = selectedAccount?.id ?? '';

  const accounts = useQuery<AccountListResponse>({
    queryKey: ['limousine-accounts', 'master-rates'],
    queryFn: async () => readJson(await fetch('/api/limousine/accounts?withMasterRates=true')),
  });
  const periods = useQuery<PeriodListResponse>({
    queryKey: ['limousine-account-master-rates', selectedAccount?.id],
    queryFn: async () => readJson(await fetch(accountUrl(accountId))),
    enabled: Boolean(selectedAccount),
  });
  const selectedPeriod = useQuery<PeriodDetailsResponse>({
    queryKey: ['limousine-account-master-rate-period', selectedAccount?.id, selectedPeriodId],
    queryFn: async () => readJson(await fetch(`${accountUrl(accountId)}/${encodeURIComponent(selectedPeriodId ?? '')}`)),
    enabled: Boolean(selectedAccount && selectedPeriodId),
  });

  function chooseAccount(id: string) {
    setSelectedAccount(accounts.data?.data.find((account) => account.id === id) ?? null);
    setSelectedPeriodId(null);
    setPeriodDraft(null);
    setCreateNotice(null);
  }

  function choosePeriod(periodId: string) {
    setSelectedPeriodId(periodId);
    setPeriodDraft(null);
    setCreateNotice(null);
  }

  function onContractCreated(account: CustomerAccount, periodId: string, uploadWarning: string | null) {
    setSelectedAccount(account);
    setSelectedPeriodId(periodId);
    setPeriodDraft(null);
    setCreateNotice(uploadWarning);
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ['limousine-accounts', 'master-rates'] }),
      queryClient.invalidateQueries({ queryKey: ['limousine-account-master-rates', account.id] }),
      queryClient.invalidateQueries({ queryKey: ENDING_CONTRACTS_QUERY_KEY }),
    ]).catch((error: unknown) => console.error('[account master rates] refresh failed:', error));
  }

  return {
    accounts, periods, selectedPeriod, selectedAccount, selectedPeriodId, createNotice,
    editorPeriod: periodDraft ?? selectedPeriod.data?.data,
    setPeriodDraft, chooseAccount, choosePeriod, onContractCreated,
  };
}

export type MasterContractSelection = ReturnType<typeof useMasterContractSelection>;
