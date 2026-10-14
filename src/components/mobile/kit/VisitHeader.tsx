import type { ReactNode } from 'react';
import type { Workflow } from '@/lib/mobile/workflows';
import VehicleIdentity, { type VehicleIdentityProps } from './VehicleIdentity';
import VehicleRefs, { type VehicleRef } from './VehicleRefs';
import VisitProgress from './VisitProgress';

interface VisitHeaderProps extends Omit<VehicleIdentityProps, 'size' | 'onOpen' | 'openHint' | 'children'> {
  /** Progress from a `@/lib/mobile/workflows` builder; null = no sequence to show. */
  workflow?: Workflow | null;
  refs?: readonly VehicleRef[];
  /** Extra context under the progress (e.g. location-sharing state). */
  children?: ReactNode;
}

/**
 * The visit's identity at the top of a form or detail screen: plate-led
 * vehicle identity, the visit's own progress sequence, and references behind
 * a disclosure. Same building blocks as the job/recovery cards so a visit
 * looks the same everywhere.
 */
const NO_REFS: readonly VehicleRef[] = [];

export default function VisitHeader({ workflow, refs = NO_REFS, children, ...identity }: VisitHeaderProps) {
  return (
    <header className="card flex flex-col gap-3 p-4">
      <VehicleIdentity {...identity} size="lg" />
      {workflow && <VisitProgress workflow={workflow} />}
      {children}
      <VehicleRefs refs={refs} />
    </header>
  );
}
