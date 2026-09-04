'use client';

import { clockSg } from '../_lib/format';

interface Props {
  /** TanStack `dataUpdatedAt` for the active band. */
  updatedAt?: number;
  /** A refetch is in flight — the dot brightens. */
  fetching?: boolean;
}

/** Pulsing gold dot + "Live · HH:mm" — proof the wallboard is not frozen. */
export default function LiveDot({ updatedAt, fetching = false }: Props) {
  return (
    <span className="inline-flex items-center gap-2 text-2xs font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-500">
      <span className="relative flex size-2">
        {fetching && (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-[var(--color-primary)] opacity-75" aria-hidden />
        )}
        <span className="relative inline-flex size-2 rounded-full bg-[var(--color-primary)]" aria-hidden />
      </span>
      Live · {clockSg(updatedAt)}
    </span>
  );
}
