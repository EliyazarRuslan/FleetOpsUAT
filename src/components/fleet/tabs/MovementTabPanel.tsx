'use client';

import Link from 'next/link';
import EmptyState from '@/components/ui/EmptyState';
import VehicleMovementHistoryTab from './VehicleMovementHistoryTab';
import { useMovementLogMoved } from './useMovementLogMoved';

/** Fleet's movement tab: the log itself, or a pointer to its new home. */
export default function MovementTabPanel() {
  const { moved } = useMovementLogMoved();
  if (!moved) return <VehicleMovementHistoryTab />;
  return (
    <div className="p-4">
      <EmptyState
        compact
        bare
        title="Vehicle movements moved to Vehicle History"
        action={<Link href="/vehicle-history" className="text-sm font-semibold text-[var(--color-primary-accessible)] underline-offset-2 hover:underline">Open Vehicle History</Link>}
      />
    </div>
  );
}
