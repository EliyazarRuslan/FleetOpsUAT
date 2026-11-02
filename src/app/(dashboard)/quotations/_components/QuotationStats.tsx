'use client';

import StatCard from '@/components/ui/StatCard';
import { formatCurrency } from '@/lib/utils';

export interface QuotationStatsValues {
  total: number;
  pending: number;
  approved: number;
  totalValue: number;
}

export default function QuotationStats({ stats }: { stats: QuotationStatsValues }) {
  return (
    <div className="signature-stats grid grid-cols-2 md:grid-cols-4 gap-4">
      <StatCard title="Total" value={stats.total} icon="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" color="blue" />
      <StatCard title="Pending Approval" value={stats.pending} icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" color="yellow" />
      <StatCard title="Approved" value={stats.approved} icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" color="green" />
      <StatCard title="Total Value" value={formatCurrency(stats.totalValue)} icon="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" color="orange" />
    </div>
  );
}
