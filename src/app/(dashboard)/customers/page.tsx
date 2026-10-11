'use client';

import { useState } from 'react';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Input from '@/components/ui/Input';
import ExportButton from '@/components/ui/ExportButton';
import CustomersBody from './_components/CustomersBody';
import { useCustomers } from './_components/useCustomers';
import type { Customer } from './_components/types';

export default function CustomersPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const { customers, pageCount, initialLoad, isError, refetch, totalLabel } = useCustomers(search, page);

  const toggleExpanded = (c: Customer) => {
    const isExpanded = expandedId === c.id;
    setExpandedId(isExpanded ? null : c.id);
    setExpandedCode(isExpanded ? null : c.code);
  };

  return (
    <Page>
      <PageHeader
        title="Customers"
        description="Agreement customers, their vehicles and contract terms"
        actions={<ExportButton items={[{ type: 'customers', label: 'Customers' }]} />}
      />

      <div className="card overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-neutral-100 px-4 py-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <Input
              type="search"
              aria-label="Search customers"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search customer name or code"
            />
          </div>
          <output className="whitespace-nowrap text-sm tabular-nums text-neutral-500 sm:ml-auto" aria-live="polite">{totalLabel}</output>
        </div>

        <CustomersBody
          expansion={{ expandedId, expandedCode, onToggle: toggleExpanded }}
          customers={customers}
          search={search}
          initialLoad={initialLoad}
          isError={isError}
          onRetry={() => refetch()}
          page={page}
          pageCount={pageCount}
          onPage={setPage}
        />
      </div>
    </Page>
  );
}
