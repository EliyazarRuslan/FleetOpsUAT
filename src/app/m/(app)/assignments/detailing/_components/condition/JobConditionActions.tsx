'use client';

import type { RefObject } from 'react';
import Button from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import VehicleClassQuestion from '@/app/m/(app)/voucher-forms/_components/VehicleClassQuestion';
import { OpenVoucherLink, RentalTermQuestion } from './JobConditionParts';
import type { MarkingStart } from './useMarkingStart';
import type { NoNewDamageNote } from './useNoNewDamage';

interface NothingNewProps {
  show: boolean;
  busy: boolean;
  note: NoNewDamageNote | null;
  onPress: () => void;
}

interface MarkingActionsProps {
  opener: RefObject<HTMLButtonElement | null>;
  showButton: boolean;
  readOnly: boolean;
  starting: boolean;
  /** A press is bringing the stage up to date before the sheet opens. */
  opening: boolean;
  /** The last press on Mark damage opened nothing: the reason to show, else null. */
  refusal: string | null;
  onPress: () => void;
  nothingNew: NothingNewProps;
  voucherId: number | null;
  startError: string;
  flow: MarkingStart;
  onBeforeLeave?: () => Promise<boolean>;
}

const NOTE_TEXT: Readonly<Record<NoNewDamageNote['tone'], string>> = {
  success: 'text-[var(--status-success-fg)]',
  neutral: 'text-[var(--color-charcoal)]',
  danger: 'text-[var(--color-danger)]',
};

/** An alert note: the block's error style for a failure, a quieter panel for "already signed". */
const ALERT_STYLE: Readonly<Record<NoNewDamageNote['tone'], string>> = {
  success: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  neutral: 'bg-[var(--status-neutral-bg)] text-[var(--color-charcoal)]',
  danger: 'border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] text-[var(--color-danger)]',
};

function Alert({ tone, children }: { tone: NoNewDamageNote['tone']; children: string }) {
  return (
    <p role="alert" className={cn('m-0 rounded-md px-3 py-2 text-mobile-support', ALERT_STYLE[tone])}>
      {children}
    </p>
  );
}

function markLabel(starting: boolean, opening: boolean, readOnly: boolean): string {
  if (starting) return 'Starting…';
  if (opening) return 'Opening…';
  return readOnly ? 'View marks' : 'Mark damage';
}

interface MarkButtonProps extends Pick<MarkingActionsProps, 'opener' | 'readOnly' | 'starting' | 'opening' | 'onPress'> {
  /** No new damage is saving. */
  busy: boolean;
}

/** Mark damage / View marks — one press at a time, never while a voucher is starting or No new damage is saving. */
function MarkButton({ opener, readOnly, starting, opening, busy, onPress }: MarkButtonProps) {
  const blocked = starting || opening || busy;
  return (
    <Button
      ref={opener}
      type="button"
      variant={readOnly ? 'command' : 'primary'}
      aria-disabled={blocked || undefined}
      onClick={() => {
        if (!blocked) onPress();
      }}
    >
      {markLabel(starting, opening, readOnly)}
    </Button>
  );
}

/** No new damage beside Mark damage — one press at a time, never while a voucher is starting or the sheet is opening. */
function NothingNewButton({ busy, starting, opening, onPress }: { busy: boolean; starting: boolean; opening: boolean; onPress: () => void }) {
  const blocked = busy || starting || opening;
  return (
    <Button
      type="button"
      variant="command"
      aria-disabled={blocked || undefined}
      onClick={() => {
        if (!blocked) onPress();
      }}
    >
      {busy ? 'Saving…' : 'No new damage'}
    </Button>
  );
}

/** What the last press came to: "Saved" announced politely, a refusal or a failure as an alert. */
function Notes({ note, refusal }: { note: NoNewDamageNote | null; refusal: string | null }) {
  const status = note?.role === 'status' ? note : null;
  const alert = note?.role === 'alert' ? note : null;
  return (
    <>
      <p role="status" className={cn('m-0 text-mobile-support font-semibold empty:hidden', NOTE_TEXT[status?.tone ?? 'neutral'])}>
        {status?.text ?? ''}
      </p>
      {alert && <Alert tone={alert.tone}>{alert.text}</Alert>}
      {refusal && <Alert tone="danger">{refusal}</Alert>}
    </>
  );
}

/** A failed start's reason with Try again, and the questions asked before a first voucher. */
function StartFlow({ startError, starting, flow }: Pick<MarkingActionsProps, 'startError' | 'starting' | 'flow'>) {
  return (
    <>
      {startError && (
        <div className="flex flex-col gap-2">
          <Alert tone="danger">{startError}</Alert>
          <Button type="button" variant="command" onClick={flow.retry} className="self-start">Try again</Button>
        </div>
      )}
      {flow.question === 'term' && <RentalTermQuestion busy={starting} onPick={flow.pickTerm} />}
      {flow.question === 'class' && <VehicleClassQuestion manual={false} busy={starting} error="" onPick={flow.pickClass} />}
    </>
  );
}

/** Mark damage / View marks, No new damage, the Open voucher link, then what the last press came to and the start questions. */
export default function MarkingActions({ opener, showButton, readOnly, starting, opening, refusal, onPress, nothingNew, voucherId, startError, flow, onBeforeLeave }: MarkingActionsProps) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {showButton && <MarkButton opener={opener} readOnly={readOnly} starting={starting} opening={opening} busy={nothingNew.busy} onPress={onPress} />}
        {nothingNew.show && <NothingNewButton busy={nothingNew.busy} starting={starting} opening={opening} onPress={nothingNew.onPress} />}
        {voucherId != null && <OpenVoucherLink voucherId={voucherId} onBeforeLeave={onBeforeLeave} />}
      </div>
      <Notes note={nothingNew.note} refusal={refusal} />
      <StartFlow startError={startError} starting={starting} flow={flow} />
    </>
  );
}
