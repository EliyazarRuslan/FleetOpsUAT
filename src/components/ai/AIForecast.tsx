'use client';

import { useState, useEffect, useCallback } from 'react';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- recharts is the forecast view's primary content; lazy loading would just delay above-the-fold render with a skeleton flash
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, Area, AreaChart } from 'recharts';
import ResponsiveContainer from '@/components/security/CspResponsiveContainer';
import { SkeletonChart } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';
import { CHART, CAT_PALETTE } from '@/components/charts/chart-tokens';

// Series colors come off the shared chart palette: measured history takes a
// CAT_PALETTE slot, projections take brand gold so the dashed forecast line
// reads as the same "projected" series on both charts.
const ACTUAL_WO = CAT_PALETTE[1];
const ACTUAL_HIRE = CHART.emerald;
const FORECAST = CHART.primary;

interface ForecastData {
  historical: { woMonths: string[]; woCounts: number[]; hireMonths: string[]; hireCounts: number[] };
  forecast: { months: string[]; workOrders: { forecast: number[]; lower: number[]; upper: number[] }; hires: { forecast: number[]; lower: number[]; upper: number[] } };
}

export default function AIForecast() {
  const [data, setData] = useState<ForecastData | null>(null);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- isLoading IS read in render: `if (isLoading && !data) return <SkeletonChart />` first-load gate
  const [isLoading, setIsLoading] = useState(true);
  // react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- isError IS read in render: `if (isError) return <EmptyState tone="error" />` error branch
  const [isError, setIsError] = useState(false);

  const load = useCallback(() => {
    setIsLoading(true);
    setIsError(false);
    fetch('/api/ai/forecast')
      .then(r => {
        if (!r.ok) throw new Error('Failed');
        return r.json();
      })
      .then(d => {
        setData(d);
        setIsLoading(false);
      })
      .catch(() => {
        setIsError(true);
        setIsLoading(false);
      });
  }, []);

  // load() is a stable useCallback whose state updates drive the loading lifecycle.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  if (isError) {
    return (
      <EmptyState
        tone="error"
        title="Couldn't load forecast"
        description="The forecast service returned an error. Check your connection and try again."
        action={<Button variant="secondary" onClick={load}>Retry</Button>}
      />
    );
  }

  // Skeleton only on first load with no prior data.
  if (isLoading && !data) return <SkeletonChart />;

  if (!data) {
    return (
      <EmptyState
        title="No forecast data available"
        description="There isn't enough history to project demand yet."
      />
    );
  }

  // Build chart data for WOs
  const woChartData = [
    ...data.historical.woMonths.map((m, i) => ({ month: m, actual: data.historical.woCounts[i], forecast: null as number | null, lower: null as number | null, upper: null as number | null })),
    ...data.forecast.months.map((m, i) => ({ month: m, actual: null as number | null, forecast: data.forecast.workOrders.forecast[i], lower: data.forecast.workOrders.lower[i], upper: data.forecast.workOrders.upper[i] })),
  ];

  const hireChartData = [
    ...data.historical.hireMonths.map((m, i) => ({ month: m, actual: data.historical.hireCounts[i], forecast: null as number | null, lower: null as number | null, upper: null as number | null })),
    ...data.forecast.months.map((m, i) => ({ month: m, actual: null as number | null, forecast: data.forecast.hires.forecast[i], lower: data.forecast.hires.lower[i], upper: data.forecast.hires.upper[i] })),
  ];

  // a11y summaries for chart figures
  const woForecastValues = data.forecast.workOrders.forecast;
  const woAvg = woForecastValues.length ? Math.round(woForecastValues.reduce((s, v) => s + v, 0) / woForecastValues.length) : 0;
  const woPeak = woForecastValues.length ? Math.max(...woForecastValues) : 0;
  const woPeakMonth = woForecastValues.length ? data.forecast.months[woForecastValues.indexOf(woPeak)] : '';
  const woSummary = woForecastValues.length
    ? `Work order demand forecast over next 6 months: average ${woAvg}, peak ${woPeak} in ${woPeakMonth}`
    : 'Work order demand forecast: no data';

  const hireForecastValues = data.forecast.hires.forecast;
  const hireAvg = hireForecastValues.length ? Math.round(hireForecastValues.reduce((s, v) => s + v, 0) / hireForecastValues.length) : 0;
  const hirePeak = hireForecastValues.length ? Math.max(...hireForecastValues) : 0;
  const hirePeakMonth = hireForecastValues.length ? data.forecast.months[hireForecastValues.indexOf(hirePeak)] : '';
  const hireSummary = hireForecastValues.length
    ? `Hire demand forecast over next 6 months: average ${hireAvg}, peak ${hirePeak} in ${hirePeakMonth}`
    : 'Hire demand forecast: no data';

  return (
    <div className="space-y-6">
      <div className="bg-surface-raised rounded-xl border border-neutral-200 p-5">
        <h3 id="ai-forecast-wo-heading" className="text-sm font-semibold text-neutral-700 mb-4">Work Order Demand Forecast (6-month)</h3>
        <span id="ai-forecast-wo-summary" className="sr-only">{woSummary}</span>
        <figure role="img" aria-labelledby="ai-forecast-wo-heading ai-forecast-wo-summary">
        <ResponsiveContainer width="100%" height={320}>
          <AreaChart data={woChartData}>
            <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
            <XAxis dataKey="month" tick={{ fontSize: 10, fill: CHART.text }} />
            <YAxis tick={{ fontSize: 11, fill: CHART.text }} />
            <Tooltip />
            <Legend />
            <Area type="monotone" dataKey="upper" stroke="none" fill={`color-mix(in srgb, ${ACTUAL_WO} 12.5%, transparent)`} name="Upper Bound" />
            <Area type="monotone" dataKey="lower" stroke="none" fill={CHART.surface} name="Lower Bound" />
            <Line type="monotone" dataKey="actual" stroke={ACTUAL_WO} strokeWidth={2} dot={{ r: 2 }} name="Actual" connectNulls={false} />
            <Line type="monotone" dataKey="forecast" stroke={FORECAST} strokeWidth={2} strokeDasharray="5 5" dot={{ r: 3 }} name="Forecast" connectNulls={false} />
          </AreaChart>
        </ResponsiveContainer>
        </figure>
      </div>

      <div className="bg-surface-raised rounded-xl border border-neutral-200 p-5">
        <h3 id="ai-forecast-hire-heading" className="text-sm font-semibold text-neutral-700 mb-4">Hire Demand Forecast (6-month)</h3>
        <span id="ai-forecast-hire-summary" className="sr-only">{hireSummary}</span>
        <figure role="img" aria-labelledby="ai-forecast-hire-heading ai-forecast-hire-summary">
        <ResponsiveContainer width="100%" height={320}>
          <LineChart data={hireChartData}>
            <CartesianGrid strokeDasharray="3 3" stroke={CHART.grid} />
            <XAxis dataKey="month" tick={{ fontSize: 10, fill: CHART.text }} />
            <YAxis tick={{ fontSize: 11, fill: CHART.text }} />
            <Tooltip />
            <Legend />
            <Line type="monotone" dataKey="actual" stroke={ACTUAL_HIRE} strokeWidth={2} dot={{ r: 2 }} name="Actual" connectNulls={false} />
            <Line type="monotone" dataKey="forecast" stroke={FORECAST} strokeWidth={2} strokeDasharray="5 5" dot={{ r: 3 }} name="Forecast" connectNulls={false} />
          </LineChart>
        </ResponsiveContainer>
        </figure>
      </div>
    </div>
  );
}
