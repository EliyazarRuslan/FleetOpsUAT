// What the Vehicle condition block shows, worked out from the job card, the
// job's voucher (if it has one yet) and the voucher's condition data. Pure.
import {
  closedStageLine,
  currentStageKey,
  jobFormKind,
  jobStages,
  REPLACEMENT_STAGE_KEYS,
  stageOpen,
  stageVoucherLeg,
  type JobFacts,
  type JobStage,
  type JobVoucherRef,
} from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { DiagramType, SectionConditionSpec } from '@/lib/vehicleCondition/types';
import type { RentalLeg } from '@/lib/vehicleVouchers/rentalLegs';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
import type { MarkView } from '@/app/m/(app)/voucher-forms/_components/condition/markModel';
import type { VoucherConditions } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { stageSummary, type StageSummary } from './jobConditionSummary';

export interface JobConditionInput {
  card: DetailingCard;
  facts: JobFacts;
  voucher: JobVoucherRef | null;
  template: VoucherTemplate | null;
  data: VoucherConditions;
  /** The caller is only viewing this job (not on it). */
  viewerOnly: boolean;
  /** The chip the driver tapped, if any. */
  chosenKey: string | null;
  /** A rental leg's own block: before its voucher, only that leg's stage. */
  leg?: RentalLeg;
}

export interface JobConditionView {
  stages: JobStage[];
  /**
   * Stages that cannot be picked yet: a return stage before the job reaches it
   * (rental: no Close Rental visit; other jobs: not marked RTR) with nothing
   * recorded on it. One already recorded stays open to look at.
   */
  closedKeys: ReadonlySet<string>;
  /** The selected stage: the tapped chip, else the stage the job is at. */
  stage: JobStage | null;
  /** The selected stage's condition block on the voucher's form. */
  spec: SectionConditionSpec | null;
  /** Viewer, issued voucher or signed stage: look, do not change. */
  readOnly: boolean;
  /** Plate shown in the sheet for the selected stage. */
  plate: string;
  /** Mark damage / View marks is shown — a viewer never starts a voucher; with one they may look at the marks. */
  showButton: boolean;
  /** No new damage is offered: an editable stage with nothing on it yet — no condition, no phone draft, no signature. */
  offersNoNewDamage: boolean;
}

/**
 * Before a voucher: the job's stages (a leg's block: that leg's). After: those
 * its form (always of the job's kind) has a condition block for — one stage on
 * a one-leg rental voucher, both on an old two-section one.
 */
function stagesFor(voucher: JobVoucherRef | null, template: VoucherTemplate | null, facts: JobFacts, leg?: RentalLeg): JobStage[] {
  const stages = jobStages(jobFormKind(facts), facts);
  if (!voucher) return leg ? stages.filter((s) => stageVoucherLeg(s.sectionKey) === leg) : stages;
  return stages.filter((s) => template?.sections.some((t) => t.key === s.sectionKey && t.condition));
}

function plateOf(stage: JobStage, card: DetailingCard, data: VoucherConditions): string {
  const known = data.prefill.get(stage.sectionKey)?.vehicleNumber ?? data.conditions.get(stage.sectionKey)?.condition?.vehicleNumber;
  const fromJob = REPLACEMENT_STAGE_KEYS.has(stage.sectionKey) ? card.replacementVehicle : card.vehicleNumber;
  return known || fromJob || '';
}

function offersNoNewDamage(stage: JobStage, voucher: JobVoucherRef | null, data: VoucherConditions): boolean {
  if (!voucher) return true;
  const section = data.conditions.get(stage.sectionKey);
  return !data.loading && section != null && section.condition == null && !data.drafts.has(stage.sectionKey);
}

/** One stage's chip line, from the same data the buttons and the sheet read. */
export function chipSummary(data: VoucherConditions, sectionKey: string): StageSummary {
  return stageSummary(data.conditions.get(sectionKey) ?? null, data.drafts.get(sectionKey) ?? null, data.error);
}

/** {@link JobConditionView.closedKeys}. */
function closedStageKeys(stages: readonly JobStage[], facts: JobFacts, data: VoucherConditions): Set<string> {
  return new Set(stages
    .filter((s) => !stageOpen(s, facts) && chipSummary(data, s.sectionKey).state === 'none')
    .map((s) => s.sectionKey));
}

/** The chip line: a closed stage says when it opens. */
export function stageChipSummary(view: JobConditionView, facts: JobFacts, data: VoucherConditions, sectionKey: string): StageSummary {
  return view.closedKeys.has(sectionKey) ? { state: 'none', line: closedStageLine(facts) } : chipSummary(data, sectionKey);
}

/** A mark as the block's small drawing needs it. */
export type DrawnMark = Pick<MarkView, 'id' | 'view' | 'x' | 'y' | 'status' | 'severity'>;

export interface StageDrawing {
  /** The vehicle's body outline; null = not known yet, nothing is drawn. */
  diagramType: DiagramType | null;
  marks: readonly DrawnMark[];
}

/**
 * One stage's small drawing: the marks the chip counts — the server
 * condition's, else the phone draft's, else those carried from the vehicle's
 * last record (as "already there") — on the condition's diagram, else the
 * prefill's.
 */
export function stageDrawing(data: VoucherConditions, sectionKey: string): StageDrawing {
  const section = data.conditions.get(sectionKey);
  const condition = section?.condition ?? null;
  const diagramType = condition?.diagramType ?? data.prefill.get(sectionKey)?.diagramType ?? null;
  const draft = data.drafts.get(sectionKey);
  if (condition) return { diagramType, marks: condition.marks };
  if (draft) return { diagramType, marks: draft.payload.marks };
  const carried = (section?.baseline?.marks ?? []).filter((m) => m.status !== 'RESOLVED');
  return { diagramType, marks: carried.map((m) => ({ ...m, status: 'PRE_EXISTING' as const })) };
}

export function jobConditionView(input: JobConditionInput): JobConditionView {
  const { card, facts, voucher, template, data, viewerOnly, chosenKey, leg } = input;
  const stages = stagesFor(voucher, template, facts, leg);
  const closedKeys = closedStageKeys(stages, facts, data);
  const open = stages.filter((s) => !closedKeys.has(s.sectionKey));
  const nowKey = currentStageKey(stages, facts);
  const stage = open.find((s) => s.sectionKey === chosenKey) ?? open.find((s) => s.sectionKey === nowKey) ?? open[0] ?? null;
  const base = { stages, closedKeys, stage, spec: null, plate: '', showButton: false, offersNoNewDamage: false };
  if (!stage) return { ...base, readOnly: viewerOnly };
  const locked = data.conditions.get(stage.sectionKey)?.locked === true;
  const readOnly = viewerOnly || (voucher != null && voucher.status !== 'DRAFT') || locked;
  return {
    ...base,
    spec: template?.sections.find((s) => s.key === stage.sectionKey)?.condition ?? null,
    readOnly,
    plate: plateOf(stage, card, data),
    showButton: voucher != null || !viewerOnly,
    offersNoNewDamage: !readOnly && offersNoNewDamage(stage, voucher, data),
  };
}
