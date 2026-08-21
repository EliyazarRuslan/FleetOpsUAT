import { useState, type FormEvent } from 'react';
import Button from '@/components/ui/Button';

interface SubmitFooterProps {
  submitError: string;
  offlineFlash: boolean;
  isCompleted: boolean;
  reopenStatus: string | null;
  reopening: boolean;
  saving: boolean;
  submitting: boolean;
  savedFlash: boolean;
  onReopen: () => void;
  onSave: () => void;
  onSubmit: (e: FormEvent) => void;
  /** "Completed Job" — marks only THIS CCR's workshop scope done (job stays
   *  open for other CCRs). Hidden when no scope is assigned to the user. */
  showScopeCompleted: boolean;
  scopeCompleting: boolean;
  scopeCompleted: boolean;
  onScopeCompleted: () => void;
  /** This CCR finished every visit assigned to them while the job stays open
   *  for the other CCRs — the form is read-only, but Reopen is not offered
   *  (that path needs a whole-job COMPLETED; the CCE reopens from the web). */
  scopeLocked: boolean;
  /** CCE flagged Ready To Return — the footer switches to the collect-back set
   *  (Collected · Complete Job · Return, then Submit Job) and drops Save: the
   *  job is past working state. */
  isReadyReturn: boolean;
  /** ANY workshop pair still open — Submit Job stays locked until the CCE
   *  flags Ready To Return. */
  anyPairOutstanding: boolean;
  /** Job not started yet — footer shows Start Job instead of Submit/Completed
   *  (fields are locked until Start is pressed). */
  notStarted: boolean;
  starting: boolean;
  onStart: () => void;
  /** When set, Start Job is disabled with this reason (e.g. the CCE hasn't
   *  decided Replacement Yes/No yet). */
  startBlockedReason?: string | null;
  /** Auto-start is suppressed for this caller (No. 1 SRT reviewing a recovery
   *  job) — show the manual Start Job button instead of the "Starting…"
   *  in-flight state that assumes the page is starting itself. */
  manualStart?: boolean;
  /** Collected — the CCR physically collected the vehicle for this visit.
   *  Hidden for legacy jobs without workshop pairs. */
  showCollected: boolean;
  collecting: boolean;
  collected: boolean;
  onCollected: () => void;
  /** Return — the CCR handed the vehicle back. Only offered on the
   *  Ready-To-Return leg, and only after Collected (the server enforces the
   *  same order). Hidden for legacy jobs without workshop pairs. */
  showReturn: boolean;
  returning: boolean;
  returned: boolean;
  onReturn: () => void;
  /** Open Rental delivery leg — Delivered is the ONLY action (photos
   *  mandatory; the press completes the visit). Also true for the combined
   *  Open-Close leg, which uses the same action set. */
  openRental: boolean;
  /** Combined Open-Close Rental leg — the one press delivers the open-rental
   *  vehicle AND collects the close-rental one back, so it is labelled for both. */
  openClose: boolean;
  /** Close Rental collection leg — Collected is the ONLY action (the press
   *  completes the visit). */
  closeRental: boolean;
  /** Delivered — the CCR handed the vehicle to the customer. Hidden for
   *  legacy jobs without workshop pairs. */
  showDelivered: boolean;
  delivering: boolean;
  delivered: boolean;
  onDelivered: () => void;
  /** Failed Job — Open Rental escape hatch: the handover could not happen
   *  (no-show, rejection at the door). Confirmed inline with an optional
   *  reason; marks the visit FAILED and releases the CCR from the job. */
  failing: boolean;
  onFailed: (reason: string) => void;
}

/** Open Rental action set — Delivered records the milestone, Submit Job
 *  (unlocked by it) completes the visit and turns the planner scope green,
 *  and Failed Job is the escape hatch with its inline confirm + reason
 *  (mirrors the planner's FAILED tick, which asks for a reason). */
