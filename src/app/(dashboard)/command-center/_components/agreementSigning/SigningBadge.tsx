'use client';

import StatusBadge from '@/components/ui/StatusBadge';
import { signingBadge, type BadgeState } from './badgeCopy';

export default function SigningBadge({ state, size = 'sm' }: { state: BadgeState; size?: 'sm' | 'md' }) {
  const { label, tone } = signingBadge(state);
  return <StatusBadge tone={tone} size={size}>{label}</StatusBadge>;
}
