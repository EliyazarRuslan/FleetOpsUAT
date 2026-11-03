'use client';

import { useQuery } from '@tanstack/react-query';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import AgreementTable from './AgreementTable';
import { groupAgreements } from './agreementGroups';
import type { Agreement } from './types';

export default function AgreementDetail({ code }: { code: string }) {
  const { data, isLoading, isError, refetch } = useQuery<{ success: boolean; data: Agreement[] }>({
    queryKey: ['customer-agreements', code],
    queryFn: async () => {
      const res = await fetch(`/api/customers/${code}/agreements`);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
  });

  // One row per agreement: the raw rows repeat each agreement once per vehicle plus a header line.
  const groups = groupAgreements(data?.data ?? []);

  if (isError) {
    return (
      <EmptyState
        compact
        bare
        tone="error"
        title="Couldn't load agreements"
        description="The agreements service returned an error. Try again in a moment."
        action={<Button variant="secondary" size="compact" onClick={() => refetch()}>Retry</Button>}
      />
    );
  }

  if (isLoading && !data) return <div className="flex justify-center py-4"><Spinner size="sm" /></div>;

  if (groups.length === 0) return <EmptyState compact bare title="No agreement details available" />;

  return <AgreementTable groups={groups} resetKey={code} />;
}
