'use client';

import Link from 'next/link';
import StatusBadge from '@/components/ui/StatusBadge';
import Button from '@/components/ui/Button';
import { formatDate } from '@/lib/utils';
import { typeLabel, typeTone } from '../../_lib/badges';
import type { InspectionData } from './types';

interface InspectionHeaderProps {
  data: InspectionData;
  isEditable: boolean;
  submitting: boolean;
  onSubmit: () => void;
}

export default function InspectionHeader({ data, isEditable, submitting, onSubmit }: InspectionHeaderProps) {
  return (
    <div className="signature-page-header flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <Link
          href="/inspections"
          className="inline-flex items-center gap-1 rounded-sm text-sm font-medium text-neutral-500 hover:text-primary-accessible transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-charcoal"
        >
          <svg className="size-4" aria-hidden fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          Back to inspections
        </Link>
        <div className="flex items-center gap-2 flex-wrap">
          <h1 className="text-xl sm:text-2xl font-semibold text-neutral-900">
            Inspection #{data.id}
          </h1>
          <StatusBadge tone={typeTone(data.inspection_type)} size="sm">
            {typeLabel(data.inspection_type)}
          </StatusBadge>
          <StatusBadge status={data.status} size="sm" />
        </div>
        <p className="text-sm font-medium text-neutral-500 break-words">
          Vehicle: <span className="whitespace-nowrap font-semibold tabular-nums text-neutral-700">{data.vehicle_assetnum}</span>
          {data.vehicle_regno && (
            <> &middot; <span className="whitespace-nowrap font-semibold tabular-nums text-neutral-700">{data.vehicle_regno}</span></>
          )}
          {data.inspection_date && (
            <> &middot; {formatDate(data.inspection_date)}</>
          )}
        </p>
      </div>
      {isEditable && data.status === 'in_progress' && (
        <Button
          onClick={onSubmit}
          loading={submitting}
          className="w-full sm:w-auto shrink-0"
        >
          Submit inspection
        </Button>
      )}
    </div>
  );
}
