import type { Quotation } from './types';

/** Display-only legacy status handling; approval eligibility stays server-aligned. */
export function quotationSummary(rows: Pick<Quotation, 'status' | 'total_amount'>[]) {
  return rows.reduce((stats, row) => {
    const status = row.status.trim().toLowerCase();
    stats.total += 1;
    if (['draft', 'sent', 'pending'].includes(status)) stats.pending += 1;
    if (status === 'approved') stats.approved += 1;
    stats.totalValue += Number(row.total_amount) || 0;
    return stats;
  }, { total: 0, pending: 0, approved: 0, totalValue: 0 });
}
