// What the Vehicle condition block shows, worked out from the job card, the
// job's voucher (if it has one yet) and the voucher's condition data. Pure.
import {
  currentStageKey,
  jobFormKind,
  jobStages,
  REPLACEMENT_STAGE_KEYS,
  type JobFacts,
  type JobStage,
  type JobVoucherRef,
} from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { SectionConditionSpec } from '@/lib/vehicleCondition/types';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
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
}

export interface JobConditionView {
  stages: JobStage[];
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

/** Before a voucher: the job's stages. After: those its form (always of the job's kind) has a condition block for. */
function stagesFor(voucher: JobVoucherRef | null, template: VoucherTemplate | null, facts: JobFacts): JobStage[] {
  const stages = jobStages(jobFormKind(facts), facts);
  if (!voucher) return stages;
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

export function jobConditionView(input: JobConditionInput): JobConditionView {
  const { card, facts, voucher, template, data, viewerOnly, chosenKey } = input;
  const stages = stagesFor(voucher, template, facts);
  const nowKey = currentStageKey(stages, facts);
  const stage = stages.find((s) => s.sectionKey === chosenKey) ?? stages.find((s) => s.sectionKey === nowKey) ?? stages[0] ?? null;
  const base = { stages, stage, spec: null, plate: '', showButton: false, offersNoNewDamage: false };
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
