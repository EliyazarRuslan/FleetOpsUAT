'use client';

import EmptyState from '@/components/ui/EmptyState';
import GroupedBar from '@/components/charts/GroupedBar';
import { CAT_OTHER, CAT_PALETTE } from '@/components/charts/chart-tokens';
import { MONTHS, toggleEntity, type HoursChart } from '../_lib/analyticsView';

interface HoursChartPanelProps {
  entityLabel: 'Drivers' | 'Cars';
  entityNames: string[];
  visibleEntities: string[];
  selectedMonths: number[];
  chart: HoursChart;
  stacked: boolean;
  onMonthsChange: (update: (current: number[]) => number[]) => void;
  onEntitiesChange: (names: string[]) => void;
  onStackedChange: (stacked: boolean) => void;
}

function MonthPicker({ selectedMonths, onMonthsChange }: Pick<HoursChartPanelProps, 'selectedMonths' | 'onMonthsChange'>) {
  const selected = new Set(selectedMonths);
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-ink">Months</legend>
      <div className="flex flex-wrap gap-2">
        {MONTHS.map((month, index) => {
          const monthNumber = index + 1;
          const checked = selected.has(monthNumber);
          return <label key={month} className={`interactive inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${checked ? 'border-[var(--color-primary)] bg-[var(--color-primary-50)] text-ink' : 'border-[var(--color-warm-border)] bg-surface-raised text-neutral-600'}`}>
            <input type="checkbox" checked={checked} onChange={() => onMonthsChange((current) => checked ? current.filter((value) => value !== monthNumber) : [...current, monthNumber])} />
            {month}
          </label>;
        })}
      </div>
    </fieldset>
  );
}

function EntityPicker({ entityLabel, entityNames, visibleEntities, onEntitiesChange }: Pick<HoursChartPanelProps, 'entityLabel' | 'entityNames' | 'visibleEntities' | 'onEntitiesChange'>) {
  const visible = new Set(visibleEntities);
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-ink">{entityLabel}</legend>
      <div className="flex gap-3 text-xs">
        <button type="button" className="interactive touch-hit font-semibold text-neutral-600 underline" onClick={() => onEntitiesChange(entityNames)}>Select all</button>
        <button type="button" className="interactive touch-hit font-semibold text-neutral-600 underline" onClick={() => onEntitiesChange([])}>Clear</button>
      </div>
      <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-[var(--color-warm-border)] bg-surface-raised p-2">
        {entityNames.length ? entityNames.map((name) => <label key={name} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-ink hover:bg-[var(--color-muted-bg)]">
          <input type="checkbox" checked={visible.has(name)} onChange={() => onEntitiesChange(toggleEntity(visibleEntities, name))} />
          <span className="truncate">{name}</span>
        </label>) : <p className="px-2 py-1.5 text-sm text-neutral-500">No {entityLabel.toLowerCase()} for this year.</p>}
      </div>
    </fieldset>
  );
}

/** Analytics → Bar chart: month and driver/car pickers, Stack bars, then the chart. */
export default function HoursChartPanel(props: HoursChartPanelProps) {
  const { selectedMonths, visibleEntities, chart, stacked, onStackedChange } = props;
  const bars = visibleEntities.map((name, index) => ({ key: `series${index}`, label: name, color: CAT_PALETTE[index] ?? CAT_OTHER }));
  return (
    <div className="space-y-5 p-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <MonthPicker selectedMonths={selectedMonths} onMonthsChange={props.onMonthsChange} />
        <EntityPicker entityLabel={props.entityLabel} entityNames={props.entityNames} visibleEntities={visibleEntities} onEntitiesChange={props.onEntitiesChange} />
      </div>
      <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-neutral-700">
        <input type="checkbox" checked={stacked} onChange={(event) => onStackedChange(event.target.checked)} />
        Stack bars
      </label>
      {!selectedMonths.length || !visibleEntities.length
        ? <EmptyState bare title="Select months and people to display" description="Choose at least one month and one driver or car to draw the chart." />
        : chart.rows.length
          ? <GroupedBar data={chart.data} xKey="month" bars={bars} height={360} stacked={stacked} />
          : <EmptyState bare title="No hours for this selection" description="Choose a different year, month, or driver/car." />}
    </div>
  );
}
