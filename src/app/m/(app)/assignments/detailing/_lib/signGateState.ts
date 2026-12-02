// The job page's sign-gate inputs, worked out from what the page can read:
// each voucher stage's sign state, this phone's queued signs, the gate per
// press, and a refusal's stage. Pure — the rules themselves live in
// `@/lib/jobMarking/signGates`.
import type { JobFacts, JobFormKind, JobStage } from '@/lib/jobMarking/jobVoucher';
import { signGate, type GateAction, type GateResult, type StageSignState } from '@/lib/jobMarking/signGates';
import type { QueuedItem } from '@/lib/offline/queue';
import { sectionOfSlot } from '@/lib/vehicleVouchers/sectionLocks';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
import type { ConditionsSection } from '@/app/m/(app)/voucher-forms/_components/condition/conditionApi';
import { voucherQueueState } from '@/app/m/(app)/voucher-forms/_components/voucherOfflineSign';

const GATE_ACTIONS: readonly GateAction[] = ['collected', 'delivered', 'return', 'submit'];

export interface StageReads {
  /** The voucher's conditions were read in this session. */
  loaded: boolean;
  /** The last conditions read failed. */
  error: boolean;
  sections: ReadonlyMap<string, ConditionsSection>;
  /** Stages with a sign still in this phone's queue. */
  queued: ReadonlySet<string>;
}

/**
 * Each stage's sign state: signed (locked on the server, or a sign queued on
 * this phone), unknown (conditions unreadable or not read, or the stage not
 * listed — the server's vehicle condition is off), else unsigned.
 */
export function stageSignStates(keys: readonly string[], r: StageReads): Record<string, StageSignState> {
  const stateOf = (key: string): StageSignState => {
    const section = r.sections.get(key);
    if (r.queued.has(key) || section?.locked) return 'signed';
    if (!r.loaded || r.error || !section) return 'unknown';
    return 'unsigned';
  };
  return Object.fromEntries(keys.map((key) => [key, stateOf(key)]));
}

/** The stages of `voucherId` with a sign still queued on this phone (set-aside signs excluded). */
export function queuedSignedSections(items: readonly QueuedItem[], voucherId: number, template: VoucherTemplate | null): Set<string> {
  if (!template) return new Set();
  const slots = Object.keys(voucherQueueState(items, voucherId).pendingSignatures);
  return new Set(slots.flatMap((slot) => sectionOfSlot(template, slot) ?? []));
}

export interface GateContext {
  kind: JobFormKind;
  facts: JobFacts;
  /** By sectionKey; an absent stage counts as unsigned (no voucher yet). */
  stageState: Record<string, StageSignState>;
}

const NO_GATE: GateResult = { missing: [], unknown: false, reason: null };

/**
 * Collected / Delivered hand the car over only on the visit that takes it
 * from the customer (`customerReadingPoint` = 'collection'); on a visit in
 * between (a later workshop visit, the RTR leg's pick-up at the workshop)
 * they are not gated — Submit still is. Rental legs keep their own rules.
 */
function handoverPress(action: GateAction, kind: GateContext['kind'], collectsFromCustomer: boolean): boolean {
  return collectsFromCustomer || kind === 'rental' || (action !== 'collected' && action !== 'delivered');
}

export function gatesOf(c: GateContext, replacementKept: boolean, collectsFromCustomer: boolean): Record<GateAction, GateResult> {
  const one = (action: GateAction) =>
    handoverPress(action, c.kind, collectsFromCustomer)
      ? signGate(action, { kind: c.kind, job: c.facts, replacementKept, rentalLeg: c.facts.visit?.rentalLeg ?? null, stageState: c.stageState })
      : NO_GATE;
  return Object.fromEntries(GATE_ACTIONS.map((action) => [action, one(action)])) as Record<GateAction, GateResult>;
}

/**
 * The first stage (in form order) a refusal names by its label — the server's
 * Submit refusal carries labels only; null when it names none.
 */
export function stageOfMessage(message: string, stages: readonly JobStage[]): string | null {
  return stages.find((s) => message.includes(s.label))?.sectionKey ?? null;
}
