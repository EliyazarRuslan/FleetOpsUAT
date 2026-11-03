'use client';

import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import Pagination from '@/components/ui/Pagination';
import SearchNoMatches from '@/components/ui/SearchNoMatches';
import CustomerCardList from './CustomerCardList';
import CustomersSkeleton from './CustomersSkeleton';
import CustomersTable from './CustomersTable';
import type { CustomersResult } from './useCustomers';
import type { CustomerExpansion } from './types';

interface CustomersBodyProps {
  expansion: CustomerExpansion;
  result: CustomersResult;
  search: { input: string; query: string; clear: () => void };
  page: number;
  onPage: (page: number) => void;
}

/** Error / loading / empty / list states under the directory toolbar. */
export default function CustomersBody({ expansion, result, search, page, onPage }: CustomersBodyProps) {
  const { customers, initialLoad, isError, refetch } = result;
  if (isError) {
    return (
      <EmptyState
        bare
        tone="error"
        title="Couldn't load customers"
        description="The customers service returned an error. Check your connection and try again."
        action={<Button variant="secondary" onClick={() => refetch()}>Retry</Button>}
      />
    );
  }
  if (initialLoad) return <CustomersSkeleton />;
  if (customers.length === 0) {
    if (search.query) {
      return <SearchNoMatches noun="customers" query={search.input || search.query} onClear={search.clear} hint="Search by customer name, code, vehicle number or plate." />;
    }
    return <EmptyState bare title="No customers yet" description="No customers are registered yet." />;
  }
  return (
    <>
      <CustomerCardList customers={customers} {...expansion} />
      <CustomersTable customers={customers} {...expansion} />
      <Pagination page={page} pageCount={result.pageCount} onPage={onPage} total={result.total} pageSize={result.pageSize} noun="customer" />
    </>
  );
}
