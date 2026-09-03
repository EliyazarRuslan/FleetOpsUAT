'use client';

import { useQuery } from '@tanstack/react-query';
import Spinner from '@/components/ui/spinner';
import type { IncentiveTypeRow } from '@/components/incentives/time-record/types';
import IncentiveTypeCategoryEditor from './IncentiveTypeCategoryEditor';

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

/**
 * Settings → Incentive Types — the catalogue behind the Employee Monthly Time
 * Record's two incentive tables. One editable list per table (DETAILING /
 * RECOVERY); super_admin adds/renames/retires types and each list saves
 * independently.
 */
export default function IncentiveTypesSection() {
  const query = useQuery<ApiResponse<IncentiveTypeRow[]>>({
    queryKey: ['incentive-types'],
    queryFn: async () => {
      const res = await fetch('/api/settings/incentive-types');
      if (!res.ok) {
        const failed = (await res.json().catch(() => ({}))) as ApiResponse<IncentiveTypeRow[]>;
        throw new Error(failed.error ?? 'Failed to load');
      }
      const body = (await res.json()) as ApiResponse<IncentiveTypeRow[]>;
      if (!body.success) throw new Error(body.error ?? 'Failed to load');
      return body;
    },
  });
  const types = query.data?.data ?? [];

  return (
    <div className="card space-y-6 p-5">
      <div>
        <h3 className="font-semibold text-charcoal">Incentive Types</h3>
        <p className="text-xs text-neutral-500">
          Options offered in each incentive table&apos;s type dropdown on the Incentives record
          sheet. Inactive types stay on saved months but stop being offered.
        </p>
      </div>

      {query.isLoading ? (
        <div className="flex justify-center py-6"><Spinner /></div>
      ) : query.isError ? (
        <p className="text-sm text-[var(--color-danger)]">
          {query.error instanceof Error ? query.error.message : 'Failed to load'}
        </p>
      ) : (
        <div className="grid gap-8 xl:grid-cols-2">
          <IncentiveTypeCategoryEditor
            category="DETAILING"
            title="Detailing"
            hint="CRSVC / CRRTL jobs"
            types={types.filter((t) => t.category === 'DETAILING')}
          />
          <IncentiveTypeCategoryEditor
            category="RECOVERY"
            title="Recovery"
            hint="Breakdown / CRSR jobs"
            types={types.filter((t) => t.category === 'RECOVERY')}
          />
        </div>
      )}
    </div>
  );
}
