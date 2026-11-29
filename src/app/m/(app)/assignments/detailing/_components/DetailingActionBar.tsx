'use client';

import type { ReactNode } from 'react';
import StickyActionBar, { type StickyPrimaryAction } from '@/components/mobile/kit/StickyActionBar';
import { TONE_NOTICE } from '@/components/mobile/kit/tone';
import { cn } from '@/lib/utils';
import { WORK_STATUS } from '@/lib/mobile/statusLanguage';
import type { NextActionPlan, OtherAction, PrimaryPlan, VisitActionKind } from '../_lib/nextAction';
import PreOpenBlockedCard, { PreOpenWarningNotice } from '@/components/mobile/PreOpenBlockedCard';
import FailedJobControl from './FailedJobControl';
import { CollectedChip, CompletedChip, DeliveredChip, DepartChip, ReturnChip, StartChip, SubmitChip } from './FooterActionButtons';

/** Per-action in-flight flags (any one set disables every control). */
export interface ActionBusy {
  saving: boolean;
  submitting: boolean;
  scopeCompleting: boolean;
  starting: boolean;
  /** Early Job Depart in flight (Start waits for it). */
  departing: boolean;
  collecting: boolean;
  returning: boolean;
  delivering: boolean;
  failing: boolean;
  reopening: boolean;
}

export interface ActionHandlers {
  onReopen: () => void;
  /** Early Job Depart — offline it queues with the tap time. */
  onDepart: () => void;
  onStart: () => void;
  onCollected: () => void;
  onDelivered: () => void;
  onReturn: () => void;
  onScopeCompleted: () => void;
  /** Submit Job behind the reading guards (the form's submit uses the same path). */
  onSubmit: () => void;
  onSave: () => void;
  onFailed: (reason: string) => void;
}

export interface ActionFeedback {
  submitError: string;
  offlineFlash: boolean;
  savedFlash: boolean;
  /** Required fields still blank — shown, never blocking (Submit validates). */
  requiredHint: string | null;
  /** Delivered refused by the pre-open guard — no override on the phone. */
  preOpenBlock?: string | null;
  /** Delivered went through in warn mode without a QC sign-off. */
  preOpenWarning?: string | null;
}

interface DetailingActionBarProps {
  plan: NextActionPlan;
  busy: ActionBusy;
  handlers: ActionHandlers;
  feedback: ActionFeedback;
  /** Open Rental leg — "Submit Job" is the visit's scope completion. */
  openRental: boolean;
  /** Early Job tag, Depart verdict (one steady live region) and Depart error. */
  departStatus?: ReactNode;
  /** Swap jobs: the replacement handover check offered on arrival. */
  replacementArrival?: ReactNode;
}

const PENDING_FLAG: Record<VisitActionKind, keyof ActionBusy> = {
  reopen: 'reopening',
  depart: 'departing',
  start: 'starting',
  collected: 'collecting',
  delivered: 'delivering',
  return: 'returning',
  'scope-completed': 'scopeCompleting',
  submit: 'submitting',
};

const BUSY_LABEL: Record<VisitActionKind, string> = {
  reopen: 'Requesting…',
  depart: 'Saving Depart…',
  start: 'Starting…',
  collected: 'Marking…',
  delivered: 'Marking…',
  return: 'Returning…',
  'scope-completed': 'Marking…',
  submit: 'Submitting…',
};

function primaryLabel(p: PrimaryPlan, pending: boolean, openRental: boolean): string {
  if (p.autoStarting) return 'Starting…';
  if (pending) return p.kind === 'scope-completed' && openRental ? 'Submitting…' : BUSY_LABEL[p.kind];
  if (!p.done) return p.label;
  if (p.kind === 'scope-completed') return openRental ? 'Submitted ✓' : 'Completed ✓';
  return `${p.label} ✓`;
}

function handlerFor(kind: VisitActionKind, h: ActionHandlers): StickyPrimaryAction['onClick'] {
  switch (kind) {
    case 'reopen':
      return h.onReopen;
    case 'depart':
      return h.onDepart;
    case 'start':
      return h.onStart;
    case 'collected':
      return h.onCollected;
    case 'delivered':
      return h.onDelivered;
    case 'return':
      return h.onReturn;
    case 'scope-completed':
      return h.onScopeCompleted;
    case 'submit':
      return h.onSubmit;
  }
}

function chipFor(o: OtherAction, busy: ActionBusy, anyBusy: boolean, h: ActionHandlers): ReactNode {
  switch (o.kind) {
    case 'depart':
      return <DepartChip key={o.kind} busy={anyBusy} pending={busy.departing} blocked={o.blocked} onClick={h.onDepart} />;
    case 'start':
      return <StartChip key={o.kind} busy={anyBusy} pending={busy.starting} blocked={o.blocked} onClick={h.onStart} />;
    case 'delivered':
      return <DeliveredChip key={o.kind} busy={anyBusy} pending={busy.delivering} done={o.done} onClick={h.onDelivered} />;
    case 'collected':
      return <CollectedChip key={o.kind} busy={anyBusy} pending={busy.collecting} done={o.done} onClick={h.onCollected} />;
    case 'scope-completed':
      return <CompletedChip key={o.kind} busy={anyBusy} pending={busy.scopeCompleting} done={o.done} onClick={h.onScopeCompleted} />;
    case 'return':
      return <ReturnChip key={o.kind} busy={anyBusy} pending={busy.returning} done={o.done} collected={!o.blocked} onClick={h.onReturn} />;
    case 'submit':
      return <SubmitChip key={o.kind} busy={anyBusy} pending={busy.submitting} onClick={h.onSubmit} />;
    default:
      return null;
  }
}

