'use client';

import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import { cn } from '@/lib/utils';
import { jobMarkingEnabled } from '@/lib/jobMarking/flag';
import { currentStageKey, formKindOf, jobFormKind, jobStages, type JobFacts, type JobStage, type JobVoucherRef } from '@/lib/jobMarking/jobVoucher';
import type { DetailingCard } from '@/lib/mobile/types';
import type { VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { findVoucherTemplate } from '@/app/m/(app)/voucher-forms/_components/formHelpers';
import VehicleClassQuestion from '@/app/m/(app)/voucher-forms/_components/VehicleClassQuestion';
import { useVoucherConditions, type VoucherConditions } from '@/app/m/(app)/voucher-forms/_components/condition/useVoucherConditions';
import { jobVoucherQueryKey, useJobVoucher } from '../../_lib/useJobVoucher';
import { jobFactsOf } from './jobFacts';
import { stageSummary } from './jobConditionSummary';
import { OpenVoucherLink, RentalTermQuestion, StageChips } from './JobConditionParts';
import JobConditionSheet from './JobConditionSheet';
import { useMarkingSheet, SHEET_UNREAD_MESSAGE, type MarkingSheet } from './useMarkingSheet';
import { useMarkingStart, type MarkingStart } from './useMarkingStart';
import { useNoNewDamage, type NoNewDamageNote } from './useNoNewDamage';

interface JobConditionBlockProps {
  card: DetailingCard;
  ccrName: string;
  /** The caller is only viewing this job (not on it) — everything read-only. */
  viewerOnly: boolean;
  /** Runs before Open voucher leaves the job form (the page saves it); false = stay. */
  onBeforeLeave?: () => Promise<boolean>;
}

const REPLACEMENT_STAGES: ReadonlySet<string> = new Set(['repl-out', 'repl-in']);

/** Before a voucher: the job's stages. After: the voucher form's (none for a form of another kind). */
function stagesFor(voucher: JobVoucherRef | null, template: VoucherTemplate | null, facts: JobFacts): JobStage[] {
  if (!voucher) return jobStages(jobFormKind(facts), facts);
  const kind = formKindOf(voucher.voucherType);
  if (!kind || !template) return [];
  return jobStages(kind, facts).filter((s) => template.sections.some((t) => t.key === s.sectionKey && t.condition));
}

function plateOf(stage: JobStage, card: DetailingCard, data: VoucherConditions): string {
  const known = data.prefill.get(stage.sectionKey)?.vehicleNumber ?? data.conditions.get(stage.sectionKey)?.condition?.vehicleNumber;
  const fromJob = REPLACEMENT_STAGES.has(stage.sectionKey) ? card.replacementVehicle : card.vehicleNumber;
  return known || fromJob || '';
}

/** No new damage is offered for an editable stage with nothing on it yet: no condition, no phone draft, no signature. */
function offersNoNewDamage(stage: JobStage | null, voucher: JobVoucherRef | null, data: VoucherConditions, readOnly: boolean): boolean {
  if (!stage || readOnly) return false;
  if (!voucher) return true;
  const section = data.conditions.get(stage.sectionKey);
  return !data.loading && section != null && section.condition == null && !data.drafts.has(stage.sectionKey);
}

/** The block's data as the chips, the buttons and the sheet read it: the sheet's queued copy counts as the stage's phone draft. */
function withSheet(data: VoucherConditions, sheet: MarkingSheet): VoucherConditions {
  const drafts = sheet.sectionKey && sheet.queuedCopy ? new Map([...data.drafts, [sheet.sectionKey, sheet.queuedCopy]]) : data.drafts;
  return { ...data, drafts, refresh: sheet.onSaved };
}

function Heading({ id }: { id: string }) {
  return (
    <h4 id={id} className="m-0 text-mobile-label font-semibold uppercase tracking-label text-neutral-600">
      Vehicle condition
    </h4>
  );
}

/** "Could not load" — never blocks the rest of the Vehicle section. */
function Unreachable({ headingId, onRetry }: { headingId: string; onRetry: () => void }) {
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2 border-t border-[var(--color-warm-border)] pt-4">
      <Heading id={headingId} />
      <p className="m-0 text-mobile-support text-neutral-600">Could not load vehicle condition. Check your connection.</p>
      <Button type="button" variant="command" onClick={onRetry} className="self-start">Try again</Button>
    </section>
  );
}

