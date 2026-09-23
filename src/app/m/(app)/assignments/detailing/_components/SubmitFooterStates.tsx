import Button from '@/components/ui/Button';
import {
  CollectedChip,
  CompletedChip,
  DeliveredChip,
  ReturnChip,
  SaveButton,
  SubmitButton,
} from './FooterActionButtons';
import type { FooterBodyProps } from './submitFooterProps';

/** One component per footer mode (see `resolveFooterMode`). Each takes the
 *  shared `FooterBodyProps` shape and picks what it needs, so the footer can
 *  select a body by mode without a branch per state. */

/** Amber banner — reopen request awaiting approval (matches the warning
 *  Button tokens, kept readable at full opacity). */
export function CompletedPendingBanner() {
  return (
    <output
      className="chip-warning flex h-12 min-h-[48px] w-full items-center justify-center rounded-lg text-sm font-semibold uppercase tracking-[0.06em]"
    >
      Pending Approval
    </output>
  );
}

/** Whole job COMPLETED — request a CCE-approved reopen. */
export function ReopenAction({ reopening, onReopen }: Pick<FooterBodyProps, 'reopening' | 'onReopen'>) {
  return (
    <Button
      type="button"
      size="lg"
      loading={reopening}
      disabled={reopening}
      className="w-full font-semibold uppercase tracking-[0.06em]"
      onClick={onReopen}
    >
      {reopening ? 'Requesting…' : 'Reopen Job'}
    </Button>
  );
}

/** This CCR's visits are all done — nothing left for them to submit. The job
 *  itself stays open for the other CCRs, so no Reopen here. */
export function ScopeLockedNotice() {
  return (
    <output className="chip-success flex min-h-[48px] w-full items-center justify-center rounded-lg px-3 py-2 text-center text-sm font-medium">
      Your job scope is completed — this form is read-only.
    </output>
  );
}

/** The job starts itself when the page opens — in-flight state instead of a
 *  Start button. */
export function AutoStartingAction() {
  return (
    <Button type="button" size="lg" loading disabled className="w-full">
      Starting…
    </Button>
  );
}

/** Not started — fields are locked; Start Job is the only forward action.
 *  Save stays available so queued photos can still be kept. */
export function NotStartedActions({
  busy,
  saving,
  savedFlash,
  onSave,
  starting,
  startBlockedReason,
  onStart,
}: Pick<
  FooterBodyProps,
  'busy' | 'saving' | 'savedFlash' | 'onSave' | 'starting' | 'startBlockedReason' | 'onStart'
>) {
  return (
    <div className="flex gap-2">
      <SaveButton busy={busy} saving={saving} savedFlash={savedFlash} onSave={onSave} />
      <Button
        type="button"
        size="lg"
        loading={starting}
        disabled={busy || Boolean(startBlockedReason)}
        title={startBlockedReason ?? undefined}
        className="flex-[2]"
        onClick={onStart}
      >
        {starting ? 'Starting…' : 'Start Job'}
      </Button>
    </div>
  );
}

/** Ready To Return action set — the collect-back leg. The CCR collects the
 *  vehicle from the workshop, completes the visit, returns the vehicle, then
 *  files the report. Save keeps mid-leg edits (photos, expenses, notes)
 *  without submitting. */
