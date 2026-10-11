'use client';

import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import TablePager from '@/components/ui/TablePager';
import CustomerCardList from './CustomerCardList';
import CustomersSkeleton from './CustomersSkeleton';
import CustomersTable from './CustomersTable';
import type { Customer, CustomerExpansion } from './types';

interface CustomersBodyProps {
  expansion: CustomerExpansion;
  customers: Customer[];
  search: string;
  initialLoad: boolean;
  isError: boolean;
  onRetry: () => void;
  page: number;
  pageCount: number;
  onPage: (page: number) => void;
}

/** Error / loading / empty / list states under the directory toolbar. */
export default function CustomersBody({ expansion, customers, search, initialLoad, isError, onRetry, page, pageCount, onPage }: CustomersBodyProps) {
  if (isError) {
    return (
      <EmptyState
        bare
        tone="error"
        title="Couldn't load customers"
        description="The customers service returned an error. Check your connection and try again."
        action={<Button variant="secondary" onClick={onRetry}>Retry</Button>}
      />
    );
  }
  if (initialLoad) return <CustomersSkeleton />;
  if (customers.length === 0) {
    return (
      <EmptyState
        bare
        title={search ? 'No customers match your search' : 'No customers yet'}
        description={search ? 'Try clearing the search or using a shorter query.' : 'No customers are registered yet.'}
      />
    );
  }
  return (
    <>
      <CustomerCardList customers={customers} {...expansion} />
      <CustomersTable customers={customers} {...expansion} />
      {/* No range readout: the count is already shown once in the toolbar. */}
      <TablePager page={page} pageCount={pageCount} onPage={onPage} />
    </>
  );
}
