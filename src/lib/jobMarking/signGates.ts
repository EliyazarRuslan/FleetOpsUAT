/**
 * Sign gates — which voucher stages must be marked and signed before a CCR
 * phone action (Collected / Delivered / Return / Submit). Pure rules shared by
 * the job page and the server Submit check; client-safe. Callers check the
 * feature flags: this module does not.
 */
import { jobStages, REPLACEMENT_STAGE_KEYS, stageOpen, type JobFacts, type JobFormKind, type JobStage } from './jobVoucher';

export type GateAction = 'collected' | 'delivered' | 'return' | 'submit';
export type StageSignState = 'signed' | 'unsigned' | 'unknown';

export interface SignGateInput {
  kind: JobFormKind;
  job: JobFacts;
  /** The replacement stays with the customer on this visit. */
  replacementKept: boolean;
  rentalLeg: 'open' | 'close' | null;
  /** Sign state by sectionKey; an absent stage counts as unsigned. */
  stageState: Readonly<Record<string, StageSignState>>;
}

export interface GateStage {
  sectionKey: string;
  label: string;
}

export interface GateResult {
  missing: GateStage[];
  unknown: boolean;
  reason: string | null;
}

type Rules = Omit<SignGateInput, 'stageState'>;

/**
 * A rental job's stages by leg: the open leg is its collection-moment stage,
 * the close leg its return-moment one. An Open-Close trip (open leg) takes the
 * old car back on the same visit, so Submit needs both; Delivered only the open.
 */
function rentalStages(stages: readonly JobStage[], leg: Rules['rentalLeg'], openClose: boolean): JobStage[] {
  if (leg === null) return [];
  if (leg === 'open' && openClose) return [...stages];
  return stages.filter((s) => s.moment === (leg === 'open' ? 'collection' : 'return'));
}

function wantedStages(action: GateAction, stages: readonly JobStage[], i: Rules): JobStage[] {
  if (i.kind === 'rental') {
    const openClose = i.job.visit?.openClose === true;
    if (action === 'collected') return i.rentalLeg === 'close' ? rentalStages(stages, 'close', false) : [];
    if (action === 'delivered') return i.rentalLeg === 'open' ? rentalStages(stages, 'open', false) : [];
    if (action === 'submit') return rentalStages(stages, i.rentalLeg, openClose);
    return [];
  }
  const collection = stages.filter((s) => s.moment === 'collection');
  const returns = stages.filter(
    (s) => s.moment === 'return' && !(i.replacementKept && REPLACEMENT_STAGE_KEYS.has(s.sectionKey)),
  );
  if (action === 'return') return returns;
  if (action === 'submit') return [...collection, ...returns.filter((s) => stageOpen(s, i.job))];
  return collection;
}

/** The stages that must be signed before `action`, in jobStages order. */
export function requiredStagesFor(action: GateAction, i: Rules): GateStage[] {
  if (i.kind === 'breakdown') return [];
  return wantedStages(action, jobStages(i.kind, i.job), i).map(({ sectionKey, label }) => ({ sectionKey, label }));
}

export function gateReason(missing: readonly { label: string }[]): string | null {
  if (missing.length === 0) return null;
  const labels = missing.map((m) => m.label);
  return labels.length === 1 ? `${labels[0]} not signed` : `Sign on the voucher first: ${labels.join(', ')}`;
}

export function signGate(action: GateAction, i: SignGateInput): GateResult {
  const required = requiredStagesFor(action, i);
  const stateOf = (key: string): StageSignState => i.stageState[key] ?? 'unsigned';
  const missing = required.filter((s) => stateOf(s.sectionKey) === 'unsigned');
  const unknown = required.some((s) => stateOf(s.sectionKey) === 'unknown');
  return { missing, unknown, reason: gateReason(missing) };
}
