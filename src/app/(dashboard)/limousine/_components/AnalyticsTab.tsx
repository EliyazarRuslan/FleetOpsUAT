'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { CardSkeleton } from '@/components/ui/Skeleton';
import GroupedBar from '@/components/charts/GroupedBar';
import { CAT_OTHER, CAT_PALETTE } from '@/components/charts/chart-tokens';
import type { LimousineAnalyticsData, MonthlyHours } from '@/lib/limousineAnalytics';
import MonthToDateReport from './MonthToDateReport';

type AnalyticsResponse = { success: boolean; data?: LimousineAnalyticsData; error?: string };
type ReportTab = 'mtd' | 'drivers' | 'cars';
type DriverView = 'total' | 'limousine' | 'chauffeur';
type DisplayMode = 'table' | 'chart';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ALL_MONTHS = MONTHS.map((_, index) => index + 1);
const DRIVER_VIEWS: { id: DriverView; label: string }[] = [
  { id: 'total', label: 'Total' },
  { id: 'limousine', label: 'Limousine jobs' },
  { id: 'chauffeur', label: 'Chauffeur jobs' },
];

const REPORT_TABS: { id: ReportTab; label: string }[] = [
  { id: 'mtd', label: 'Month-To-Date' },
  { id: 'drivers', label: 'Driver Hours' },
  { id: 'cars', label: 'Car Hours' },
];

function ReportTabs({ value, onChange }: { value: ReportTab; onChange: (tab: ReportTab) => void }) {
  return (
    <div role="tablist" aria-label="Analytics reports" className="inline-flex rounded-xl border border-[var(--color-warm-border)] bg-[var(--color-charcoal)] p-1">
      {REPORT_TABS.map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={value === tab.id} onClick={() => onChange(tab.id)} className={`interactive rounded-xl px-4 py-2 text-sm font-semibold ${value === tab.id ? 'limousine-selected-tab bg-white text-[var(--color-charcoal)]' : 'text-neutral-300 hover:bg-charcoal-light hover:text-white'}`}>{tab.label}</button>)}
    </div>
  );
}

function getSgYear() {
  return Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Singapore', year: 'numeric' }).format(new Date()));
}