/**
 * Vehicle condition in the job form: the job voucher's stages as chips, and
 * Mark damage opening the voucher's own marking card in a sheet. Never part
 * of the form's required fields or lock — it stays usable after the job
 * form goes read-only, until the stage is signed.
 */
export default function JobConditionBlock({ card, ccrName, viewerOnly, onBeforeLeave }: JobConditionBlockProps): ReactNode {
  const { state, start, starting, startError } = useJobVoucher(card, ccrName);
  const queryClient = useQueryClient();
  const headingId = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const [chosenKey, setChosenKey] = useState<string | null>(null);

  const voucher = state.kind === 'ready' ? state.voucher : null;
  const template = voucher ? findVoucherTemplate(voucher.voucherType) : null;
  // Focus the opener first so the sheet's focus trap returns focus to it.
  const sheet = useMarkingSheet(voucher ? String(voucher.id) : '', () => opener.current?.focus());
  const data = withSheet(useVoucherConditions(voucher ? String(voucher.id) : '', template), sheet);
  const facts = jobFactsOf(card);
  const stages = stagesFor(voucher, template, facts);
  const nowKey = currentStageKey(stages, facts);
  const stage = stages.find((s) => s.sectionKey === chosenKey) ?? stages.find((s) => s.sectionKey === nowKey) ?? stages[0] ?? null;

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

  if (!jobMarkingEnabled() || state.kind === 'off') return null;
  if (state.kind === 'loading') {
    return <p role="status" className="m-0 text-mobile-support text-neutral-600">Checking vehicle condition…</p>;
  }
  if (state.kind === 'unreachable') {
    const retry = () =>
      void queryClient.invalidateQueries({ queryKey: jobVoucherQueryKey(card.id) }).catch((err: unknown) => console.error('[job-marking] voucher refetch failed', err));
    return <Unreachable headingId={headingId} onRetry={retry} />;
  }

  const section = stage ? data.conditions.get(stage.sectionKey) ?? null : null;
  const readOnly = viewerOnly || (voucher != null && voucher.status !== 'DRAFT') || Boolean(section?.locked);
  const spec = stage && template?.sections.find((s) => s.key === stage.sectionKey)?.condition;
  const recordNothingNew = () => {
    if (!stage) return;
    setChosenKey(stage.sectionKey);
    noNew.press(stage.sectionKey, voucher, flow.begin);
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 border-t border-[var(--color-warm-border)] pt-4">
      <Heading id={headingId} />
      {stages.length > 0 && (
        <StageChips
          stages={stages}
          selectedKey={stage?.sectionKey ?? null}
          summaryOf={(key) => stageSummary(data.conditions.get(key) ?? null, data.drafts.get(key) ?? null)}
          onSelect={(key) => {
            // Not while a press is opening the sheet on a stage.
            if (!sheet.opening) setChosenKey(key);
          }}
        />
      )}
      <MarkingActions
        opener={opener}
        // A viewer never starts a voucher; with one they may look at the marks.
        showButton={Boolean(stage) && (voucher != null || !viewerOnly)}
        readOnly={readOnly}
        starting={starting}
        opening={sheet.opening}
        unread={sheet.unread && sheet.sectionKey === stage?.sectionKey}
        onPress={markDamage}
        nothingNew={{ show: offersNoNewDamage(stage, voucher, data, readOnly), busy: noNew.busy, note: noNew.note, onPress: recordNothingNew }}
        voucherId={voucher?.id ?? null}
        startError={startError}
        flow={flow}
        onBeforeLeave={onBeforeLeave}
      />
      {sheet.open && voucher && stage && spec && (
        <JobConditionSheet
          voucherId={String(voucher.id)}
          stage={stage}
          spec={spec}
          vehicleNumber={plateOf(stage, card, data)}
          data={data}
          readOnly={readOnly}
          onClose={sheet.close}
        />
      )}
    </section>
  );
}

interface NothingNewProps {
  show: boolean;
  busy: boolean;
  note: NoNewDamageNote | null;
  onPress: () => void;
}

