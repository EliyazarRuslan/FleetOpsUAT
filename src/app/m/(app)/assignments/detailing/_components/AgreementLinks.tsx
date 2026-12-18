'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { TONE_NOTICE } from '@/components/mobile/kit/tone';
import { agreementSignRoute, type AgreementOrigin } from '@/lib/mobile/routes';
import { AGREEMENT_SIGN_REASON } from '../_lib/nextAction';
import type { AgreementHold } from '../_lib/useVisitMilestones';

export interface AgreementLinkTarget {
  assignmentId: string;
  /** Saves the job form before leaving; false = stay. */
  onBeforeLeave?: () => Promise<boolean>;
  /** Opened from the rentals lane: the sign screen's Back returns there. */
  from?: AgreementOrigin;
}

export const AGREEMENT_UPLOADING_MESSAGE = 'Signature still uploading';

const LINK = 'interactive inline-flex min-h-11 items-center text-mobile-support font-semibold text-[var(--color-primary-accessible)] underline underline-offset-2 aria-disabled:opacity-60';

/** Opens the agreement sign screen (after saving the job), e.g. "Get agreement signed". */
export function AgreementLink({ target, label = 'Get agreement signed', disabled = false }: {
  target: AgreementLinkTarget; label?: string; disabled?: boolean;
}) {
  const router = useRouter();
  const inFlight = useRef(false);
  const [leaving, setLeaving] = useState(false);
  const open = async () => {
    if (inFlight.current || disabled) return;
    inFlight.current = true;
    setLeaving(true);
    try {
      const saved = target.onBeforeLeave ? await target.onBeforeLeave() : true;
      if (saved) router.push(agreementSignRoute(target.assignmentId, { from: target.from }));
    } catch (err) {
      console.error('[agreement-signing] could not save the job before opening the agreement', err);
    } finally {
      inFlight.current = false;
      setLeaving(false);
    }
  };
  return (
    <button
      type="button" onClick={() => void open()} disabled={disabled}
      aria-busy={leaving || undefined} aria-disabled={leaving || undefined} className={cn(LINK, 'disabled:opacity-60')}
    >
      {leaving ? 'Saving job…' : label}
    </button>
  );
}

/**
 * Delivered held for the agreement. 'uploading': the queued signature has not
 * reached the server — Retry (sends it, then Delivered) or give up on it with
 * "Can't get signature". 'required': the server wants a signature first.
 */
export function AgreementHoldNotice({ hold, target, busy, onRetry }: {
  hold: AgreementHold; target: AgreementLinkTarget | null; busy: boolean; onRetry: () => void;
}) {
  const uploading = hold === 'uploading';
  return (
    <div role="alert" className={cn('flex flex-col gap-1 rounded-mobile-card border px-3 py-2 text-mobile-support', TONE_NOTICE.warning)}>
      <p className="font-medium">{uploading ? AGREEMENT_UPLOADING_MESSAGE : AGREEMENT_SIGN_REASON}</p>
      <div className="flex flex-wrap items-center gap-x-4">
        {uploading && (
          <button type="button" onClick={onRetry} disabled={busy} className={cn(LINK, 'disabled:opacity-60')}>
            Retry
          </button>
        )}
        {target && <AgreementLink target={target} disabled={busy} label={uploading ? "Can't get signature" : 'Get agreement signed'} />}
      </div>
    </div>
  );
}
