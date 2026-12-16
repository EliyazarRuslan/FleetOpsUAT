'use client';

import { useRef } from 'react';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { DAY_TYPES, DAY_TYPE_LABEL, ROSTER_SLOTS, SLOT_LABEL, type DayType, type RosterCrewMember, type RosterSlot } from '@/lib/breakdownRoster/types';
import { RATE_COLUMNS, groupBySlot, newDraft, removeDraft, updateDraft, type RateDraft } from '../_lib/rates.helpers';
import { SlotBand } from './RatesTable';

interface Props {
  drafts: RateDraft[];
  crew: readonly RosterCrewMember[];
  defaultEffectiveFrom: string;
  onChange: (next: RateDraft[]) => void;
}

const INPUT =
  'h-8 w-full rounded-md border border-neutral-200 bg-surface-raised px-2.5 text-xs text-ink focus-visible:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

const DAY_TYPE_OPTIONS = DAY_TYPES.map((d) => ({ value: d, label: DAY_TYPE_LABEL[d] }));

interface RowProps {
  draft: RateDraft;
  crew: readonly RosterCrewMember[];
  onPatch: (patch: Partial<RateDraft>) => void;
  onRemove: () => void;
}

function RateEditRow({ draft, crew, onPatch, onRemove }: RowProps) {
  const personOptions = [{ value: '', label: 'Everyone' }, ...crew.map((c) => ({ value: c.userId, label: c.name }))];
  const who = `${SLOT_LABEL[draft.slot]} ${DAY_TYPE_LABEL[draft.dayType]} rate`;
  return (
    <tr className="border-t border-[var(--color-warm-border)] bg-surface-raised">
      <td className="px-3 py-1.5"><Select selectSize="sm" aria-label={`Day type — ${who}`} value={draft.dayType} options={DAY_TYPE_OPTIONS} onChange={(e) => onPatch({ dayType: e.target.value as DayType })} className="min-w-28" /></td>
      <td className="px-3 py-1.5"><input type="number" min={0} step={0.01} inputMode="decimal" aria-label={`Amount — ${who}`} value={draft.amount} onChange={(e) => onPatch({ amount: e.target.value })} className={`${INPUT} min-w-24 tabular-nums`} /></td>
      <td className="px-3 py-1.5"><input type="date" aria-label={`Effective from — ${who}`} value={draft.effectiveFrom} onChange={(e) => onPatch({ effectiveFrom: e.target.value })} className={`${INPUT} min-w-36`} required /></td>
      <td className="px-3 py-1.5"><input type="date" aria-label={`Effective to — ${who}`} value={draft.effectiveTo} onChange={(e) => onPatch({ effectiveTo: e.target.value })} className={`${INPUT} min-w-36`} /></td>
      <td className="px-3 py-1.5"><Select selectSize="sm" aria-label={`Person — ${who}`} value={draft.userId} options={personOptions} onChange={(e) => onPatch({ userId: e.target.value })} className="min-w-36" /></td>
      <td className="px-3 py-1.5">
        <div className="flex items-center gap-2">
          <input type="text" maxLength={200} placeholder="Note" aria-label={`Note — ${who}`} value={draft.note} onChange={(e) => onPatch({ note: e.target.value })} className={`${INPUT} min-w-40`} />
          <Button variant="ghost" size="compact" onClick={onRemove} aria-label={`Remove ${who}`} title="Remove rate">
            <svg className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </Button>
        </div>
      </td>
    </tr>
  );
}

/** Whole-list editor: every row editable, add/remove per slot; the parent PUTs the full list on Save. */
export default function RatesEditor({ drafts, crew, defaultEffectiveFrom, onChange }: Props) {
  const seq = useRef(0);
  const grouped = groupBySlot(drafts);
  const add = (slot: RosterSlot) => {
    seq.current += 1;
    onChange([...drafts, newDraft(slot, seq.current, defaultEffectiveFrom)]);
  };
  return (
    <div className="space-y-4">
      {ROSTER_SLOTS.map((slot) => (
        <section key={slot} className="card overflow-hidden ring-2 ring-[color-mix(in_srgb,var(--color-primary)_30%,transparent)]" aria-label={`Edit ${SLOT_LABEL[slot]} rates`}>
          <SlotBand slot={slot} count={grouped[slot].length} action={<Button variant="command" size="compact" onClick={() => add(slot)}>+ Add rate</Button>} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <thead><tr>{RATE_COLUMNS.map((c) => <th key={c} scope="col" className="label-th px-3 py-2">{c}</th>)}</tr></thead>
              <tbody>
                {grouped[slot].map((draft) => (
                  <RateEditRow
                    key={draft.key}
                    draft={draft}
                    crew={crew}
                    onPatch={(patch) => onChange(updateDraft(drafts, draft.key, patch))}
                    onRemove={() => onChange(removeDraft(drafts, draft.key))}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
