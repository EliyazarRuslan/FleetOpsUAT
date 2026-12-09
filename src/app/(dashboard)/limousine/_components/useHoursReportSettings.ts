'use client';

import { useState } from 'react';
import { ALL_MONTHS } from '../_lib/analyticsView';

export type DriverView = 'total' | 'limousine' | 'chauffeur';
export type DisplayMode = 'table' | 'chart';

export const DRIVER_VIEWS: { id: DriverView; label: string }[] = [
  { id: 'total', label: 'Total' },
  { id: 'limousine', label: 'Limousine jobs' },
  { id: 'chauffeur', label: 'Chauffeur jobs' },
];

const SG_YEAR = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Singapore', year: 'numeric' });
export const sgYear = () => Number(SG_YEAR.format(new Date()));

/** The hours report's own settings — kept by the Analytics tab, so they survive a trip to Month-To-Date. */
export function useHoursReportSettings() {
  const [driverView, setDriverView] = useState<DriverView>('total');
  const [year, setYear] = useState(sgYear);
  const [displayMode, setDisplayMode] = useState<DisplayMode>('table');
  const [selectedMonths, setSelectedMonths] = useState<number[]>(ALL_MONTHS);
  const [selectedEntities, setSelectedEntities] = useState<string[] | null>(null);
  const [stacked, setStacked] = useState(false);
  const resetChartSelection = () => { setSelectedEntities(null); setSelectedMonths(ALL_MONTHS); };
  return {
    driverView, year, displayMode, selectedMonths, selectedEntities, stacked,
    setDisplayMode, setSelectedMonths, setSelectedEntities, setStacked,
    chooseYear: (next: number) => { setYear(next); resetChartSelection(); },
    chooseDriverView: (next: DriverView) => { setDriverView(next); resetChartSelection(); },
  };
}

export type HoursReportSettings = ReturnType<typeof useHoursReportSettings>;
