import type { ComponentType } from 'react';
import { resolveFooterMode, type FooterMode } from '../_lib/submitFooterMode';
import OpenRentalActions from './OpenRentalActions';
import {
  AutoStartingAction,
  CloseRentalAction,
  CompletedPendingBanner,
  NotStartedActions,
  ReadyReturnActions,
  ReopenAction,
  ScopeLockedNotice,
  WorkingActions,
} from './SubmitFooterStates';
import type { FooterBodyProps, SubmitFooterProps } from './submitFooterProps';

export type { SubmitFooterProps } from './submitFooterProps';

/** Footer body per mode. Every body accepts the full `FooterBodyProps` (each
 *  picks the few it renders), so the footer selects one by mode and spreads
 *  the props through — no branch per state. */
const BODY_BY_MODE: Record<FooterMode, ComponentType<FooterBodyProps>> = {
  'completed-pending': CompletedPendingBanner,
  'completed-reopen': ReopenAction,
  'scope-locked': ScopeLockedNotice,
  'auto-starting': AutoStartingAction,
  'not-started': NotStartedActions,
  'ready-return': ReadyReturnActions,
  'open-rental': OpenRentalActions,
  'close-rental': CloseRentalAction,
  working: WorkingActions,
};

// react-doctor-disable-next-line react-doctor/no-many-boolean-props -- the flags mirror mutually exclusive server-driven job states (completed / not-started / ready-return) plus per-action busy bits; the footer is the single sticky action bar and a variant split would re-thread the same props through a coordinator
export default function SubmitFooter(props: SubmitFooterProps) {
  const { submitError, offlineFlash } = props;
  const busy =
    props.saving ||
    props.submitting ||
    props.scopeCompleting ||
    props.starting ||
    props.collecting ||
    props.returning ||
    props.delivering ||
    props.failing;
  const Body = BODY_BY_MODE[resolveFooterMode(props)];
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
      {props.departBar}
      <Body {...props} busy={busy} />
    </div>
  );
}
