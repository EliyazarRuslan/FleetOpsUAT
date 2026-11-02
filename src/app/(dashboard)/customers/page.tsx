'use client';

import { useQuery } from '@tanstack/react-query';
import { Suspense, useState, type ComponentProps } from 'react';
import { useSearchParams } from 'next/navigation';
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

/** `?code=` from the top-bar search: a customer code, bounded like the search box. */
function readCodeParam(raw: string | null): string | null {
  const code = (raw ?? '').trim().slice(0, 64);
  return code || null;
}

const CUSTOMERS_LIMIT = 100;

async function fetchCustomers(search: string, page: number): Promise<CustomersResponse> {
  const params = new URLSearchParams({ page: String(page), limit: String(CUSTOMERS_LIMIT) });
  if (search) params.set('q', search);
  const res = await fetch(`/api/customers?${params}`);
  if (!res.ok) throw new Error('Failed');
  return res.json();
}

function findByCode(customers: Customer[], code: string): Customer | undefined {
  const wanted = code.toUpperCase();
  return customers.find((c) => c.code?.trim().toUpperCase() === wanted);
}

interface CustomersResultsProps {
  isError: boolean;
  initialLoad: boolean;
  customers: Customer[];
  search: string;
  page: number;
  meta: CustomersMeta;
  onPage: ComponentProps<typeof CustomersPager>['onPage'];
  onRetry: () => void;
  expansion: { expandedId: string | null; expandedCode: string | null; onToggle: (c: Customer) => void };
}

function CustomersResults({ isError, initialLoad, customers, search, page, meta, onPage, onRetry, expansion }: CustomersResultsProps) {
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
        title="No customers match your filters"
        description={search ? 'Try clearing the search or using a shorter query.' : 'No customers are registered yet.'}
      />
    );
  }
  return (
    <>
      <CustomerCardList customers={customers} {...expansion} />
      <CustomersTable customers={customers} {...expansion} />
      <CustomersPager page={page} limit={CUSTOMERS_LIMIT} meta={meta} onPage={onPage} />
    </>
  );
}

function CustomersPageInner() {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  const codeParam = readCodeParam(searchParams.get('code'));
  const [search, setSearch] = useState(codeParam ?? '');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  // Deep link: seed the search with the code, then expand that customer's
  // row once its page lands. A new ?code= (same-route navigation) reseeds.
  const [seenCode, setSeenCode] = useState(codeParam);
  const [pendingCode, setPendingCode] = useState(codeParam);
  if (codeParam !== seenCode) {
    setSeenCode(codeParam);
    if (codeParam) {
      setSearch(codeParam);
      setPage(1);
      setPendingCode(codeParam);
    }
  }
  const { data, isLoading, isError, refetch } = useQuery<CustomersResponse>({
    queryKey: ['customers', search, page],
    queryFn: () => fetchCustomers(search, page),
  });

  const customers = data?.data ?? [];
  if (pendingCode && data) {
    setPendingCode(null);
    const match = findByCode(customers, pendingCode);
    if (match) {
      setExpandedId(match.id);
      setExpandedCode(match.code);
    }
  }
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

        <CustomersResults
          isError={isError}
          initialLoad={initialLoad}
          customers={customers}
          search={search}
          page={page}
          meta={meta}
          onPage={setPage}
          onRetry={() => refetch()}
          expansion={expansion}
        />
      </div>
    </div>
  );
}

// useSearchParams requires a Suspense boundary when the route is prerendered.
export default function CustomersPage() {
  return (
    <Suspense fallback={null}>
      <CustomersPageInner />
    </Suspense>
  );
}
