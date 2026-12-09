'use client';

import type { ReactNode } from 'react';
import Button from '@/components/ui/Button';
import Tabs from '@/components/ui/tabs';
import { TAB_ACTIVE, TAB_BASE, TAB_IDLE, TAB_TRACK } from '@/components/ui/tabs/tabStyles';
import type { LimousineAnalyticsData } from '@/lib/limousineAnalytics';
import { cn } from '@/lib/utils';
import { ALL_MONTHS, entityNamesFor, hoursChart, reportYears, visibleEntitiesOf } from '../_lib/analyticsView';
import { DRIVER_VIEWS, sgYear, type HoursReportSettings } from './useHoursReportSettings';
import HoursChartPanel from './HoursChartPanel';
import HoursTable from './HoursTable';
import { useAnalyticsExport } from './useAnalyticsExport';

interface AnalyticsHoursReportProps {
  report: 'drivers' | 'cars';
  data: LimousineAnalyticsData;
  settings: HoursReportSettings;
  /** The report switcher (Month-To-Date / Driver Hours / Car Hours). */
  reportTabs: ReactNode;
}

/** Analytics → Driver Hours / Car Hours: year, driver category, table or bar chart, Export XLSX. */
export default function AnalyticsHoursReport({ report, data, settings, reportTabs }: AnalyticsHoursReportProps) {
  const { driverView, year, displayMode, selectedMonths, selectedEntities } = settings;
  const { isExporting, exportError, exportXlsx } = useAnalyticsExport();
  const drivers = report === 'drivers';

  const years = reportYears([...data.drivers, ...data.cars], sgYear());
  const shownRows = drivers ? data.drivers.filter((row) => row.source === driverView) : data.cars;
  const entityNames = entityNamesFor(shownRows, year);
  const visibleEntities = visibleEntitiesOf(entityNames, selectedEntities);
  const chart = hoursChart(shownRows, year, selectedMonths, visibleEntities);
  const chartMode = displayMode === 'chart';
  const title = drivers ? `${DRIVER_VIEWS.find((view) => view.id === driverView)?.label} driver hours` : 'Car hours';

  const onExport = () => exportXlsx({
    year, report, driverView,
    months: chartMode ? selectedMonths : ALL_MONTHS,
    names: chartMode ? visibleEntities : entityNames,
  });

  return (
    <section role="tabpanel" className="space-y-4" aria-label="Limousine analytics">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {reportTabs}
        <label className="flex items-center gap-2 text-sm font-medium text-neutral-700">
          Year
          <select aria-label="Analytics year" className="rounded-md border border-[var(--color-warm-border)] bg-surface-raised px-3 py-2 text-ink" value={year} onChange={(event) => settings.chooseYear(Number(event.target.value))}>
            {years.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
      </div>

      {drivers && <Tabs items={DRIVER_VIEWS} value={driverView} onChange={settings.chooseDriverView} ariaLabel="Driver hour categories" />}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Report display" className={cn('inline-flex items-center gap-1', TAB_TRACK)}>
          {(['table', 'chart'] as const).map((mode) => <button key={mode} type="button" aria-pressed={displayMode === mode} onClick={() => settings.setDisplayMode(mode)} className={cn(TAB_BASE, displayMode === mode ? TAB_ACTIVE : TAB_IDLE)}>{mode === 'table' ? 'Table' : 'Bar chart'}</button>)}
        </div>
        <Button type="button" variant="outline" loading={isExporting} disabled={isExporting} onClick={onExport}>Export XLSX</Button>
      </div>
      {exportError && <p role="alert" className="text-sm text-[var(--status-danger-fg)]">{exportError}</p>}

      <div className="card overflow-hidden">
        <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
          <p className="label-th">{year} monthly report</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">{title}</h2>
          <p className="mt-1 text-sm text-neutral-600">Completed jobs only. Hours use recorded start and end times. Transfers without a dropoff time are excluded.</p>
        </div>
        {chartMode
          ? <HoursChartPanel entityLabel={drivers ? 'Drivers' : 'Cars'} entityNames={entityNames} visibleEntities={visibleEntities}
              selectedMonths={selectedMonths} chart={chart} stacked={settings.stacked}
              onMonthsChange={settings.setSelectedMonths} onEntitiesChange={settings.setSelectedEntities} onStackedChange={settings.setStacked} />
          : <HoursTable rows={shownRows} year={year} noun={drivers ? 'Driver' : 'Car'} />}
      </div>
    </section>
  );
}
