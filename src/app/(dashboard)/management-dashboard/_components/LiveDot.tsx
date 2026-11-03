'use client';

import { fmtTime } from '@/lib/format/date';

interface Props {
  /** TanStack `dataUpdatedAt` for the active band. */
  updatedAt?: number;
  /** A refetch is in flight — the dot brightens. */
  fetching?: boolean;
}

/** Pulsing gold dot + "Live · HH:mm" (SGT) — proof the wallboard is not frozen. */
export default function LiveDot({ updatedAt, fetching = false }: Props) {
  return (
    <span className="inline-flex items-center gap-2 text-xs font-medium text-neutral-500">
      <span className="relative flex size-2">
        {fetching && (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-[var(--color-primary)] opacity-75" aria-hidden />
        )}
        <span className="relative inline-flex size-2 rounded-full bg-[var(--color-primary)]" aria-hidden />
      </span>
      Live · {updatedAt ? fmtTime(updatedAt, '—') : '—'}
    </span>
  );
}
