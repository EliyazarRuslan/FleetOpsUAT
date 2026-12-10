'use client';

import { useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { jobMarkingEnabledInBrowserBundle } from '@/lib/jobMarking/flag';
import {
  currentStageKey,
  formKindOf,
  jobFormKind,
  jobStages,
  stageVoucherLeg,
  visitRentalLegs,
  type JobFacts,
  type JobStage,
} from '@/lib/jobMarking/jobVoucher';
import type { RentalLeg } from '@/lib/vehicleVouchers/rentalLegs';
import type { GateAction, GateResult } from '@/lib/jobMarking/signGates';
import type { DetailingCard } from '@/lib/mobile/types';
import type { QueuedItem } from '@/lib/offline/queue';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import { conditionEnabled } from '@/lib/vehicleCondition/flag';
import { useVoucherConditions, type VoucherConditions } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { findVoucherTemplate, type PrefillOutcome } from '@/app/m/(app)/voucher-forms/_components/formHelpers';
import { conditionsLoaded } from '../_components/condition/conditionQueries';
import { jobFactsOf } from '../_components/condition/jobFacts';
import { chipSummary } from '../_components/condition/jobConditionView';
import { gatesOf, queuedSignedSections, stageOfMessage, stageSignStates, type GateContext } from './signGateState';
import { useJobVoucher, type JobVoucherState } from './useJobVoucher';
import { useBackToBackPartner } from './useBackToBackPartner';
import {
  B_JOB_GATE_KEY,
  B_JOB_STAGE_KEY,
  B_JOB_STAGE_LABEL,
  backToBackLinksOf,
  withBJobStage,
  withWaivedStages,
  type BackToBackLinks,
} from '@/lib/backToBack/signRules';
import type { StageSignState } from '@/lib/jobMarking/signGates';

export interface UseSignGatesArgs {
  /** The job card with the page's live visits (they follow Collected / Return this session). */
  card: DetailingCard | null;
  ccrName: string;
  /** The SRT's live Vehicle outcome pick (decides the recovery's form, as in the condition block). */
  outcome: PrefillOutcome | null;
  /** The visit is filed — same as the condition block's `locked`. */
  locked: boolean;
  /** The caller is working this visit now (started, not filed, not review / viewer). */
  active: boolean;
  replacement: {
    /** The replacement stays with the customer on this visit (card, pair or declared this session). */
    kept: boolean;
    /** It may still be declared staying out at the press (the Return check offers it). */
    undecided: boolean;
  };
  /**
   * This visit takes the car from the customer (`customerReadingPoint` =
   * 'collection'): only then do Collected / Delivered wait for the collection
   * stages (rental legs keep their own rules; Submit always checks).
   */
  collectsFromCustomer: boolean;
  /** A refused press: shown where the page shows its action errors. */
  onRefused: (reason: string) => void;
}

/** Where "go and sign it" leads: the job's voucher, or — none yet — the marking on this page. */
export type StageLinkTarget = { kind: 'voucher'; voucherId: number } | { kind: 'marking' };

/** A gate stage on ANOTHER job's voucher (Back-To-Back: Vehicle B · In on the B job). */
export interface ForeignStage {
  jobId: string;
  /** The B job's voucher; null = none yet (the link opens the B job instead). */
  voucherId: number | null;
  /** The section on that voucher. */
  sectionKey: string;
}

export interface SignGates {
  /** Per press, for the action bar; undefined = no gating (off, or a first load still under way). */
  gates: Partial<Record<GateAction, GateResult>> | undefined;
  /** The current hand-over's stage has nothing recorded yet — the Vehicle section asks for it. */
  stageUnmarked: boolean;
  voucherId: number | null;
  linkTarget: StageLinkTarget | null;
  /**
   * Press-time check: why `action` is refused now, or null. `replacementKept`
   * = what the press learned (the Return check's stays-out answer); default
   * = the button's own view.
   */
  refusal: (action: GateAction, replacementKept?: boolean) => string | null;
  /** Wraps a press: re-checks the gate when pressed and refuses it via `onRefused`, else runs it. */
  guard: (action: GateAction, run: () => void, replacementKept?: boolean) => () => void;
  /** The server's Submit refusal (409 SIGNATURES_MISSING): shown via `onRefused`, linked to the first stage it names. */
  refuseFromServer: (message: string) => void;
  /** The stage to link under the page's `error` when that error is a refusal from here; else null. */
  errorStage: (error: string) => string | null;
  /** Gate stage keys that live on another job's voucher (Back-To-Back), for the stage links. */
  foreignStages: Readonly<Record<string, ForeignStage>>;
}

/** What the gates were judged from; 'loading' = a first read still under way (judge nothing yet). */
interface Judged {
  context: GateContext;
  stageUnmarked: boolean;
  linkTarget: StageLinkTarget | null;
}

interface JudgeInput {
  qc: QueryClient;
  facts: JobFacts;
  voucherState: JobVoucherState;
  data: VoucherConditions;
  items: readonly QueuedItem[];
}

/** One voucher's reads: the job's one voucher, or one rental leg's (`leg`). */
interface VoucherReads {
  leg: RentalLeg | undefined;
  voucherState: JobVoucherState;
  voucherId: number | null;
  data: VoucherConditions;
  conflict: string | null;
}

const keysOf = (stages: readonly JobStage[]) => stages.map((s) => s.sectionKey);

/** The job's voucher is known: judge its stages from the conditions read (a plain first load judges nothing). */
function judgeVoucher(i: JudgeInput, voucherId: number, voucherType: string): Judged | 'loading' | null {
  const kind = formKindOf(voucherType);
  if (!kind) return null;
  const id = String(voucherId);
  const loaded = conditionsLoaded(i.qc, id);
  if (!loaded && !i.data.error && !i.data.paused) return 'loading';
  const stages = jobStages(kind, i.facts);
  const queued = queuedSignedSections(i.items, voucherId, findVoucherTemplate(voucherType));
  const stageState = stageSignStates(keysOf(stages), { loaded, error: i.data.error, sections: i.data.conditions, queued });
  const current = currentStageKey(stages, i.facts);
  // A stage the read list does not hold is unknown to the gate — and not "unmarked" either.
  const listed = loaded && !i.data.error && current !== null && i.data.conditions.has(current);
  return {
    context: { kind, facts: i.facts, stageState },
    stageUnmarked: listed && current !== null && chipSummary(i.data, current).state === 'none',
    linkTarget: { kind: 'voucher', voucherId },
  };
}

/** Gates from the voucher lookup: none yet = nothing signed; unreachable = nothing known. */
function judge(i: JudgeInput): Judged | 'loading' | null {
  const s = i.voucherState;
  if (s.kind === 'off') return null;
  if (s.kind === 'loading') return 'loading';
  if (s.kind === 'ready') return judgeVoucher(i, s.voucher.id, s.voucher.voucherType);
  const kind = jobFormKind(i.facts);
  const stages = jobStages(kind, i.facts);
  if (s.kind === 'unreachable') {
    const stageState = stageSignStates(keysOf(stages), { loaded: false, error: true, sections: new Map(), queued: new Set() });
    return { context: { kind, facts: i.facts, stageState }, stageUnmarked: false, linkTarget: null };
  }
  return {
    context: { kind, facts: i.facts, stageState: {} },
    stageUnmarked: currentStageKey(stages, i.facts) !== null,
    linkTarget: { kind: 'marking' },
  };
}

interface Refused {
  message: string;
  stage: string | null;
}

/** The Back-To-Back side of the gates: this job's links and the B job's Customer car · In. */
interface BackToBackGateInput {
  links: BackToBackLinks;
  bStage: StageSignState;
  bVoucherId: number | null;
}

/** The single-job gates with the Back-To-Back rules on top (signRules): waived stages, then R's Submit needing B. */
function gatesWithBackToBack(
  context: GateContext,
  kept: boolean,
  collectsFromCustomer: boolean,
  b: BackToBackGateInput,
): Record<GateAction, GateResult> {
  const own = gatesOf({ ...context, stageState: withWaivedStages(context.stageState, b.links) }, kept, collectsFromCustomer);
  return Object.fromEntries(
    (Object.keys(own) as GateAction[]).map((action) => [action, withBJobStage(action, own[action], b.links, b.bStage)]),
  ) as Record<GateAction, GateResult>;
}

function foreignStagesOf(b: BackToBackGateInput): Record<string, ForeignStage> {
  if (!b.links.bJobId) return {};
  return { [B_JOB_GATE_KEY]: { jobId: b.links.bJobId, voucherId: b.bVoucherId, sectionKey: B_JOB_STAGE_KEY } };
}

interface AssembleInput {
  a: UseSignGatesArgs;
  backToBack: BackToBackGateInput;
  /** What was judged; null = no gating (off, or a first read still under way). */
  ready: Judged | null;
  /** The stages a server refusal's labels are looked up in. */
  linkStages: readonly JobStage[];
  voucherId: number | null;
  refused: Refused | null;
  setRefused: (r: Refused) => void;
}

/** The hook's answer from what was judged. Ungated presses always run. */
function assemble({ a, backToBack, ready, linkStages, voucherId, refused, setRefused }: AssembleInput): SignGates {
  const shownKept = a.replacement.kept || a.replacement.undecided;
  const gateFor = (action: GateAction, kept?: boolean): GateResult | null => {
    if (!ready) return null;
    const keptNow = kept === undefined ? shownKept : kept || a.replacement.kept;
    return gatesWithBackToBack(ready.context, keptNow, a.collectsFromCustomer, backToBack)[action];
  };
  const refuse = (message: string, stage: string | null) => {
    setRefused({ message, stage });
    a.onRefused(message);
  };
  return {
    gates: ready ? gatesWithBackToBack(ready.context, shownKept, a.collectsFromCustomer, backToBack) : undefined,
    stageUnmarked: ready?.stageUnmarked ?? false,
    voucherId,
    linkTarget: ready?.linkTarget ?? null,
    refusal: (action, kept) => gateFor(action, kept)?.reason ?? null,
    guard: (action, run, kept) => () => {
      const gate = gateFor(action, kept);
      if (gate?.reason) refuse(gate.reason, gate.missing[0]?.sectionKey ?? null);
      else run();
    },
    refuseFromServer: (message) => refuse(message, stageOfMessage(message, linkStages)),
    errorStage: (error) => (refused?.message === error ? refused.stage : null),
    foreignStages: foreignStagesOf(backToBack),
  };
}

/** One voucher and its conditions — `card` null = not needed (nothing is asked). */
function useVoucherReads(a: UseSignGatesArgs, card: DetailingCard | null, leg: RentalLeg | undefined): VoucherReads {
  const { state, conflict } = useJobVoucher(card, a.ccrName, a.outcome, { locked: a.locked, leg });
  const voucher = state.kind === 'ready' ? state.voucher : null;
  const template = voucher ? findVoucherTemplate(voucher.voucherType) : null;
  const data = useVoucherConditions(voucher ? String(voucher.id) : '', template);
  return { leg, voucherState: state, voucherId: voucher?.id ?? null, data, conflict };
}

/** The rental legs the caller's visit works (each on its own voucher); none on any other job. */
function legsOf(card: DetailingCard | null, outcome: PrefillOutcome | null): RentalLeg[] {
  const facts = card ? jobFactsOf(card, outcome?.code ?? null) : null;
  return facts && jobFormKind(facts) === 'rental' ? visitRentalLegs(facts) : [];
}

/**
 * The job's voucher — on a rental visit, each leg's — its conditions and this
 * phone's queue: the same reads as the Vehicle condition blocks.
 */
function useGateReads(a: UseSignGatesArgs) {
  const legs = legsOf(a.card, a.outcome);
  const first = useVoucherReads(a, a.card, legs[0]);
  // Always called (hook order); asks nothing unless the visit works a second leg.
  const second = useVoucherReads(a, legs.length > 1 ? a.card : null, legs[1]);
  const { items } = useOfflineQueue();
  const vouchers = legs.length > 1 ? [first, second] : [first];
  return { vouchers, voucherId: first.voucherId, items, conflict: first.conflict };
}

/** A leg's reads judge only that leg's stage; the job's one voucher judges them all. */
const ownsStage = (leg: RentalLeg | undefined, sectionKey: string): boolean => !leg || stageVoucherLeg(sectionKey) === leg;

const sameTarget = (a: StageLinkTarget | null, b: StageLinkTarget | null): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Each voucher's judgement, one context: the stages by key from the voucher
 * holding them. The current stage's voucher says whether it is unmarked; a
 * refusal links to the one voucher — or, two vouchers, to the marking on this
 * page, where both blocks are.
 */
function mergeJudged(facts: JobFacts, parts: readonly { leg: RentalLeg | undefined; judged: Judged }[]): Judged {
  const [head] = parts;
  const stageState = Object.fromEntries(
    parts.flatMap(({ leg, judged }) => Object.entries(judged.context.stageState).filter(([key]) => ownsStage(leg, key))),
  );
  const current = currentStageKey(jobStages(head.judged.context.kind, facts), facts);
  const owner = parts.find((p) => current !== null && ownsStage(p.leg, current)) ?? head;
  const targets = parts.map((p) => p.judged.linkTarget);
  const linkTarget = targets.every((t) => sameTarget(t, targets[0])) ? targets[0] : { kind: 'marking' as const };
  return { context: { ...head.judged.context, stageState }, stageUnmarked: owner.judged.stageUnmarked, linkTarget };
}

/**
 * Judge the gates when they apply: flags on, a live visit, a card — and no
 * refused switch (the other recovery form is already signed or marked, so
 * this form's voucher can never be made; the server passes it the same way).
 */
function judgeIfOn(qc: QueryClient, a: UseSignGatesArgs, facts: JobFacts | null, reads: ReturnType<typeof useGateReads>): Judged | null {
  const on = jobMarkingEnabledInBrowserBundle() && conditionEnabled() && a.active;
  if (!on || !facts || reads.conflict) return null;
  const parts: { leg: RentalLeg | undefined; judged: Judged }[] = [];
  for (const v of reads.vouchers) {
    const judged = judge({ qc, facts, voucherState: v.voucherState, data: v.data, items: reads.items });
    // Off, or a first read still under way, on any voucher: judge nothing yet.
    if (judged === null || judged === 'loading') return null;
    parts.push({ leg: v.leg, judged });
  }
  return mergeJudged(facts, parts);
}

/** The stages of the job's form (the judged one when known), for naming a server refusal's stage. */
function stagesForLinks(ready: Judged | null, facts: JobFacts | null, links: BackToBackLinks): JobStage[] {
  const own = ready ? jobStages(ready.context.kind, ready.context.facts) : facts ? jobStages(jobFormKind(facts), facts) : [];
  // A server refusal naming "Vehicle B · In" links to the B job's voucher.
  return links.bJobId ? [...own, { sectionKey: B_JOB_GATE_KEY, label: B_JOB_STAGE_LABEL, moment: 'collection' }] : own;
}

/**
 * The job page's voucher sign gates (rules: `@/lib/jobMarking/signGates`),
 * fed from the job voucher's conditions and this phone's queued signs. Reads
 * the same queries as the Vehicle condition block (shared cache, no extra
 * requests). Off — and the page behaves as before — unless job marking and
 * vehicle condition are on and the visit is live. No voucher yet blocks
 * (nothing is signed); an unreachable read never blocks (soft notice); a
 * plain first load judges nothing yet (presses run).
 */
export function useSignGates(a: UseSignGatesArgs): SignGates {
  const qc = useQueryClient();
  const [refused, setRefused] = useState<Refused | null>(null);
  const reads = useGateReads(a);
  const facts = a.card ? jobFactsOf(a.card, a.outcome?.code ?? null) : null;
  const ready = judgeIfOn(qc, a, facts, reads);
  // Back-To-Back (signRules): R's job also reads the B job's Customer car · In.
  const links = backToBackLinksOf(a.card);
  const partner = useBackToBackPartner(links.bJobId, ready !== null, reads.items);
  const backToBack = { links, bStage: partner.bStage, bVoucherId: partner.voucherId };
  return assemble({
    a, backToBack, ready, linkStages: stagesForLinks(ready, facts, links), voucherId: reads.voucherId, refused, setRefused,
  });
}
