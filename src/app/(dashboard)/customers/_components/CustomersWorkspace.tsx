'use client';

import { useState } from 'react';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import SearchInput from '@/components/ui/SearchInput';
import ExportButton from '@/components/ui/ExportButton';
import { usePageParam, useUrlState } from '@/hooks/useUrlState';
import { useSearchQuery } from '@/hooks/useSearchQuery';
import CustomersBody from './CustomersBody';
import { useCustomers } from './useCustomers';
import type { Customer } from './types';

/** Search text and page from the query string (?q=&page=). */
function useCustomersUrl() {
  const { params, setParams } = useUrlState();
  const [page, setPage] = usePageParam();
  const search = useSearchQuery({
    initial: params.get('q') ?? '',
    onCommit: (q) => setParams({ q, page: null }),
  });
  return { search, page, setPage };
}

export default function CustomersWorkspace() {
  const { search, page, setPage } = useCustomersUrl();
  const [expanded, setExpanded] = useState<Pick<Customer, 'id' | 'code'> | null>(null);
  const result = useCustomers(search.query, page);

  const toggleExpanded = (c: Customer) => setExpanded((cur) => (cur?.id === c.id ? null : { id: c.id, code: c.code }));

  return (
    <Page>
      <PageHeader
        title="Customers"
        description="Agreement customers, their vehicles and contract terms"
        actions={<ExportButton items={[{ type: 'customers', label: 'Customers' }]} rowCount={result.initialLoad ? undefined : result.allCount} />}
      />

      <div className="card overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-neutral-100 px-4 py-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <SearchInput
              type="search"
              inputSize="md"
              aria-label="Search customers"
              value={search.input}
              onChange={(e) => search.onChange(e.target.value)}
              onClear={search.clear}
              placeholder="Search customer name, code or plate"
            />
          </div>
          <output className="whitespace-nowrap text-sm tabular-nums text-neutral-500 sm:ml-auto" aria-live="polite">{result.totalLabel}</output>
        </div>

        <CustomersBody
          expansion={{ expandedId: expanded?.id ?? null, expandedCode: expanded?.code ?? null, onToggle: toggleExpanded }}
          result={result}
          search={search}
          page={page}
          onPage={setPage}
        />
      </div>
    </Page>
  );
}