export function ReadyReturnActions({
  busy,
  showCollected,
  collecting,
  collected,
  onCollected,
  showScopeCompleted,
  scopeCompleting,
  scopeCompleted,
  onScopeCompleted,
  showReturn,
  returning,
  returned,
  onReturn,
  saving,
  savedFlash,
  onSave,
  submitting,
  onSubmit,
}: Pick<
  FooterBodyProps,
  | 'busy'
  | 'showCollected'
  | 'collecting'
  | 'collected'
  | 'onCollected'
  | 'showScopeCompleted'
  | 'scopeCompleting'
  | 'scopeCompleted'
  | 'onScopeCompleted'
  | 'showReturn'
  | 'returning'
  | 'returned'
  | 'onReturn'
  | 'saving'
  | 'savedFlash'
  | 'onSave'
  | 'submitting'
  | 'onSubmit'
>) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        {showCollected && (
          <CollectedChip busy={busy} pending={collecting} done={collected} onClick={onCollected} />
        )}
        {showScopeCompleted && (
          <CompletedChip
            busy={busy}
            pending={scopeCompleting}
            done={scopeCompleted}
            onClick={onScopeCompleted}
          />
        )}
        {showReturn && (
          <ReturnChip
            busy={busy}
            pending={returning}
            done={returned}
            collected={collected}
            onClick={onReturn}
          />
        )}
      </div>
      <div className="flex gap-2">
        <SaveButton busy={busy} saving={saving} savedFlash={savedFlash} onSave={onSave} />
        {/* Always-enabled Submit: the collect-back leg IS the last outstanding pair. */}
        <SubmitButton
          busy={busy}
          submitting={submitting}
          locked={false}
          className="flex-[2]"
          onSubmit={onSubmit}
        />
      </div>
    </div>
  );
}

/** Close Rental — receiving the vehicle back IS the job. Save still
 *  persists mid-job photos and remarks before Collected. */
export function CloseRentalAction({
  busy,
  collecting,
  collected,
  onCollected,
  saving,
  savedFlash,
  onSave,
}: Pick<
  FooterBodyProps,
  'busy' | 'collecting' | 'collected' | 'onCollected' | 'saving' | 'savedFlash' | 'onSave'
>) {
  return (
    <div className="flex flex-col gap-2">
      <SaveButton busy={busy} saving={saving} savedFlash={savedFlash} onSave={onSave} />
      <Button
        type="button"
        size="lg"
        loading={collecting}
        disabled={busy || collected}
        className="w-full font-semibold uppercase tracking-[0.06em]"
        onClick={onCollected}
      >
        {collecting ? 'Marking…' : collected ? 'Collected ✓' : 'Collected'}
      </Button>
    </div>
  );
}

/** Working state — milestone chips (Delivered / Collected / Completed) above
 *  Save + Submit Job. Open Rental: Delivered requires photos and completes
 *  the visit (handler + server enforce it). Detailing Submit stays locked
 *  while any workshop pair is still open (`anyPairOutstanding`); recovery
 *  visits pass false so the holding SRT can file. */
export function WorkingActions({
  busy,
  showDelivered,
  delivering,
  delivered,
  onDelivered,
  showCollected,
  collecting,
  collected,
  onCollected,
  showScopeCompleted,
  scopeCompleting,
  scopeCompleted,
  onScopeCompleted,
  saving,
  savedFlash,
  onSave,
  submitting,
  anyPairOutstanding,
  onSubmit,
}: Pick<
  FooterBodyProps,
  | 'busy'
  | 'showDelivered'
  | 'delivering'
  | 'delivered'
  | 'onDelivered'
  | 'showCollected'
  | 'collecting'
  | 'collected'
  | 'onCollected'
  | 'showScopeCompleted'
  | 'scopeCompleting'
  | 'scopeCompleted'
  | 'onScopeCompleted'
  | 'saving'
  | 'savedFlash'
  | 'onSave'
  | 'submitting'
  | 'anyPairOutstanding'
  | 'onSubmit'
>) {
  const anyChip = showDelivered || showCollected || showScopeCompleted;
  return (
    <div className="flex flex-col gap-2">
      {anyChip && (
        <div className="flex gap-2">
          {showDelivered && (
            <DeliveredChip busy={busy} pending={delivering} done={delivered} onClick={onDelivered} />
          )}
          {showCollected && (
            <CollectedChip busy={busy} pending={collecting} done={collected} onClick={onCollected} />
          )}
          {showScopeCompleted && (
            <CompletedChip
              busy={busy}
              pending={scopeCompleting}
              done={scopeCompleted}
              onClick={onScopeCompleted}
            />
          )}
        </div>
      )}
      <div className="flex gap-2">
        <SaveButton busy={busy} saving={saving} savedFlash={savedFlash} onSave={onSave} />
        <SubmitButton
          busy={busy}
          submitting={submitting}
          locked={anyPairOutstanding}
          className="flex-1"
          onSubmit={onSubmit}
        />
      </div>
    </div>
  );
}
