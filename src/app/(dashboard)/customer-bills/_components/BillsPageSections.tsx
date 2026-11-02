'use client';

import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import StatCard from '@/components/ui/StatCard';

/* ------------------------------------------------------------------ *
 * Status pipeline — Draft → Submitted → Approved → Billed → Paid
 * ------------------------------------------------------------------ */

export interface BillStats {
  DRAFT: number;
  SUBMITTED: number;
  APPROVED: number;
  BILLED: number;
  PAID: number;
}

export function BillStatCards({ stats }: { stats: BillStats }) {
  return (
    <div className="signature-stats grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
      <StatCard
        title="Draft"
        value={stats.DRAFT}
        icon="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
        color="blue"
        tone="info"
      />
      <StatCard
        title="Submitted"
        value={stats.SUBMITTED}
        icon="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
        color="yellow"
        tone="warning"
      />
      <StatCard
        title="Approved"
        value={stats.APPROVED}
        icon="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
        color="green"
        tone="ready"
      />
      <StatCard
        title="Billed"
        value={stats.BILLED}
        icon="M3 8l7.89 5.26a2 2 0 002.22 0L21 8m-9 13H5a2 2 0 01-2-2V5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2z"
        color="orange"
        tone="info"
      />
      <StatCard
        title="Paid"
        value={stats.PAID}
        icon="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
        color="green"
        tone="ready"
      />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Filter bar
 * ------------------------------------------------------------------ */

export function BillFilterBar({
  status,
  customerCode,
  from,
  to,
  statusOptions,
  hasFilters,
  onStatus,
  onCustomerCode,
  onFrom,
  onTo,
  onClear,
}: {
  status: string;
  customerCode: string;
  from: string;
  to: string;
  statusOptions: { label: string; value: string }[];
  hasFilters: boolean;
  onStatus: (v: string) => void;
  onCustomerCode: (v: string) => void;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2 items-end">
      <Select
        value={status}
        onChange={(e) => onStatus(e.target.value)}
        options={statusOptions}
        className="w-44"
        aria-label="Filter by status"
      />
      <Input
        value={customerCode}
        onChange={(e) => onCustomerCode(e.target.value)}
        placeholder="Customer code…"
        className="w-44"
        aria-label="Filter by customer code"
      />
      <Input
        type="date"
        value={from}
        onChange={(e) => onFrom(e.target.value)}
        className="w-40"
        aria-label="From date"
      />
      <Input
        type="date"
        value={to}
        onChange={(e) => onTo(e.target.value)}
        className="w-40"
        aria-label="To date"
      />
      {hasFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onClear}
        >
          Clear filters
        </Button>
      )}
    </div>
  );
}