/** The less-common actions of this state as chips (same handlers as before). */
function OtherActions({ plan, busy, anyBusy, handlers }: { plan: NextActionPlan; busy: ActionBusy; anyBusy: boolean; handlers: ActionHandlers }) {
  if (plan.others.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      {/* Short phones: the pinned bar keeps the chips; the caption stays for screen readers. */}
      <p className="text-mobile-caption font-medium text-neutral-600 [@media(max-height:700px)]:sr-only">Also on this visit</p>
      <div className="flex gap-2">{plan.others.map((o) => chipFor(o, busy, anyBusy, handlers))}</div>
      {plan.others.map((o) =>
        o.blocked && o.reason ? (
          <p key={o.kind} className="text-mobile-caption font-medium text-[var(--status-warning-fg)]">{o.reason}</p>
        ) : null,
      )}
    </div>
  );
}

function showRequiredHint(plan: NextActionPlan, feedback: ActionFeedback): boolean {
  const p = plan.primary;
  return Boolean(
    feedback.requiredHint && p && (p.kind === 'submit' || p.kind === 'scope-completed') && !p.disabledReason && !p.done,
  );
}

function StatusLines({ plan, feedback }: { plan: NextActionPlan; feedback: ActionFeedback }) {
  return (
    <div className="flex flex-col gap-2">
      <PreOpenBlockedCard message={feedback.preOpenBlock ?? null} />
      <PreOpenWarningNotice message={feedback.preOpenWarning ?? null} />
      {feedback.submitError && (
        <p role="alert" className={cn('rounded-mobile-card border px-3 py-2 text-mobile-support', TONE_NOTICE.danger)}>
          {feedback.submitError}
        </p>
      )}
      {feedback.offlineFlash && (
        <p role="status" className="text-center font-medium text-[var(--status-warning-fg)]">
          {WORK_STATUS['saved-on-phone'].label} — waiting to send.
        </p>
      )}
      {plan.notice && (
        <output
          className={cn(
            'flex min-h-12 w-full items-center justify-center rounded-mobile-card border px-3 py-2 text-center text-mobile-support font-medium',
            TONE_NOTICE.success,
          )}
        >
          {plan.notice}
        </output>
      )}
      {showRequiredHint(plan, feedback) && (
        <p className="font-medium text-[var(--status-warning-fg)]">{feedback.requiredHint}</p>
      )}
    </div>
  );
}

const hasStatus = (plan: NextActionPlan, f: ActionFeedback) =>
  Boolean(f.submitError || f.preOpenBlock || f.preOpenWarning || f.offlineFlash || plan.notice || showRequiredHint(plan, f));

/**
 * The visit's sticky action bar: the ONE next action (with what it changes
 * and why it may be disabled), Save as the secondary where it existed, the
 * rest of the state's actions as small chips. Action sets per state come
 * from `deriveNextAction` (which keeps `resolveFooterMode`'s states).
 */
function DetailingActionBar({ plan, busy, handlers, feedback, openRental, departStatus, replacementArrival }: DetailingActionBarProps) {
  const anyBusy = Object.values(busy).some(Boolean);
  const p = plan.primary;
  const pending = p ? busy[PENDING_FLAG[p.kind]] : false;
  const primary: StickyPrimaryAction | null = p
    ? {
        label: primaryLabel(p, pending, openRental),
        onClick: handlerFor(p.kind, handlers),
        loading: pending || p.autoStarting === true,
        disabled: anyBusy || p.done || p.autoStarting === true,
        disabledReason: p.disabledReason,
        effect: p.effect,
      }
    : null;
  return (
    <StickyActionBar
      primary={primary}
      secondary={
        plan.save
          ? {
              label: busy.saving ? 'Saving…' : feedback.savedFlash ? 'Saved ✓' : 'Save',
              onClick: handlers.onSave,
              loading: busy.saving,
              disabled: anyBusy,
            }
          : null
      }
      status={hasStatus(plan, feedback) ? <StatusLines plan={plan} feedback={feedback} /> : null}
    >
      {departStatus}
      {replacementArrival}
      <OtherActions plan={plan} busy={busy} anyBusy={anyBusy} handlers={handlers} />
      {plan.failed && <FailedJobControl busy={anyBusy} failing={busy.failing} onFailed={handlers.onFailed} />}
    </StickyActionBar>
  );
}

/** Review mode (`?review=1`): no Save / Start — the contact number is the one action. */
function ReviewActionBar() {
  return (
    <StickyActionBar
      status={
        <p className="text-center font-medium text-neutral-600">
          Review only — nothing starts. Tap the contact number to call the customer.
        </p>
      }
    />
  );
}

/** The visit's bottom action area — read-only in review mode, working otherwise. */
export default function VisitActionArea({ reviewMode, ...props }: DetailingActionBarProps & { reviewMode: boolean }) {
  return reviewMode ? <ReviewActionBar /> : <DetailingActionBar {...props} />;
}
