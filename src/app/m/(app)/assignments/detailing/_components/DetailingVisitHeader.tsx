import StatusWordPill from '@/components/mobile/kit/StatusWordPill';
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
      <span className="flex items-center gap-1.5 text-[var(--status-success-fg)]">
        <span className="size-1.5 animate-pulse rounded-full bg-[var(--status-success-fg)] motion-reduce:animate-none" aria-hidden />
        Location sharing
      </span>
    );
  }
  if (denied) return <span className="text-[var(--status-warning-fg)]">Location blocked — allow in browser</span>;
  return <span className="text-neutral-500">Locating…</span>;
}

/** Plate-led identity, Early Job pill and visit progress at the top of the detailing / Recovery Form. */
export default function DetailingVisitHeader({ identity, sharing }: DetailingVisitHeaderProps) {
  return (
    <VisitHeader
      plate={identity.plate}
      model={identity.model}
      company={identity.company}
      agreement={identity.agreement}
      jobType={identity.jobType}
      time={identity.time}
      jobRef={identity.jobRef}
      task={identity.task}
      location={identity.location}
      ownership={identity.ownership}
      signal={identity.signal}
      workflow={identity.workflow}
      refs={identity.refs}
      badges={identity.earlyJob && <StatusWordPill word={identity.earlyJob} />}
    >
      {sharing.attended && (
        <p className="text-mobile-support">
          <SharingLine active={sharing.active} denied={sharing.denied} />
        </p>
      )}
    </VisitHeader>
  );
}
