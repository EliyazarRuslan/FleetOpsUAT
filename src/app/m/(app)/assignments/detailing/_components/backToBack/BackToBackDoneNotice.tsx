'use client';

import { cn } from '@/lib/utils';
import { TONE_NOTICE } from '@/components/mobile/kit/tone';
import { jobMarkingEnabledInBrowserBundle } from '@/lib/jobMarking/flag';
import { B_JOB_STAGE_KEY } from '@/lib/backToBack/signRules';
import { useBJobVoucher } from '../../_lib/useBackToBackPartner';
import { BJobLink } from './BJobLink';

export interface BackToBackDone {
  /** The B job the confirm created. */
  bJobId: string;
  /** Vehicle B's plate. */
  plate: string;
}

interface BackToBackDoneNoticeProps {
  done: BackToBackDone;
  onBeforeLeave?: () => Promise<boolean>;
}

/**
 * After a Back-To-Back confirm: R is handed over, so the next step is Vehicle
 * B — its voucher at Customer car · In (or its job while it has no voucher).
 */
export default function BackToBackDoneNotice({ done, onBeforeLeave }: BackToBackDoneNoticeProps) {
  const voucher = useBJobVoucher(done.bJobId, jobMarkingEnabledInBrowserBundle());
  return (
    <section aria-label="Back-To-Back done" className={cn('flex flex-col gap-1 rounded-mobile-card border px-3 py-2', TONE_NOTICE.info)}>
      <p role="status" className="text-mobile-support font-semibold">Now check Vehicle B</p>
      <p className="text-mobile-support">{done.plate} is with you. Mark it and get it signed in.</p>
      <BJobLink stage={{ jobId: done.bJobId, voucherId: voucher.voucherId, sectionKey: B_JOB_STAGE_KEY }} onBeforeLeave={onBeforeLeave} />
    </section>
  );
}
