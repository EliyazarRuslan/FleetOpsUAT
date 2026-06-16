'use client';

import { cn } from '@/lib/utils';
import StatusBadge from '@/components/ui/StatusBadge';
import { formatRelative, formatSgd } from '@/lib/mobile/format';
import type { CustomerClaimDto } from '@/lib/mobile/types';

// ── Category labels (mirrors the four mobile claim categories) ───────────────

const CATEGORY_LABELS: Record<CustomerClaimDto['category'], string> = {
  ERP: 'ERP',
  PARKING: 'Parking',
  PETROL: 'Petrol',
  DAMAGES: 'Damages',
};

function categoryLabel(raw: string): string {
  return CATEGORY_LABELS[raw as CustomerClaimDto['category']] ?? raw.replace(/_/g, ' ');
}

interface ClaimRowProps {
  claim: CustomerClaimDto;
  className?: string;
}

/**
 * Customer-claim row card — mirrors the mobile ChargeRow layout:
 *  - Top row: monospace claimRef (left) | StatusBadge (right)
 *  - Category caption (uppercase)
 *  - Amount (SGD, semibold)
 *  - createdAt relative time + photo count
 *
 * Read-only: claims are captured by field staff and processed downstream, so
 * there are no inline status actions (unlike ChargeRow).
 */
export default function ClaimRow({ claim, className }: ClaimRowProps) {
  const photoCount = claim.photoUrls?.length ?? 0;

  return (
    <div className={cn('card flex flex-col gap-1.5', className)}>
      {/* ── Row 1: ref + status badge ────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] tracking-[0.04em] text-neutral-400">
          {claim.claimRef}
        </span>
        <StatusBadge status={claim.status} size="sm" />
      </div>

      {/* ── Row 2: category label ────────────────────────────────────────── */}
      <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-neutral-400">
        {categoryLabel(claim.category)}
      </p>

      {/* ── Row 3: amount ────────────────────────────────────────────────── */}
      <p className="text-base font-semibold text-[var(--color-charcoal)]">
        {formatSgd(claim.amount)}
      </p>

      {/* ── Row 4: optional description ──────────────────────────────────── */}
      {claim.description && (
        <p className="line-clamp-2 text-sm text-neutral-600">{claim.description}</p>
      )}

      {/* ── Row 5: created-at relative time + photo count ────────────────── */}
      <div className="flex items-center justify-between gap-2 text-xs text-neutral-400">
        <span>{formatRelative(claim.createdAt)}</span>
        {photoCount > 0 && (
          <span className="inline-flex items-center gap-1">
            <svg
              className="size-3.5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.8}
              aria-hidden
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M4.5 19.5h15a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5h-15A1.5 1.5 0 003 6v12a1.5 1.5 0 001.5 1.5z"
              />
            </svg>
            {photoCount} {photoCount === 1 ? 'photo' : 'photos'}
          </span>
        )}
      </div>
    </div>
  );
}
