'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { detailingFormRoute } from '@/lib/mobile/routes';
import { OpenVoucherLink } from '../condition/JobConditionParts';
import type { ForeignStage } from '../../_lib/useSignGates';

interface BJobLinkProps {
  stage: ForeignStage;
  /** Saves this job's form first; resolves false to stay. */
  onBeforeLeave?: () => Promise<boolean>;
  label?: string;
}

const LINK_CLASS =
  'interactive inline-flex min-h-11 items-center text-mobile-support font-semibold text-[var(--color-primary-accessible)] underline underline-offset-2 aria-disabled:opacity-60';

/**
 * Back-To-Back: open Vehicle B's voucher at its stage — or, with no voucher
 * yet, Vehicle B's job (marking starts there). Saves this job first.
 */
export function BJobLink({ stage, onBeforeLeave, label = 'Open Vehicle B voucher' }: BJobLinkProps) {
  if (stage.voucherId != null) {
    return <OpenVoucherLink voucherId={stage.voucherId} sectionKey={stage.sectionKey} onBeforeLeave={onBeforeLeave} label={label} />;
  }
  return <BJobPageLink jobId={stage.jobId} onBeforeLeave={onBeforeLeave} />;
}

function BJobPageLink({ jobId, onBeforeLeave }: { jobId: string; onBeforeLeave?: () => Promise<boolean> }) {
  const router = useRouter();
  const inFlight = useRef(false);
  const [leaving, setLeaving] = useState(false);
  const open = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLeaving(true);
    try {
      const saved = onBeforeLeave ? await onBeforeLeave() : true;
      if (saved) router.push(detailingFormRoute(jobId));
    } catch (err) {
      console.error('[back-to-back] could not save the job before opening Vehicle B', err);
    } finally {
      inFlight.current = false;
      setLeaving(false);
    }
  };
  return (
    <button type="button" onClick={() => void open()} aria-busy={leaving || undefined} aria-disabled={leaving || undefined} className={LINK_CLASS}>
      {leaving ? 'Saving job…' : 'Open Vehicle B job'}
    </button>
  );
}
