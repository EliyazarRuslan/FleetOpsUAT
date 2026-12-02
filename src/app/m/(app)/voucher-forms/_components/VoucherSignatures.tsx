'use client';

import type { ReactNode } from 'react';
import type { VoucherSignature } from '@/lib/vehicleVouchers/types';
import SignatureSlotCard from './SignatureSlotCard';
import type { visibleSignatureSlots } from './formHelpers';
import type { ConditionGate } from './condition/conditionGate';

type SlotEntry = ReturnType<typeof visibleSignatureSlots>[number];

interface VoucherSignaturesProps {
  slots: SlotEntry[];
  signatureBySlot: Map<string, VoucherSignature>;
  pendingSlots: ReadonlySet<string>;
  staffName: string;
  disabled: boolean;
  /** Vehicle-condition gate per section key (absent = no condition to wait for). */
  gateFor: (sectionKey: string) => ConditionGate | undefined;
  /** Shown above a stage still to sign (the draft PDF preview); omit on a voucher that is not a draft. */
  preview?: (sectionKey: string) => ReactNode;
  /** Names the hand-over a slot belongs to, shown on its card. */
  stageFor?: (sectionKey: string) => string | undefined;
  onConfirm: (entry: SlotEntry, name: string, blob: Blob) => Promise<void>;
}

/** Scroll to (and focus) the mark, field section or condition block a gate points at. */
function showTarget(sectionKey: string, gate: ConditionGate) {
  const el = (gate.markId && document.getElementById(`mark-${gate.markId}`))
    || (gate.targetId && document.getElementById(gate.targetId))
    || document.getElementById(`condition-${sectionKey}`);
  if (!el) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  el.querySelector<HTMLElement>('button, [tabindex]')?.focus({ preventScroll: true });
}

/** "Confirm the readings…" + Show — why this section's signatures wait. */
function GateNote({ sectionKey, gate }: { sectionKey: string; gate: ConditionGate }) {
  return (
    <p role="status" className="flex items-center gap-3 rounded-md border border-[var(--color-warning)]/40 bg-[var(--status-warning-bg)] px-3 py-2 text-mobile-support text-[var(--status-warning-fg)]">
      <span className="flex-1">{gate.reason}</span>
      <button
        type="button"
        onClick={() => showTarget(sectionKey, gate)}
        className="interactive h-11 shrink-0 rounded-md px-3 text-mobile-support font-semibold underline underline-offset-2"
      >
        Show
      </button>
    </p>
  );
}

/** The signature slots that follow one section of the voucher, or nothing when none are due there. */
export default function VoucherSignatures({ slots, signatureBySlot, pendingSlots, staffName, disabled, gateFor, preview, stageFor, onConfirm }: VoucherSignaturesProps) {
  if (slots.length === 0) return null;
  const noted = new Set<string>();
  const previewed = new Set<string>();
  return (
    <section className="animate-voucher-rise space-y-3 pt-2 csp-static-5448df3625c5">
      <div className="flex items-center gap-3">
        <h2 className="m-0 text-mobile-label font-bold uppercase tracking-label text-[var(--color-primary-accessible)]">
          {slots.length === 1 ? 'Signature' : 'Signatures'}
        </h2>
        <span className="h-px flex-1 bg-[var(--color-warm-border)]" aria-hidden />
        {slots.length > 1 && (
          <span className="text-mobile-label tabular-nums text-neutral-600">
            {slots.filter((s) => signatureBySlot.has(s.slot.key)).length}/{slots.length} signed
          </span>
        )}
      </div>

      {slots.map((entry) => {
        const signed = signatureBySlot.has(entry.slot.key);
        const gate = gateFor(entry.sectionKey);
        const blocked = !signed && gate !== undefined && !gate.ready;
        const showNote = blocked && !noted.has(entry.sectionKey);
        if (showNote) noted.add(entry.sectionKey);
        const showPreview = Boolean(preview) && !signed && !previewed.has(entry.sectionKey);
        if (showPreview) previewed.add(entry.sectionKey);
        return (
          <div key={entry.slot.key} className="space-y-2">
            {showPreview && preview?.(entry.sectionKey)}
            {showNote && gate && <GateNote sectionKey={entry.sectionKey} gate={gate} />}
            <SignatureSlotCard
              slot={entry.slot}
              stage={stageFor?.(entry.sectionKey)}
              signature={signatureBySlot.get(entry.slot.key)}
              pending={pendingSlots.has(entry.slot.key)}
              ccrName={staffName}
              defaultName={entry.slot.signer === 'STAFF' ? staffName : ''}
              disabled={disabled || blocked}
              onConfirm={(name, blob) => onConfirm(entry, name, blob)}
            />
          </div>
        );
      })}
    </section>
  );
}
