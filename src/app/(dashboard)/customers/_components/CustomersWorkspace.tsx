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

/** `?code=` from the top-bar search: a customer code, bounded like the search box. */
function readCodeParam(raw: string | null): string | null {
  const code = (raw ?? '').trim().slice(0, 64);
  return code || null;
}

/** Search text and page from the query string (?q=&page=); a `?code=` deep link seeds the search. */
function useCustomersUrl(code: string | null) {
  const { params, setParams } = useUrlState();
  const [page, setPage] = usePageParam();
  const search = useSearchQuery({
    initial: code ?? params.get('q') ?? '',
    onCommit: (q) => setParams({ q, page: null }),
  });
  return { search, page, setPage };
}

export default function CustomersWorkspace() {
  const { params } = useUrlState();
  const code = readCodeParam(params.get('code'));
  // A new ?code= (same-route navigation from the search) reseeds from scratch.
  return <CustomersWorkspaceInner key={code ?? ''} code={code} />;
}

function CustomersWorkspaceInner({ code }: { code: string | null }) {
  const { search, page, setPage } = useCustomersUrl(code);
  const [expanded, setExpanded] = useState<Pick<Customer, 'id' | 'code'> | null>(null);
  const result = useCustomers(search.query, page);
  // Deep link: expand the customer whose code matches exactly once its page lands.
  const [pendingCode, setPendingCode] = useState(code);
  if (pendingCode && !result.initialLoad) {
    setPendingCode(null);
    const wanted = pendingCode.toUpperCase();
    const match = result.customers.find((c) => c.code?.trim().toUpperCase() === wanted);
    if (match) setExpanded({ id: match.id, code: match.code });
  }

  const toggleExpanded = (c: Customer) => setExpanded((cur) => (cur?.id === c.id ? null : { id: c.id, code: c.code }));

  return (
    <Page>
      <PageHeader
        title="Customers"
        description="Agreement customers, their vehicles and contract terms"
        actions={(
          <ExportButton
            items={[{ type: 'customers', label: 'Customers' }]}
            rowCount={result.initialLoad ? undefined : result.allCount}
            loadedCount={result.customers.length}
            totalCount={result.total}
          />
        )}
      />

      <div className="card overflow-hidden">
        <div data-toolbar className="flex flex-col items-stretch gap-2 border-b border-neutral-100 px-4 py-3 sm:flex-row sm:items-center">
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
