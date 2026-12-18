'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { signingBadge, type BadgeState } from './badgeCopy';

/** `fit` lets the label truncate inside a narrow parent (attachment tiles); the full text stays in the title. */
export default function SigningBadge({ state, size = 'sm', fit = false }: { state: BadgeState; size?: 'sm' | 'md'; fit?: boolean }) {
  const { label, compact, tone } = signingBadge(state);
  if (!fit) return <StatusBadge tone={tone} size={size}>{label}</StatusBadge>;
  return (
    <span className="flex min-w-0" role="img" title={label} aria-label={label}>
      <StatusBadge tone={tone} size={size} className="max-w-full"><span className="min-w-0 truncate">{compact}</span></StatusBadge>
    </span>
  );
}
