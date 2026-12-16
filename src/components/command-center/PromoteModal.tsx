'use client';

import { fmtCalendarDay } from '@/lib/format/date';
import { useState } from 'react';
import { todaySg, addDaysIso, sgMinutesOfDay } from '@/lib/sgTime';
import Modal from '@/components/ui/modal';
import ModalFooter from '@/components/ui/ModalFooter';
import Textarea from '@/components/ui/textarea';
import { DateField } from '@/components/ui/form/DateField';
import { modalTitle } from '@/components/ui/dialogClose';

interface PromoteTarget {
  key: string;
  label: string;
  /** Absent for the uncapped rail lanes (Close Rental, Test Drive) — they hold
   *  no appointment time, so they can never be full or past a cutoff. */
  maxSlots?: number;
}

interface Props {
  vehicleNumber: string | null;
  /** Job's own date string (YYYY-MM-DD) for default pre-select */
  currentDate: string;
  /** Slots available today by key → remaining capacity */
  capacityByDate: Record<string, Record<string, number>>;
  slotMeta: PromoteTarget[];
  /** Holder of detailing::promote-past-cutoff — past-cutoff slots become
   *  selectable behind a required reason (server re-checks and audits). */
  canOverrideCutoff?: boolean;
  onClose: () => void;
  /** `overrideReason` is set only when the chosen slot is past its cutoff. */
  onConfirm: (targetDate: string, targetSlot: string, overrideReason?: string) => void;
}

// Slot cutoff thresholds in minutes since midnight (same as server).
// Only enforced for today.
const SLOT_CUTOFFS_MIN: Record<string, number> = {
  '0930': 11 * 60,
  '1130': 14 * 60,
  // 1330 deliberately absent — the last slot of the day stays promotable
  // after 14:00 (Traffic keeps filling it until the day ends).
};

/** Mirrors OVERRIDE_REASON_MAX in /api/detailing. */
const OVERRIDE_REASON_MAX = 500;

const fmtCutoff = (mins: number) =>
  `${Math.floor(mins / 60).toString().padStart(2, '0')}:${(mins % 60).toString().padStart(2, '0')}`;

/** "31 Jul" for a yyyy-MM-dd date, in Singapore time. */
const chipLabel = (iso: string) => fmtCalendarDay(iso, 'short');

// flat-allow: selectable option button
const CHOICE_CLS = 'interactive rounded-md border px-3 py-2 text-left text-sm font-semibold transition-colors';
const choiceStateCls = (on: boolean) =>
  on
    ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-[var(--color-primary-dark)]'
    : 'border-neutral-200 text-neutral-700 hover:border-[var(--color-primary)]/50';

interface SlotState {
  blocked: boolean;
  label: string;
  tone: string;
  title?: string;
}

/** Seat / cutoff state of one target slot on the picked date. */
function slotState(m: PromoteTarget, remainingBySlot: Record<string, number>, pastCutoff: boolean, canOverride: boolean): SlotState {
  if (m.maxSlots == null) return { blocked: false, label: 'Uncapped lane', tone: 'text-neutral-500' };
  const remaining = remainingBySlot[m.key] ?? m.maxSlots;
  const full = remaining <= 0;
  const cutoff = SLOT_CUTOFFS_MIN[m.key];
  const title = pastCutoff && cutoff != null ? `Cutoff ${fmtCutoff(cutoff)} passed for today` : undefined;
  if (pastCutoff && !canOverride) return { blocked: true, label: 'Past cutoff', tone: 'text-[var(--status-danger-fg)]', title };
  if (full) return { blocked: true, label: 'Full', tone: 'text-[var(--status-danger-fg)]', title };
  if (pastCutoff) return { blocked: false, label: 'Past cutoff · override', tone: 'text-[var(--status-warning-fg)]', title };
  return { blocked: false, label: `${remaining} left`, tone: remaining <= 2 ? 'text-[var(--status-warning-fg)]' : 'text-neutral-500' };
}