function OpenRentalActions({
  busy,
  delivering,
  delivered,
  onDelivered,
  openClose,
  scopeCompleting,
  scopeCompleted,
  onScopeCompleted,
  failing,
  onFailed,
}: Pick<
  SubmitFooterProps,
  | 'delivering'
  | 'delivered'
  | 'onDelivered'
  | 'openClose'
  | 'scopeCompleting'
  | 'scopeCompleted'
  | 'onScopeCompleted'
  | 'failing'
  | 'onFailed'
> & {
  busy: boolean;
}) {
  const [confirmingFail, setConfirmingFail] = useState(false);
  const [failReason, setFailReason] = useState('');
  const actionLabel = openClose ? 'Delivered/Collected' : 'Delivered';
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        size="lg"
        loading={delivering}
        disabled={busy || delivered}
        className="w-full font-semibold uppercase tracking-[0.06em]"
        onClick={onDelivered}
      >
        {delivering ? 'Marking…' : delivered ? `${actionLabel} ✓` : actionLabel}
      </Button>
      <Button
        type="button"
        size="lg"
        loading={scopeCompleting}
        disabled={busy || !delivered || scopeCompleted}
        title={delivered ? 'Complete your job scope' : `Press ${actionLabel} first`}
        className="w-full font-semibold uppercase tracking-[0.06em]"
        onClick={onScopeCompleted}
      >
        {scopeCompleting ? 'Submitting…' : scopeCompleted ? 'Submitted ✓' : 'Submit Job'}
      </Button>
      {!delivered && !confirmingFail && (
        <Button
          type="button"
          size="lg"
          variant="danger"
          disabled={busy}
          className="w-full font-semibold uppercase tracking-[0.06em]"
          onClick={() => setConfirmingFail(true)}
        >
          Failed Job
        </Button>
      )}
      {!delivered && confirmingFail && (
        <div className="chip-danger flex flex-col gap-2 rounded-lg px-3 py-3">
          <p className="text-sm">
            Mark this job as FAILED? You are released from the job and the
            failure is logged permanently.
          </p>
          <label htmlFor="fail-reason" className="sr-only">
            Reason the job failed
          </label>
          <input
            id="fail-reason"
            type="text"
            value={failReason}
            maxLength={400}
            onChange={(e) => setFailReason(e.target.value)}
            placeholder="Reason — e.g. customer not around"
            disabled={failing}
            className="min-h-[40px] w-full rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-sm text-[var(--color-charcoal)] placeholder:text-neutral-400 focus:border-[var(--color-primary)] focus:outline-none"
          />
          <div className="flex gap-2">
            <Button
              type="button"
              size="lg"
              variant="secondary"
              disabled={failing}
              className="flex-1"
              onClick={() => setConfirmingFail(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="lg"
              variant="danger"
              loading={failing}
              disabled={busy}
              className="flex-1"
              onClick={() => onFailed(failReason.trim())}
            >
              Confirm Failed
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Ready To Return action set — the collect-back leg. The CCR collects the
 *  vehicle from the workshop, completes the visit, returns the vehicle, then
 *  files the report. Save keeps mid-leg edits (photos, expenses, notes)
 *  without submitting. */
function ReadyReturnActions({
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
  SubmitFooterProps,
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
> & {
  busy: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        {showCollected && (
          <Button
            type="button"
            variant="secondary"
            loading={collecting}
            disabled={busy || collected}
            title={collected ? 'Vehicle collected for this visit' : 'Mark the vehicle as collected'}
            className="chip-info h-auto min-h-[44px] flex-1 whitespace-normal px-2 py-2 text-xs leading-tight"
            onClick={onCollected}
          >
            {collecting ? 'Marking…' : collected ? 'Collected ✓' : 'Collected'}
          </Button>
        )}
        {showScopeCompleted && (
          <Button
            type="button"
            variant="secondary"
            loading={scopeCompleting}
            disabled={busy || scopeCompleted}
            className="chip-success h-auto min-h-[44px] flex-1 whitespace-normal px-2 py-2 text-xs leading-tight"
            onClick={onScopeCompleted}
          >
            {scopeCompleting ? 'Marking…' : scopeCompleted ? 'Completed ✓' : 'Completed Job'}
          </Button>
        )}
        {showReturn && (
          <Button
            type="button"
            variant="secondary"
            loading={returning}
            disabled={busy || returned || !collected}
            title={
              returned
                ? 'Vehicle returned on this visit'
                : collected
                  ? 'Mark the vehicle as returned to the customer'
                  : 'Mark the vehicle collected before returning it'
            }
            className="chip-info h-auto min-h-[44px] flex-1 whitespace-normal px-2 py-2 text-xs leading-tight"
            onClick={onReturn}
          >
            {returning ? 'Returning…' : returned ? 'Returned ✓' : 'Return'}
          </Button>
        )}
      </div>
      <div className="flex gap-2">
        <Button
          type="button"
          size="lg"
          variant="secondary"
          loading={saving}
          disabled={busy}
          className="flex-1"
          onClick={onSave}
        >
          {saving ? 'Saving…' : savedFlash ? 'Saved ✓' : 'Save'}
        </Button>
        <Button
          type="submit"
          size="lg"
          loading={submitting}
          disabled={busy}
          className="flex-[2]"
          onClick={onSubmit}
        >
          {submitting ? 'Submitting…' : 'Submit Job'}
        </Button>
      </div>
    </div>
  );
}

// react-doctor-disable-next-line react-doctor/no-many-boolean-props -- the flags mirror mutually exclusive server-driven job states (completed / not-started / ready-return) plus per-action busy bits; the footer is the single sticky action bar and a variant split would re-thread the same props through a coordinator
export default function SubmitFooter({
  submitError,
  offlineFlash,
  isCompleted,
  reopenStatus,
  reopening,
  saving,
  submitting,
  savedFlash,
  onReopen,
  onSave,
  onSubmit,
  showScopeCompleted,
  scopeCompleting,
  scopeCompleted,
  onScopeCompleted,
  scopeLocked,
  isReadyReturn,
  anyPairOutstanding,
  notStarted,
  starting,
  onStart,
  startBlockedReason,
  manualStart,
  showCollected,
  collecting,
  collected,
  onCollected,
  showReturn,
  returning,
  returned,
  onReturn,
  openRental,
  openClose,
  closeRental,
  showDelivered,
  delivering,
  delivered,
  onDelivered,
  failing,
  onFailed,
}: SubmitFooterProps) {
  const busy = saving || submitting || scopeCompleting || starting || collecting || returning || delivering || failing;
  // Submit stays locked while any workshop pair is still open. The Ready To
  // Return branch below is the exception — it renders its own always-enabled
  // Submit, because the collect-back leg IS the last outstanding pair.
  const submitLocked = anyPairOutstanding;
  return (
    <div className="sticky bottom-0 z-20 border-t border-[var(--color-warm-border)] bg-white/95 px-4 py-3 backdrop-blur">
      {submitError && (
        <p role="alert" className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {submitError}
        </p>
      )}
      {offlineFlash && (
        <p role="status" className="mb-2 text-center text-sm font-medium text-amber-700">
          Saved offline — will sync when back online.
        </p>
      )}
      {isCompleted ? (
        reopenStatus === 'PENDING' ? (
          // Amber banner — reopen request awaiting approval (matches the
          // warning Button tokens, kept readable at full opacity).
          <output
            className="chip-warning flex h-12 min-h-[48px] w-full items-center justify-center rounded-lg text-sm font-semibold uppercase tracking-[0.06em]"
          >
            Pending Approval
          </output>
        ) : (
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
        )
      ) : scopeLocked ? (
        // This CCR's visits are all done — nothing left for them to submit.
        // The job itself stays open for the other CCRs, so no Reopen here.
        <output className="chip-success flex min-h-[48px] w-full items-center justify-center rounded-lg px-3 py-2 text-center text-sm font-medium">
          Your job scope is completed — this form is read-only.
        </output>
      ) : notStarted && !submitError && !startBlockedReason && !manualStart ? (
        // The job starts itself when the page opens; show the in-flight state
        // instead of a Start button. If auto-start fails (or the replacement
        // decision blocks it), the manual Start branch below takes over —
        // as does manualStart (No. 1 SRT), whose open never starts the job.
        <Button type="button" size="lg" loading disabled className="w-full">
          Starting…
        </Button>
      ) : notStarted ? (
        // Not started — fields are locked; Start Job is the only forward
        // action. Save stays available so queued photos can still be kept.
        <div className="flex gap-2">
          <Button
            type="button"
            size="lg"
            variant="secondary"
            loading={saving}
            disabled={busy}
            className="flex-1"
            onClick={onSave}
          >
            {saving ? 'Saving…' : savedFlash ? 'Saved ✓' : 'Save'}
          </Button>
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
      ) : isReadyReturn ? (
        <ReadyReturnActions
          busy={busy}
          showCollected={showCollected}
          collecting={collecting}
          collected={collected}
          onCollected={onCollected}
          showScopeCompleted={showScopeCompleted}
          scopeCompleting={scopeCompleting}
          scopeCompleted={scopeCompleted}
          onScopeCompleted={onScopeCompleted}
          showReturn={showReturn}
          returning={returning}
          returned={returned}
          onReturn={onReturn}
          saving={saving}
          savedFlash={savedFlash}
          onSave={onSave}
          submitting={submitting}
          onSubmit={onSubmit}
        />
      ) : openRental ? (
        // Open Rental — delivering the vehicle IS the job, with Failed Job as
        // the escape hatch when the handover can't happen. The Open-Close leg
        // rides the same set: one press delivers and collects.
        <OpenRentalActions
          busy={busy}
          delivering={delivering}
          delivered={delivered}
          onDelivered={onDelivered}
          openClose={openClose}
          scopeCompleting={scopeCompleting}
          scopeCompleted={scopeCompleted}
          onScopeCompleted={onScopeCompleted}
          failing={failing}
          onFailed={onFailed}
        />
      ) : closeRental ? (
        // Close Rental — receiving the vehicle back IS the job. One action.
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
      ) : (
        // Working state — milestone chips (Delivered / Collected / Completed)
        // above Save + Submit Job. Open Rental: Delivered requires photos and
        // completes the visit (handler + server enforce it).
        <div className="flex flex-col gap-2">
          {(showDelivered || showCollected || showScopeCompleted) && (
            <div className="flex gap-2">
              {showDelivered && (
                <Button
                  type="button"
                  variant="secondary"
                  loading={delivering}
                  disabled={busy || delivered}
                  title={
                    delivered
                      ? 'Vehicle delivered on this visit'
                      : 'Mark the vehicle as delivered to the customer'
                  }
                  className="chip-info h-auto min-h-[44px] flex-1 whitespace-normal px-2 py-2 text-xs leading-tight"
                  onClick={onDelivered}
                >
                  {delivering ? 'Marking…' : delivered ? 'Delivered ✓' : 'Delivered'}
                </Button>
              )}
              {showCollected && (
                <Button
                  type="button"
                  variant="secondary"
                  loading={collecting}
                  disabled={busy || collected}
                  title={collected ? 'Vehicle collected for this visit' : 'Mark the vehicle as collected'}
                  className="chip-info h-auto min-h-[44px] flex-1 whitespace-normal px-2 py-2 text-xs leading-tight"
                  onClick={onCollected}
                >
                  {collecting ? 'Marking…' : collected ? 'Collected ✓' : 'Collected'}
                </Button>
              )}
              {showScopeCompleted && (
                <Button
                  type="button"
                  variant="secondary"
                  loading={scopeCompleting}
                  disabled={busy || scopeCompleted}
                  className="chip-success h-auto min-h-[44px] flex-1 whitespace-normal px-2 py-2 text-xs leading-tight"
                  onClick={onScopeCompleted}
                >
                  {scopeCompleting ? 'Marking…' : scopeCompleted ? 'Completed ✓' : 'Completed Job'}
                </Button>
              )}
            </div>
          )}
          <div className="flex gap-2">
            <Button
              type="button"
              size="lg"
              variant="secondary"
              loading={saving}
              disabled={busy}
              className="flex-1"
              onClick={onSave}
            >
              {saving ? 'Saving…' : savedFlash ? 'Saved ✓' : 'Save'}
            </Button>
            <Button
              type="submit"
              size="lg"
              loading={submitting}
              disabled={busy || submitLocked}
              title={submitLocked ? 'Workshop jobs still active — Submit unlocks when the CCE flags Ready To Return' : undefined}
              className="flex-1"
              onClick={onSubmit}
            >
              {submitting ? 'Submitting…' : 'Submit Job'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
