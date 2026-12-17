'use client';

import { fmtNumber } from '@/lib/format/number';
import { useState } from 'react';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { cn } from '@/lib/utils';
import type { AssessmentDraft, DraftAction } from '../../_lib/assessment/draft';
import { parseAllowance } from '../../_lib/assessment/draft';
import { DAMAGE_LABEL, VIEW_LABEL } from '../../_lib/format';
import { dentedPanelsOf, markNumbers, panelOptionsOf, pickerMarksOf, unassignedCoarseMarks } from '../../_lib/assessment/format';
import type { AssessmentView, PriceTable } from '../../_lib/assessment/types';
import AssessmentPanel from './AssessmentPanel';

interface ControlsProps {
  view: AssessmentView;
  draft: AssessmentDraft;
  dispatch: (a: DraftAction) => void;
  readOnly: boolean;
}

// flat-allow: option chips keep their frame
const CHIP = 'dashboard-control interactive inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:text-disabled-fg';
const TABLES: readonly { id: PriceTable; label: string }[] = [{ id: 'ASIAN', label: 'Asian' }, { id: 'CONTINENTAL', label: 'Continental' }];

function PriceTableSwitch({ view, draft, dispatch, readOnly }: ControlsProps) {
  const forced = view.inputs.vehicle.vanOrLorry;
  return (
    <div className="flex flex-col gap-1.5">
      <div role="group" aria-label="Price table" className="flex flex-wrap gap-2">
        {TABLES.map((t) => {
          const active = draft.priceTable === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={active}
              disabled={readOnly || (forced && t.id === 'CONTINENTAL')}
              onClick={() => dispatch({ type: 'priceTable', value: t.id })}
              className={cn('dashboard-touch', CHIP, active
                ? 'border-inverse bg-inverse text-on-inverse disabled:bg-disabled-bg disabled:inset-ring disabled:inset-ring-disabled-fg'
                : 'border-[var(--color-warm-border)] bg-surface-raised text-neutral-600 hover:bg-[var(--color-muted-bg)]')}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      {forced && <p className="text-xs text-neutral-500">Vans and lorries always bill on the Asian table, whatever the make.</p>}
    </div>
  );
}

function AllowanceInput({ view, draft, dispatch, readOnly }: ControlsProps) {
  const [text, setText] = useState(draft.mileageAllowanceKm === null ? '' : String(draft.mileageAllowanceKm));
  const parsed = parseAllowance(text);
  const driven = view.inputs.compareDetail.kmDriven;
  return (
    <Input
      label="Mileage allowance"
      unit="km"
      inputMode="numeric"
      value={text}
      readOnly={readOnly}
      placeholder="No allowance"
      hint={driven === null ? 'Distance driven unknown' : `Driven ${fmtNumber(driven)} km — leave empty for no mileage charge`}
      error={parsed === undefined ? 'Whole kilometres, up to 1,000,000' : undefined}
      onChange={(e) => {
        setText(e.target.value);
        const next = parseAllowance(e.target.value);
        if (next !== undefined) dispatch({ type: 'allowance', value: next });
      }}
    />
  );
}

function PanelPicker({ view, draft, dispatch, readOnly }: ControlsProps) {
  const marks = pickerMarksOf(view, draft.panelOverrides);
  if (marks.length === 0) return null;
  const numbers = markNumbers(view.inputs.marks);
  const unassigned = new Set(unassignedCoarseMarks(view, draft.panelOverrides).map((m) => m.id));
  const options = [{ value: '', label: 'Choose panel…' }, ...panelOptionsOf(view)];
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium text-ink">Panels for broad marks</legend>
      <p className={cn('text-xs', unassigned.size > 0 ? 'font-medium text-[var(--status-warning-fg)]' : 'text-neutral-500')}>
        These marks cover a broad area — pick the panel so they can be priced. Mark ready and Sign stay off until every one has a panel.
      </p>
      {marks.map((m) => (
        <div key={m.id} className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <span className="text-sm text-neutral-600">
            <span className="font-semibold tabular-nums text-ink">{numbers.get(m.id)}.</span>{' '}
            {DAMAGE_LABEL[m.damageType] ?? m.damageType} · {VIEW_LABEL[m.view]}{m.zoneLabel ? ` · ${m.zoneLabel}` : ''}
          </span>
          <Select
            aria-label={`Panel for mark ${numbers.get(m.id)}`}
            selectSize="sm"
            options={options}
            value={draft.panelOverrides[m.id] ?? ''}
            disabled={readOnly}
            error={unassigned.has(m.id) ? 'Not billed until it has a panel' : undefined}
            onChange={(e) => dispatch({ type: 'panelOverride', markId: m.id, panelId: e.target.value || null })}
          />
        </div>
      ))}
    </fieldset>
  );
}

function PanelBeating({ view, draft, dispatch, readOnly }: ControlsProps) {
  const panels = dentedPanelsOf(view, draft.panelOverrides);
  if (panels.length === 0) return null;
  const continental = draft.priceTable === 'CONTINENTAL';
  const on = new Set(draft.panelBeatingPanelIds);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium text-ink">Panel beating</legend>
      <p className="text-xs text-neutral-500">
        {continental ? 'Continental panel beating goes to a workshop quote (+50 %), not the rate card.' : 'Add panel beating per dented panel, only if required.'}
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {panels.map((p) => (
          <label key={p.panelId} className="interactive inline-flex cursor-pointer items-center gap-2 text-sm text-ink has-disabled:cursor-not-allowed">
            <input
              type="checkbox"
              role="switch"
              checked={on.has(p.panelId)}
              disabled={readOnly}
              onChange={(e) => dispatch({ type: 'panelBeating', panelId: p.panelId, on: e.target.checked })}
              className={cn(
                // flat-allow: disabled panel-beating checkbox needs its own outline
                'size-4 enabled:accent-[var(--color-charcoal)] disabled:cursor-not-allowed disabled:appearance-none disabled:rounded-sm disabled:border disabled:border-warm-border disabled:bg-disabled-bg',
                readOnly && 'grid place-items-center checked:after:h-2.5 checked:after:w-1.5 checked:after:-translate-y-px checked:after:rotate-45 checked:after:border-r-2 checked:after:border-b-2 checked:after:border-disabled-fg',
              )}
            />
            {p.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const STICKER_OPTIONS = [
  { value: '', label: 'None' },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: `${n} panel${n === 1 ? '' : 's'}` })),
  { value: '7', label: '7 or more (price needed)' },
];

/** Logo sticker removal: the engine prices 1–6 panels by band; more is "price needed". */
function StickerSelect({ draft, dispatch, readOnly }: ControlsProps) {
  return (
    <Select
      label="Logo sticker removal — panels"
      selectSize="sm"
      options={STICKER_OPTIONS}
      value={draft.stickerPanels === null ? '' : String(Math.min(draft.stickerPanels, 7))}
      disabled={readOnly}
      onChange={(e) => dispatch({ type: 'stickerPanels', value: e.target.value ? Number(e.target.value) : null })}
    />
  );
}

/** Price table, mileage allowance, sticker removal and panel choices — the server re-prices these on save. */
export default function AssessmentControls(props: ControlsProps) {
  return (
    <AssessmentPanel title="Pricing">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-start">
        <PriceTableSwitch {...props} />
        <AllowanceInput {...props} />
        <StickerSelect {...props} />
      </div>
      <PanelPicker {...props} />
      <PanelBeating {...props} />
    </AssessmentPanel>
  );
}