function DatePicker({ date, setDate, todayIso, tomorrowIso }: { date: string; setDate: (d: string) => void; todayIso: string; tomorrowIso: string }) {
  const choices = [
    { value: todayIso, label: `Today · ${chipLabel(todayIso)}` },
    { value: tomorrowIso, label: `Tomorrow · ${chipLabel(tomorrowIso)}` },
  ];
  const custom = date !== todayIso && date !== tomorrowIso;
  return (
    <fieldset>
      <legend className="label-section mb-2 text-[var(--color-gb-ink-soft)]">Target date</legend>
      <div className="grid grid-cols-2 gap-2">
        {choices.map((d) => (
          <button key={d.value} type="button" aria-pressed={date === d.value} onClick={() => setDate(d.value)} className={`dashboard-touch ${CHOICE_CLS} ${choiceStateCls(date === d.value)}`}>
            {d.label}
          </button>
        ))}
      </div>
      <DateField
        id="promote-date"
        label={custom ? 'Other date (picked)' : 'Other date'}
        value={date}
        min={todayIso}
        onChange={(v) => { if (v) setDate(v); }}
        className="mt-2"
      />
    </fieldset>
  );
}

function OverrideReason({ slot, value, onChange }: { slot: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="border-l-2 border-[var(--color-warning)] bg-[var(--color-warning)]/5 px-3 py-2">
      <p className="mb-2 text-xs font-semibold text-[var(--status-warning-fg)]">
        Cutoff {fmtCutoff(SLOT_CUTOFFS_MIN[slot])} has passed for this slot today.
      </p>
      <Textarea
        id="promote-override-reason"
        label="Reason for late promote"
        required
        rows={2}
        maxLength={OVERRIDE_REASON_MAX}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="e.g. Customer arrived late, workshop accepted"
      />
      <p className="mt-1 text-xs text-neutral-500">Recorded in the audit trail.</p>
    </div>
  );
}

/**
 * Promote modal for Wait List — pick a destination date and slot.
 * `capacityByDate['YYYY-MM-DD']['0930']` holds remaining seats. Slots with zero
 * remaining capacity render disabled.
 */
export default function PromoteModal({
  vehicleNumber,
  capacityByDate,
  slotMeta,
  canOverrideCutoff = false,
  onClose,
  onConfirm,
}: Props) {
  const todayIso = todaySg();
  const tomorrowIso = addDaysIso(todayIso, 1);
  const [date, setDate] = useState(todayIso);
  const [slot, setSlot] = useState<string | null>(null);
  const [overrideReason, setOverrideReason] = useState('');

  const remainingBySlot = capacityByDate[date] ?? {};
  const isToday = date === todayIso;
  const currentMins = sgMinutesOfDay();
  const isPastCutoff = (key: string) => {
    const cutoff = SLOT_CUTOFFS_MIN[key];
    return isToday && cutoff != null && currentMins >= cutoff;
  };
  // Derived, not stored: switching the date to tomorrow clears the override.
  const overriding = slot != null && isPastCutoff(slot);
  const trimmedReason = overrideReason.trim();
  const canConfirm = slot != null && (!overriding || trimmedReason.length > 0);

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={modalTitle('Promote to a slot', vehicleNumber)}
      dirty={trimmedReason.length > 0}
      footer={
        <ModalFooter
          primaryLabel={overriding ? 'Promote late' : 'Promote'}
          disabled={!canConfirm}
          primaryTitle={canConfirm ? undefined : 'Pick a slot (and a reason when past cutoff)'}
          onPrimary={() => slot && canConfirm && onConfirm(date, slot, overriding ? trimmedReason : undefined)}
        />
      }
    >
      <div className="space-y-5">
        <DatePicker date={date} setDate={setDate} todayIso={todayIso} tomorrowIso={tomorrowIso} />
        <fieldset>
          <legend className="label-section mb-2 text-[var(--color-gb-ink-soft)]">Target slot</legend>
          <div className="grid gap-2">
            {slotMeta.map((m) => {
              const st = slotState(m, remainingBySlot, m.maxSlots != null && isPastCutoff(m.key), canOverrideCutoff);
              return (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={slot === m.key}
                  onClick={() => !st.blocked && setSlot(m.key)}
                  disabled={st.blocked}
                  title={st.title}
                  className={`dashboard-touch ${CHOICE_CLS} flex items-center justify-between disabled:cursor-not-allowed disabled:text-disabled-fg ${choiceStateCls(slot === m.key)}`}
                >
                  <span>{m.label}</span>
                  <span className={`tabular-nums text-xs ${st.tone}`}>{st.label}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
        {overriding && slot && <OverrideReason slot={slot} value={overrideReason} onChange={setOverrideReason} />}
      </div>
    </Modal>
  );
}
