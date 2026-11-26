'use client';

import { useRef, useState } from 'react';
import type { JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { VoucherTypeId } from '@/lib/vehicleVouchers/types';
import { findVoucherTemplate } from '@/app/m/(app)/voucher-forms/_components/formHelpers';
import { useVoucherConditions, type VoucherConditions } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { jobFactsOf } from './jobFacts';
import { jobConditionView, stageChipSummary, stageDrawing } from './jobConditionView';
import MarkingActions from './JobConditionActions';
import { ConditionHeading, StageChips } from './JobConditionParts';
import JobConditionSheet from './JobConditionSheet';
import JobConditionThumb from './JobConditionThumb';
import { useMarkingSheet, type MarkingSheet } from './useMarkingSheet';
import { useMarkingStart } from './useMarkingStart';
import { useNoNewDamage } from './useNoNewDamage';

export interface JobConditionReadyProps {
  card: DetailingCard;
  /** The caller is only viewing this job (not on it) — everything read-only. */
  viewerOnly: boolean;
  /** Runs before Open voucher leaves the job form (the page saves it); false = stay. */
  onBeforeLeave?: () => Promise<boolean>;
  headingId: string;
  /** The job's voucher, or null until the first tap starts one. */
  voucher: JobVoucherRef | null;
  start: (voucherType: VoucherTypeId) => Promise<JobVoucherRef>;
  starting: boolean;
  startError: string;
}

/** The block's data as the chips, the buttons and the sheet read it: the sheet's queued copy counts as the stage's phone draft. */
function withSheet(data: VoucherConditions, sheet: MarkingSheet): VoucherConditions {
  const drafts = sheet.sectionKey && sheet.queuedCopy ? new Map([...data.drafts, [sheet.sectionKey, sheet.queuedCopy]]) : data.drafts;
  return { ...data, drafts, refresh: sheet.onSaved };
}

/**
 * The block once the job's voucher is known (or known not to exist yet): the
 * stages as chips, Mark damage opening the voucher's own marking card in a
 * sheet, and No new damage.
 */
export default function JobConditionReady({ card, viewerOnly, onBeforeLeave, headingId, voucher, start, starting, startError }: JobConditionReadyProps) {
  const opener = useRef<HTMLButtonElement>(null);
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const voucherId = voucher ? String(voucher.id) : '';
  const template = voucher ? findVoucherTemplate(voucher.voucherType) : null;
  // Focus the opener first so the sheet's focus trap returns focus to it.
  const sheet = useMarkingSheet(voucherId, () => opener.current?.focus());
  const data = withSheet(useVoucherConditions(voucherId, template), sheet);
  const facts = jobFactsOf(card);
  const view = jobConditionView({ card, facts, voucher, template, data, viewerOnly, chosenKey });
  const { stage } = view;

  const openSheet = (on: JobVoucherRef, sectionKey: string) => {
    setChosenKey(sectionKey);
    sheet.show(on, sectionKey);
  };
  const noNew = useNoNewDamage(openSheet);
  const flow = useMarkingStart(facts, start, (started) => {
    if (!noNew.afterStart(started) && stage) openSheet(started, stage.sectionKey);
  });
  const markDamage = () => {
    noNew.forget();
    if (voucher && stage) openSheet(voucher, stage.sectionKey);
    else flow.begin();
  };
  const recordNothingNew = () => {
    // Not while a press on Mark damage is still opening the sheet.
    if (!stage || sheet.opening) return;
    setChosenKey(stage.sectionKey);
    noNew.press(stage.sectionKey, voucher, flow.begin);
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 border-t border-[var(--color-warm-border)] pt-4">
      <ConditionHeading id={headingId} />
      {view.stages.length > 0 && (
        <StageChips
          stages={view.stages}
          selectedKey={stage?.sectionKey ?? null}
          closedKeys={view.closedKeys}
          summaryOf={(key) => stageChipSummary(view, facts, data, key)}
          onSelect={(key) => {
            // Not while a press is opening the sheet on a stage.
            if (!sheet.opening) setChosenKey(key);
          }}
        />
      )}
      {stage && <JobConditionThumb {...stageDrawing(data, stage.sectionKey)} />}
      <MarkingActions
        opener={opener}
        showButton={view.showButton}
        readOnly={view.readOnly}
        starting={starting}
        opening={sheet.opening}
        refusal={sheet.sectionKey === stage?.sectionKey ? sheet.refusal : null}
        onPress={markDamage}
        nothingNew={{ show: view.offersNoNewDamage, busy: noNew.busy, note: noNew.note, onPress: recordNothingNew }}
        voucherId={voucher?.id ?? null}
        startError={startError}
        flow={flow}
        onBeforeLeave={onBeforeLeave}
      />
      {sheet.open && stage && view.spec && (
        <JobConditionSheet
          voucherId={voucherId}
          stage={stage}
          spec={view.spec}
          vehicleNumber={view.plate}
          data={data}
          readOnly={view.readOnly}
          onClose={sheet.close}
        />
      )}
    </section>
  );
}
