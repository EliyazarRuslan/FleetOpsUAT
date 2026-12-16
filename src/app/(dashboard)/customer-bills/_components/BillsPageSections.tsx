'use client';

import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import StatStrip from '@/components/ui/stat/StatStrip';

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
    <StatStrip
      items={[
        { label: 'Draft', value: stats.DRAFT },
        { label: 'Submitted', value: stats.SUBMITTED, tone: 'warning' },
        { label: 'Approved', value: stats.APPROVED, tone: 'success' },
        { label: 'Billed', value: stats.BILLED, tone: 'info' },
        { label: 'Paid', value: stats.PAID, tone: 'success' },
      ]}
    />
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
    <div data-toolbar className="flex flex-wrap gap-2 items-end">
      <Select
        facet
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