interface MarkingActionsProps {
  opener: RefObject<HTMLButtonElement | null>;
  showButton: boolean;
  readOnly: boolean;
  starting: boolean;
  /** A press is bringing the stage up to date before the sheet opens. */
  opening: boolean;
  /** The stage's saved marks could not be read — the sheet did not open. */
  unread: boolean;
  onPress: () => void;
  nothingNew: NothingNewProps;
  voucherId: number | null;
  startError: string;
  flow: MarkingStart;
  onBeforeLeave?: () => Promise<boolean>;
}

const NOTE_TEXT: Readonly<Record<NoNewDamageNote['tone'], string>> = {
  success: 'text-[var(--status-success-fg)]',
  neutral: 'text-[var(--color-charcoal)]',
  danger: 'text-[var(--color-danger)]',
};

/** An alert note: the block's error style for a failure, a quieter panel for "already signed". */
const ALERT_STYLE: Readonly<Record<NoNewDamageNote['tone'], string>> = {
  success: 'bg-[var(--status-success-bg)] text-[var(--status-success-fg)]',
  neutral: 'bg-[var(--status-neutral-bg)] text-[var(--color-charcoal)]',
  danger: 'border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] text-[var(--color-danger)]',
};

/** No new damage beside Mark damage — one press at a time, never while a voucher is starting. */
function NothingNewButton({ busy, starting, onPress }: { busy: boolean; starting: boolean; onPress: () => void }) {
  const blocked = busy || starting;
  return (
    <Button
      type="button"
      variant="command"
      aria-disabled={blocked || undefined}
      onClick={() => {
        if (!blocked) onPress();
      }}
    >
      {busy ? 'Saving…' : 'No new damage'}
    </Button>
  );
}

/** Mark damage / View marks, No new damage, the Open voucher link, a failed start's reason and the start questions. */
function MarkingActions({ opener, showButton, readOnly, starting, opening, unread, onPress, nothingNew, voucherId, startError, flow, onBeforeLeave }: MarkingActionsProps) {
  const { note } = nothingNew;
  const blocked = starting || opening || nothingNew.busy;
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {showButton && (
          <Button
            ref={opener}
            type="button"
            variant={readOnly ? 'command' : 'primary'}
            aria-disabled={blocked || undefined}
            onClick={() => {
              if (!blocked) onPress();
            }}
          >
            {starting ? 'Starting…' : opening ? 'Opening…' : readOnly ? 'View marks' : 'Mark damage'}
          </Button>
        )}
        {nothingNew.show && <NothingNewButton busy={nothingNew.busy} starting={starting} onPress={nothingNew.onPress} />}
        {voucherId != null && <OpenVoucherLink voucherId={voucherId} onBeforeLeave={onBeforeLeave} />}
      </div>
      <p role="status" className={cn('m-0 text-mobile-support font-semibold empty:hidden', NOTE_TEXT[note?.tone ?? 'neutral'])}>
        {note?.role === 'status' ? note.text : ''}
      </p>
      {note?.role === 'alert' && (
        <p role="alert" className={cn('m-0 rounded-md px-3 py-2 text-mobile-support', ALERT_STYLE[note.tone])}>
          {note.text}
        </p>
      )}
      {unread && (
        <p role="alert" className={cn('m-0 rounded-md px-3 py-2 text-mobile-support', ALERT_STYLE.danger)}>
          {SHEET_UNREAD_MESSAGE}
        </p>
      )}
      {startError && (
        <div className="flex flex-col gap-2">
          <p role="alert" className="m-0 rounded-md border border-[var(--color-danger)]/40 bg-[var(--status-danger-bg)] px-3 py-2 text-mobile-support text-[var(--color-danger)]">
            {startError}
          </p>
          <Button type="button" variant="command" onClick={flow.retry} className="self-start">Try again</Button>
        </div>
      )}
      {flow.question === 'term' && <RentalTermQuestion busy={starting} onPick={flow.pickTerm} />}
      {flow.question === 'class' && <VehicleClassQuestion manual={false} busy={starting} error="" onPick={flow.pickClass} />}
    </>
  );
}