function HoursTable({ rows, year, noun }: { rows: MonthlyHours[]; year: number; noun: string }) {
  const matching = rows.filter((row) => row.month.startsWith(`${year}-`));
  const names = Array.from(new Set(matching.map((row) => row.name)))
    .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));

  if (!names.length) {
    return <EmptyState bare title={`No completed ${noun} hours for ${year}`} description="Completed jobs with a recorded start and end time will appear here." />;
  }

  const hoursFor = (name: string, month: string) => matching
    .filter((row) => row.name === name && row.month === month)
    .reduce((sum, row) => sum + row.hours, 0);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[900px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-[var(--color-warm-border)] bg-[var(--color-cream)]">
            <th scope="col" className="sticky left-0 bg-[var(--color-cream)] px-4 py-3 font-semibold text-charcoal">{noun}</th>
            {MONTHS.map((month) => <th scope="col" key={month} className="px-3 py-3 text-right font-semibold text-charcoal">{month}</th>)}
            <th scope="col" className="px-4 py-3 text-right font-semibold text-charcoal">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {names.map((name) => {
            const monthHours = MONTHS.map((_, index) => hoursFor(name, `${year}-${String(index + 1).padStart(2, '0')}`));
            const total = monthHours.reduce((sum, hours) => sum + hours, 0);
            return (
              <tr key={name} className="hover:bg-amber-50/40">
                <th scope="row" className="sticky left-0 bg-white px-4 py-3 font-medium text-charcoal">{name}</th>
                {monthHours.map((hours, index) => <td key={MONTHS[index]} className="px-3 py-3 text-right tabular-nums text-neutral-700">{hours ? hours.toFixed(1) : '—'}</td>)}
                <td className="px-4 py-3 text-right font-semibold tabular-nums text-charcoal">{total.toFixed(1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function AnalyticsTab() {
  const [reportTab, setReportTab] = useState<ReportTab>('mtd');
  const [driverView, setDriverView] = useState<DriverView>('total');
  const [year, setYear] = useState(getSgYear);
  const [displayMode, setDisplayMode] = useState<DisplayMode>('table');
  const [selectedMonths, setSelectedMonths] = useState<number[]>(ALL_MONTHS);
  const [selectedEntities, setSelectedEntities] = useState<string[] | null>(null);
  const [stacked, setStacked] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const query = useQuery<AnalyticsResponse>({
    queryKey: ['limousine-analytics'],
    queryFn: async () => {
      const response = await fetch('/api/limousine/analytics');
      const body = await response.json().catch(() => ({})) as AnalyticsResponse;
      if (!response.ok || !body.success || !body.data) throw new Error(body.error ?? `Request failed (${response.status})`);
      return body;
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    enabled: reportTab !== 'mtd',
  });

  if (reportTab === 'mtd') {
    return (
      <section role="tabpanel" className="space-y-4 p-4" aria-label="Limousine analytics">
        <ReportTabs value={reportTab} onChange={setReportTab} />
        <MonthToDateReport />
      </section>
    );
  }

  if (query.isPending) return <div className="space-y-4"><CardSkeleton count={2} /></div>;
  if (query.isError) {
    return <EmptyState tone="error" title="Couldn't load limousine analytics" description={query.error.message} action={<Button variant="secondary" onClick={() => query.refetch()}>Retry</Button>} />;
  }
  if (!query.data.data) return <EmptyState title="No analytics data" description="The analytics service returned no report data." />;

  const data = query.data.data;
  const driverRows = data.drivers.filter((row) => row.source === driverView);
  const years = Array.from(new Set([...data.drivers, ...data.cars].map((row) => Number(row.month.slice(0, 4))).concat(getSgYear())))
    .sort((a, b) => b - a);

  const shownRows = reportTab === 'drivers' ? driverRows : data.cars;
  const entityNames = Array.from(new Set(shownRows.filter((row) => row.month.startsWith(`${year}-`)).map((row) => row.name)))
    .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  const visibleEntities = selectedEntities === null
    ? entityNames
    : entityNames.filter((name) => selectedEntities.includes(name));
  const chartRows = shownRows.filter((row) =>
    row.month.startsWith(`${year}-`)
    && selectedMonths.includes(Number(row.month.slice(5, 7)))
    && visibleEntities.includes(row.name),
  );
  const chartData = selectedMonths
    .filter((month) => ALL_MONTHS.includes(month))
    .sort((a, b) => a - b)
    .map((month) => {
      const label = MONTHS[month - 1];
      const values: Record<string, string | number> = { month: label };
      visibleEntities.forEach((name, index) => {
        values[`series${index}`] = chartRows
          .filter((row) => row.name === name && Number(row.month.slice(5, 7)) === month)
          .reduce((sum, row) => sum + row.hours, 0);
      });
      return values;
    });
  const chartBars = visibleEntities.map((name, index) => ({
    key: `series${index}`,
    label: name,
    color: CAT_PALETTE[index] ?? CAT_OTHER,
  }));

  function resetChartSelection() {
    setSelectedEntities(null);
    setSelectedMonths(ALL_MONTHS);
  }

  async function exportXlsx() {
    setIsExporting(true);
    setExportError('');
    const names = displayMode === 'chart' ? visibleEntities : entityNames;
    const months = displayMode === 'chart' ? selectedMonths : ALL_MONTHS;
    try {
      const response = await fetch('/api/limousine/analytics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, report: reportTab, driverView, months, names }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(error.error ?? `Export failed (${response.status})`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `limousine-${reportTab}-hours-${year}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Failed to export limousine analytics');
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <section role="tabpanel" className="space-y-4 p-4" aria-label="Limousine analytics">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ReportTabs value={reportTab} onChange={setReportTab} />
        <label className="flex items-center gap-2 text-sm font-medium text-neutral-700">
          Year
          <select aria-label="Analytics year" className="rounded-md border border-[var(--color-warm-border)] bg-white px-3 py-2 text-charcoal" value={year} onChange={(event) => { setYear(Number(event.target.value)); resetChartSelection(); }}>
            {years.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
      </div>

      {reportTab === 'drivers' && (
        <div role="tablist" aria-label="Driver hour categories" className="flex gap-1 border-b border-[var(--color-warm-border)]">
          {DRIVER_VIEWS.map((view) => <button key={view.id} type="button" role="tab" aria-selected={driverView === view.id} onClick={() => { setDriverView(view.id); resetChartSelection(); }} className={`interactive -mb-px border-b-2 px-4 py-2.5 text-sm font-semibold ${driverView === view.id ? 'border-[var(--color-primary)] text-white' : 'border-transparent text-neutral-300 hover:text-white'}`}>{view.label}</button>)}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Report display" className="inline-flex rounded-xl border border-[var(--color-warm-border)] bg-[var(--color-charcoal)] p-1">
          {(['table', 'chart'] as const).map((mode) => <button key={mode} type="button" aria-pressed={displayMode === mode} onClick={() => setDisplayMode(mode)} className={`interactive rounded-xl px-4 py-2 text-sm font-semibold capitalize ${displayMode === mode ? 'limousine-selected-tab bg-white text-[var(--color-charcoal)]' : 'text-neutral-300 hover:bg-charcoal-light hover:text-white'}`}>{mode === 'table' ? 'Table' : 'Bar chart'}</button>)}
        </div>
        <Button type="button" variant="outline" loading={isExporting} disabled={isExporting} onClick={exportXlsx}>Export XLSX</Button>
      </div>
      {exportError && <p role="alert" className="text-sm text-red-600">{exportError}</p>}

      <div className="card overflow-hidden">
        <div className="border-b border-[var(--color-warm-border)] px-5 py-4">
          <p className="label-th">{year} monthly report</p>
          <h2 className="mt-1 text-lg font-semibold text-charcoal">{reportTab === 'drivers' ? `${DRIVER_VIEWS.find((view) => view.id === driverView)?.label} driver hours` : 'Car hours'}</h2>
          <p className="mt-1 text-sm text-neutral-600">Completed jobs only. Hours use recorded start and end times. Transfers without a dropoff time are excluded.</p>
        </div>
        {displayMode === 'table'
          ? <HoursTable rows={shownRows} year={year} noun={reportTab === 'drivers' ? 'Driver' : 'Car'} />
          : (
            <div className="space-y-5 p-5">
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
                <fieldset className="space-y-2">
                  <legend className="text-sm font-semibold text-charcoal">Months</legend>
                  <div className="flex flex-wrap gap-2">
                    {MONTHS.map((month, index) => {
                      const monthNumber = index + 1;
                      const checked = selectedMonths.includes(monthNumber);
                      return <label key={month} className={`interactive inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${checked ? 'border-[var(--color-primary)] bg-amber-50 text-charcoal' : 'border-[var(--color-warm-border)] bg-white text-neutral-600'}`}>
                        <input type="checkbox" checked={checked} onChange={() => setSelectedMonths((current) => checked ? current.filter((value) => value !== monthNumber) : [...current, monthNumber])} />
                        {month}
                      </label>;
                    })}
                  </div>
                </fieldset>
                <fieldset className="space-y-2">
                  <legend className="text-sm font-semibold text-charcoal">{reportTab === 'drivers' ? 'Drivers' : 'Cars'}</legend>
                  <div className="flex gap-3 text-xs">
                    <button type="button" className="interactive font-semibold text-neutral-600 underline" onClick={() => setSelectedEntities(entityNames)}>Select all</button>
                    <button type="button" className="interactive font-semibold text-neutral-600 underline" onClick={() => setSelectedEntities([])}>Clear</button>
                  </div>
                  <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-[var(--color-warm-border)] bg-white p-2">
                    {entityNames.length ? entityNames.map((name) => <label key={name} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-charcoal hover:bg-amber-50">
                      <input type="checkbox" checked={visibleEntities.includes(name)} onChange={() => {
                        const current = new Set(visibleEntities);
                        if (current.has(name)) current.delete(name);
                        else current.add(name);
                        setSelectedEntities(Array.from(current));
                      }} />
                      <span className="truncate">{name}</span>
                    </label>) : <p className="px-2 py-1.5 text-sm text-neutral-500">No {reportTab === 'drivers' ? 'drivers' : 'cars'} for this year.</p>}
                  </div>
                </fieldset>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-neutral-700">
                <input type="checkbox" checked={stacked} onChange={(event) => setStacked(event.target.checked)} />
                Stack bars
              </label>
              {!selectedMonths.length || !visibleEntities.length
                ? <EmptyState bare title="Select months and people to display" description="Choose at least one month and one driver or car to draw the chart." />
                : chartRows.length
                  ? <GroupedBar data={chartData} xKey="month" bars={chartBars} height={360} stacked={stacked} />
                  : <EmptyState bare title="No hours for this selection" description="Choose a different year, month, or driver/car." />}
            </div>
          )}
      </div>
    </section>
  );
}
