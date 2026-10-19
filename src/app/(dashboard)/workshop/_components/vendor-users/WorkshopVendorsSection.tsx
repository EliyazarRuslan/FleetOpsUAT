'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ErrorState from '@/components/ui/ErrorState';
import VendorUsersPanel from './VendorUsersPanel';
import { vendorUsersRequest } from './vendorUsers.helpers';

interface WorkshopVendor {
  id: string;
  name: string;
  contactPerson: string | null;
  phone: string | null;
}

/**
 * Workshop → Vendors: active WORKSHOP vendors and their portal logins.
 * Collapsed by default; the vendor list loads on first expand. The panel
 * unmounts on close, so an issued temp password never outlives it.
 */
export default function WorkshopVendorsSection() {
  const [expanded, setExpanded] = useState(false);
  const [usersFor, setUsersFor] = useState<WorkshopVendor | null>(null);

  const { data: vendors = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['vendors', 'WORKSHOP', 'active'],
    queryFn: () => vendorUsersRequest<WorkshopVendor[]>('/api/vendors?type=WORKSHOP'),
    enabled: expanded,
  });

  return (
    <details className="card p-4" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary className="interactive cursor-pointer rounded-lg text-sm font-semibold">
        Vendors <span className="font-normal text-neutral-500">· Workshop vendor portal logins</span>
      </summary>
      <div className="mt-4">
        {isError ? (
          <ErrorState what="workshop vendors" error={error} onRetry={refetch} compact />
        ) : (
          <div className="crm-list-table overflow-x-auto rounded-lg border border-[var(--color-warm-border)]">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-neutral-200">
                  <th className="label-th px-4 py-2.5 text-left">Vendor</th>
                  <th className="label-th px-4 py-2.5 text-left">Contact</th>
                  <th className="label-th px-4 py-2.5 text-left">Phone</th>
                  <th className="label-th px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {isLoading ? (
                  <tr><td colSpan={4} className="px-4 py-6 text-center text-sm text-neutral-400">Loading vendors…</td></tr>
                ) : vendors.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8">
                      <EmptyState bare title="No workshop vendors" description="Active workshop vendors are added in Settings → Vendors." />
                    </td>
                  </tr>
                ) : (
                  vendors.map((v) => (
                    <tr key={v.id} className="hover:bg-neutral-50/50">
                      <td className="px-4 py-2.5 font-medium text-charcoal">{v.name}</td>
                      <td className="px-4 py-2.5 text-neutral-600">{v.contactPerson || '—'}</td>
                      <td className="px-4 py-2.5 text-neutral-600">{v.phone || '—'}</td>
                      <td className="px-4 py-2.5 text-right">
                        <Button variant="command" size="compact" onClick={() => setUsersFor(v)} aria-label={`Portal users for ${v.name}`}>
                          Portal users
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {usersFor && <VendorUsersPanel vendor={usersFor} onClose={() => setUsersFor(null)} />}
    </details>
  );
}
