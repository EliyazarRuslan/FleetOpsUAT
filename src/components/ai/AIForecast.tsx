'use client';

import { useState, useEffect, useCallback } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, Area, AreaChart } from 'recharts';
import { SkeletonChart } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Button from '@/components/ui/Button';

interface ForecastData {
  historical: { woMonths: string[]; woCounts: number[]; hireMonths: string[]; hireCounts: number[] };
  forecast: { months: string[]; workOrders: { forecast: number[]; lower: number[]; upper: number[] }; hires: { forecast: number[]; lower: number[]; upper: number[] } };
}

export default function AIForecast() {
  const [data, setData] = useState<ForecastData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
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

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-neutral-200 p-5">
        <h3 className="text-sm font-semibold text-neutral-700 mb-4">Work Order Demand Forecast (6-month)</h3>
        <ResponsiveContainer width="100%" height={320}>
          <AreaChart data={woChartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="month" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip />
            <Legend />
            <Area type="monotone" dataKey="upper" stroke="none" fill="#3b82f620" name="Upper Bound" />
            <Area type="monotone" dataKey="lower" stroke="none" fill="#ffffff" name="Lower Bound" />
            <Line type="monotone" dataKey="actual" stroke="#3b82f6" strokeWidth={2} dot={{ r: 2 }} name="Actual" connectNulls={false} />
            <Line type="monotone" dataKey="forecast" stroke="#f59e0b" strokeWidth={2} strokeDasharray="5 5" dot={{ r: 3 }} name="Forecast" connectNulls={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="bg-white rounded-xl border border-neutral-200 p-5">
        <h3 className="text-sm font-semibold text-neutral-700 mb-4">Hire Demand Forecast (6-month)</h3>
        <ResponsiveContainer width="100%" height={320}>
          <LineChart data={hireChartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="month" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip />
            <Legend />
            <Line type="monotone" dataKey="actual" stroke="#10b981" strokeWidth={2} dot={{ r: 2 }} name="Actual" connectNulls={false} />
            <Line type="monotone" dataKey="forecast" stroke="#f59e0b" strokeWidth={2} strokeDasharray="5 5" dot={{ r: 3 }} name="Forecast" connectNulls={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
