import type { CustomerChargeDto } from '@/lib/mobile/types';

export type ChargeFilter = 'open' | 'settled' | 'all';

/** Charges that still need an action: draft (send), sent (paid/waive/dispute), disputed (resend/waive). */
const OPEN = new Set(['DRAFT', 'SENT', 'DISPUTED']);
const SETTLED = new Set(['PAID', 'WAIVED']);

const LABEL: Record<ChargeFilter, string> = { open: 'To action', settled: 'Settled', all: 'All' };

export const CHARGE_FILTERS: readonly ChargeFilter[] = ['open', 'settled', 'all'];

export function filterCharges(charges: readonly CustomerChargeDto[], filter: ChargeFilter): CustomerChargeDto[] {
  if (filter === 'all') return [...charges];
  const set = filter === 'open' ? OPEN : SETTLED;
  return charges.filter((c) => set.has(c.status.toUpperCase()));
}

export function chargeFilterOptions(charges: readonly CustomerChargeDto[] | undefined) {
  return CHARGE_FILTERS.map((value) => ({
    value,
    label: charges ? `${LABEL[value]} · ${filterCharges(charges, value).length}` : LABEL[value],
  }));
}

export const CHARGE_EMPTY: Record<ChargeFilter, { title: string; description: string }> = {
  open: { title: 'Nothing to action', description: 'No draft, sent or disputed charges right now.' },
  settled: { title: 'No settled charges', description: 'Paid and waived charges appear here.' },
  all: { title: 'No customer charges yet', description: 'Charges raised for your jobs appear here.' },
};
