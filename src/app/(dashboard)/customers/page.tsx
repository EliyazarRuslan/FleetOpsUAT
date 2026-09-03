'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import EmptyState from '@/components/ui/EmptyState';
import PageHeader from '@/components/ui/PageHeader';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import ExportButton from '@/components/ui/ExportButton';
import CustomerCardList from './_components/CustomerCardList';
import CustomersPager from './_components/CustomersPager';
import CustomersSkeleton from './_components/CustomersSkeleton';
import CustomersTable from './_components/CustomersTable';
import type { Customer, CustomersMeta } from './_components/types';

interface CustomersResponse {
  success: boolean;
  data: Customer[];
  meta: CustomersMeta;
}

const EMPTY_META: CustomersMeta = { total: 0, page: 1, limit: 100, totalPages: 0 };

export default function CustomersPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const limit = 100;

  const { data, isLoading, isError, refetch } = useQuery<CustomersResponse>({
    queryKey: ['customers', search, page],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search) params.set('q', search);
      const res = await fetch(`/api/customers?${params}`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  const customers = data?.data ?? [];
  const meta = data?.meta ?? EMPTY_META;
  // While loading with no prior data, the count is indeterminate — show em-dash
  // rather than a hardcoded 0. Once data settles, render the real total
  // (which may legitimately be 0).
  const initialLoad = isLoading && !data;
  const totalLabel = initialLoad ? '—' : meta.total.toLocaleString();

  const toggleExpanded = (c: Customer) => {
    const isExpanded = expandedId === c.id;
    setExpandedId(isExpanded ? null : c.id);
    setExpandedCode(isExpanded ? null : c.code);
  };

  const expansion = { expandedId, expandedCode, onToggle: toggleExpanded };

  return (
    <div className="space-y-3 animate-fade-in">
      <PageHeader
        eyebrow="Customers"
        title="Customer directory"
        description={`${totalLabel} customers`}
        actions={<ExportButton items={[{ type: 'customers', label: 'Customers' }]} />}
      />

      <div className="card overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-neutral-100 px-4 py-3 sm:flex-row sm:items-center">
          <div className="flex-1 min-w-0">
            <Input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search customer name or code..."
            />
          </div>
          <span className="text-xs text-neutral-400 whitespace-nowrap sm:ml-auto">{totalLabel} customers</span>
        </div>

        {isError ? (
          <EmptyState
            bare
            tone="error"
            title="Couldn't load customers"
            description="The customers service returned an error. Check your connection and try again."
            action={<Button variant="secondary" onClick={() => refetch()}>Retry</Button>}
          />
        ) : initialLoad ? (
          <CustomersSkeleton />
        ) : customers.length === 0 ? (
          <EmptyState
            bare
            title="No customers match your filters"
            description={search ? 'Try clearing the search or using a shorter query.' : 'No customers are registered yet.'}
          />
        ) : (
          <>
            <CustomerCardList customers={customers} {...expansion} />
            <CustomersTable customers={customers} {...expansion} />
            <CustomersPager page={page} limit={limit} meta={meta} onPage={setPage} />
          </>
        )}
      </div>
    </div>
  );
}
