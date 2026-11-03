import VisitHeader from '@/components/mobile/kit/VisitHeader';
import type { VisitIdentity } from '../_lib/visitIdentity';

interface DetailingVisitHeaderProps {
  identity: VisitIdentity;
  /** Location sharing runs while the visit is attended. */
  sharing: { attended: boolean; active: boolean; denied: boolean };
}

function SharingLine({ active, denied }: { active: boolean; denied: boolean }) {
  if (active) {
    return (
      <span className="flex items-center gap-1.5 text-emerald-700">
        <span className="size-1.5 animate-pulse rounded-full bg-emerald-500 motion-reduce:animate-none" aria-hidden />
        Location sharing
      </span>
    );
  }
  if (denied) return <span className="text-amber-700">Location blocked — allow in browser</span>;
  return <span className="text-neutral-500">Locating…</span>;
}

/** Plate-led identity + visit progress at the top of the detailing / Recovery Form. */
export default function DetailingVisitHeader({ identity, sharing }: DetailingVisitHeaderProps) {
  return (
    <VisitHeader
      plate={identity.plate}
      model={identity.model}
      jobType={identity.jobType}
      task={identity.task}
      location={identity.location}
      ownership={identity.ownership}
      signal={identity.signal}
      workflow={identity.workflow}
      refs={identity.refs}
    >
      {sharing.attended && (
        <p className="text-mobile-support">
          <SharingLine active={sharing.active} denied={sharing.denied} />
        </p>
      )}
    </VisitHeader>
  );
}
