'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import SettingsSection from '@/components/settings/SettingsSection';
import { toast } from '@/components/ui/Toast';
import type { RateRow } from '@/lib/damageBilling/engineTypes';
import { damageBillingEnabledInBrowserBundle } from '@/lib/damageBilling/flag';
import { formatGstPercent, groupRatesByCategory } from '@/lib/damageBilling/rateCard';
import DamageRateTable from './DamageRateTable';
import { ErrorBanner, TableRowSkeleton } from './skeletons';

const QUERY_KEY = ['settings', 'damage-rates'] as const;

interface RateCard {
  rates: RateRow[];
  gstRate: number;
  /** Pricing a "price needed" line above this needs a manager (read-only here; set in SQL). */
  priceNeededManagerThreshold: number;
}

const sgd = (n: number): string => `S$${n.toLocaleString('en-SG', { maximumFractionDigits: 2 })}`;

interface RatePatch {
  rate: number | null;
  active: boolean;
}

type Body<T> = { success?: boolean; data?: T; error?: string };

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const failed = (await res.json().catch(() => ({}))) as Body<T>;
    throw new Error(failed.error ?? 'The rate card is unavailable');
  }
  const body = (await res.json().catch(() => ({}))) as Body<T>;
  if (!body.success || body.data === undefined) throw new Error(body.error ?? 'The rate card is unavailable');
  return body.data;
}

/** Settings → Damage rate card (spec 2026-10-26 §2). Hidden while the flag is off. */
export default function DamageRatesSection() {
  if (!damageBillingEnabledInBrowserBundle()) return null;
  return <DamageRatesPane />;
}

function DamageRatesPane() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: () => call<RateCard>('/api/settings/damage-rates') });
  const save = useMutation({
    mutationFn: ({ code, patch }: { code: string; patch: RatePatch }) =>
      call<RateRow>(`/api/settings/damage-rates/${encodeURIComponent(code)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData<RateCard>(QUERY_KEY, (card) =>
        card && { ...card, rates: card.rates.map((r) => (r.code === updated.code ? updated : r)) });
      toast.success(`${updated.label} saved`);
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not save the rate'),
  });

  const gst = query.data ? formatGstPercent(query.data.gstRate) : '…';
  const threshold = query.data ? sgd(query.data.priceNeededManagerThreshold) : '…';

  return (
    <SettingsSection
      eyebrow="Billing"
      title="Damage rate card"
      description={<>Rates used to price close-rental damage settlements. Prices are before GST; settlements add GST at {gst}. A blank rate shows as &ldquo;Price needed&rdquo; until it is filled in. Pricing a &ldquo;Price needed&rdquo; line above {threshold} needs a manager.</>}
    >
      {query.isError && <ErrorBanner message={query.error instanceof Error ? query.error.message : 'Failed to load'} onRetry={() => query.refetch()} />}
      {query.isLoading && (
        <div className="rounded-lg border border-[var(--color-warm-border)] bg-surface-raised" aria-busy="true" aria-label="Loading rate card">
          {Array.from({ length: 6 }).map((_, i) => <TableRowSkeleton key={i} cols={5} />)}
        </div>
      )}
      {query.data && (
        <div className="space-y-4">
          {groupRatesByCategory(query.data.rates).map((group) => (
            <DamageRateTable
              key={group.category}
              group={group}
              pending={save.isPending}
              onSave={(row, patch) => save.mutate({ code: row.code, patch })}
            />
          ))}
        </div>
      )}
    </SettingsSection>
  );
}
