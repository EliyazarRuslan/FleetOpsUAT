// Back-To-Back sign rules that reach across jobs (context 2026-12-02, progress
// ruling b). Pure and client-safe: the job page (useSignGates) and the server
// Submit backstop (jobMarking/signatureCheck) both apply them on top of the
// single-job rules in `@/lib/jobMarking/signGates`, which stay unchanged.
//   (a) R's job: Submit also waits for the B job's Customer car · In.
//   (b) A B job: Replacement · Out is not asked — A went out on the parent job.
// Labels: R = customer car back from workshop; A = replacement with the
// customer; B = customer's other leased car collected instead.
import { exchangeStageKey } from '@/lib/jobMarking/jobVoucher';
import { gateReason, type GateAction, type GateResult, type StageSignState } from '@/lib/jobMarking/signGates';

/** How a job is tied to a Back-To-Back (fc_back_to_back, rows not UNDONE). */
export interface BackToBackLinks {
  /** This job is the B job of a Back-To-Back: the job A was handed out on (the ledger row's source). */
  parentJobId: string | null;
  /** This job is the source (R's job) of a Back-To-Back: the B job it created. */
  bJobId: string | null;
}

export const NO_BACK_TO_BACK_LINKS: BackToBackLinks = { parentJobId: null, bJobId: null };

export type BackToBackRole = 'source' | 'b-job';

/** The card fields the links are read from (absent on older cached cards). */
export interface BackToBackCardFields {
  backToBackParentJobId?: string | null;
  backToBackBJobId?: string | null;
}

const idOrNull = (v: string | null | undefined): string | null => (v ?? '').trim() || null;

export function backToBackLinksOf(card: BackToBackCardFields | null | undefined): BackToBackLinks {
  return { parentJobId: idOrNull(card?.backToBackParentJobId), bJobId: idOrNull(card?.backToBackBJobId) };
}

/**
 * One role for display: 'source' when the job started a Back-To-Back, else
 * 'b-job'. A chained job (a B job that did its own Back-To-Back) is both —
 * the rules read the two links separately.
 */
export function backToBackRoleOf(links: BackToBackLinks): BackToBackRole | null {
  if (links.bJobId) return 'source';
  return links.parentJobId ? 'b-job' : null;
}

/** The B job's stage R's Submit waits for: the B car taken in. */
export const B_JOB_STAGE_KEY = exchangeStageKey('customer', 'collection');
export const B_JOB_STAGE_LABEL = 'Vehicle B · In';
/** The gate's own key for it — never confused with R's own Customer car · In. */
export const B_JOB_GATE_KEY = `back-to-back-b:${B_JOB_STAGE_KEY}`;

/** Stages a B job does not ask: its Replacement · Out (A went out on the parent job). */
export function waivedStageKeys(links: BackToBackLinks): ReadonlySet<string> {
  return links.parentJobId ? new Set([exchangeStageKey('replacement', 'collection')]) : new Set();
}

/** The stage states with every waived stage counted as signed (gate input only — never shown). */
export function withWaivedStages(
  stageState: Readonly<Record<string, StageSignState>>,
  links: BackToBackLinks,
): Record<string, StageSignState> {
  const waived = waivedStageKeys(links);
  return { ...stageState, ...Object.fromEntries([...waived].map((key) => [key, 'signed' as const])) };
}

/**
 * R's Submit gate with the B job's Customer car · In added: unsigned adds it
 * to the missing list (reason "Vehicle B · In not signed"); unknown never
 * blocks (soft, like an unreadable stage of R's own voucher). Every other
 * press, and a job with no B job, keeps its gate as it is.
 */
export function withBJobStage(
  action: GateAction,
  gate: GateResult,
  links: BackToBackLinks,
  bStage: StageSignState,
): GateResult {
  if (action !== 'submit' || !links.bJobId || bStage === 'signed') return gate;
  if (bStage === 'unknown') return { ...gate, unknown: true };
  const missing = [...gate.missing, { sectionKey: B_JOB_GATE_KEY, label: B_JOB_STAGE_LABEL }];
  return { missing, unknown: gate.unknown, reason: gateReason(missing) };
}
