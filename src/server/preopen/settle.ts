// What a hand-over route does about pre-open once the hand-over is recorded
// (plan Tasks 4.4, 4.5, 4.7). One rule for every hand-over point — web and
// mobile check-out, web and mobile exchange, mobile Delivered:
//   - CLEAR (flag off, schema absent, not a rental leg) and SAME_HANDOVER: nothing;
//   - warn mode: a WARN_HANDOVER event — the car left without a valid sign-off.
//     The guard reads it back, so a check still in prep at that moment cannot
//     be signed afterwards and read as covering a later hand-over, even where
//     the hand-over wrote no rental event (Delivered);
//   - otherwise: the QC pass is consumed (kind OVERRIDE when a manager
//     overrode the block; the phone has no override).
// Neither call throws.
import type { ConsumedKind } from '@/lib/preopen/types';
import { consumePreOpen } from './consume';
import type { PreopenActor } from './events';
import { recordPreOpenWarning, type PreOpenGuard } from './guard';

export interface HandoverSettlement {
  /** Screen / endpoint, for the audit trail: "Rental check-out", "Mobile Delivered"… */
  where: string;
  /** The vehicle handed over. */
  plate: string | null;
  /** This hand-over's own key: `event:<id>`, `exchange:<ref>`, `job:<id>`. */
  ref: string;
  /** Use the guard's verified `job:<id>` key instead of `ref` when it has one (never for an exchange). */
  jobKeyed?: boolean;
  /** How the pass is consumed when nothing was overridden. */
  kind: Exclude<ConsumedKind, 'OVERRIDE'>;
  actor: PreopenActor;
}

export async function settlePreOpenHandover(guard: PreOpenGuard, s: HandoverSettlement): Promise<void> {
  if (!guard.ok || !guard.state || guard.state.kind === 'SAME_HANDOVER') return;
  const ref = (s.jobKeyed ? guard.handoverRef : null) ?? s.ref;
  if (guard.mode === 'warn') {
    await recordPreOpenWarning(guard, s.actor, { where: s.where, ref }, { handedOver: true });
    return;
  }
  await consumePreOpen({
    plate: s.plate, kind: guard.override ? 'OVERRIDE' : s.kind, ref, actor: s.actor, guardKind: guard.state.kind,
  });
}
