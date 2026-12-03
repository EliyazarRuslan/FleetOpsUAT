// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CalendarDayCell from './CalendarDayCell';
import CalendarView from './CalendarView';
import type { MonthCell } from '../_lib/calendar';

const CELL: MonthCell = { iso: '2026-11-02', day: 2, inMonth: true, weekday: 0 };

function renderCell(pastOpen: number, isSelected = false) {
  render(
    <CalendarDayCell cell={CELL} day={undefined} capacities={{}} isToday={false} isSelected={isSelected} isRover pastOpen={pastOpen} onPick={vi.fn()} />,
  );
  return screen.getByRole('button');
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('CalendarDayCell — past open signal', () => {
  it('carries the flat inset-bar class when a past day still has open jobs', () => {
    expect(renderCell(2).classList.contains('flat-past-open')).toBe(true);
  });

  it('does not carry it when nothing is open', () => {
    expect(renderCell(0).classList.contains('flat-past-open')).toBe(false);
  });

  it('keeps it alongside the selection mark', () => {
    const btn = renderCell(1, true);
    expect(btn.classList.contains('flat-past-open')).toBe(true);
    expect(btn.classList.contains('flat-selected')).toBe(true);
  });
});

function renderDay({ isToday = false, isSelected = false, weekday = 0 }: { isToday?: boolean; isSelected?: boolean; weekday?: number }) {
  render(
    <CalendarDayCell cell={{ ...CELL, weekday }} day={undefined} capacities={{}} isToday={isToday} isSelected={isSelected} isRover pastOpen={0} onPick={vi.fn()} />,
  );
  return screen.getByRole('button');
}

describe('CalendarDayCell — today vs the picked day', () => {
  it('marks the picked day with the flat selection', () => {
    const btn = renderDay({ isSelected: true });
    expect(btn.classList.contains('flat-selected')).toBe(true);
    expect(btn.getAttribute('aria-current')).toBe('date');
  });

  it('marks today (not picked) with a gold day number only — no selection fill or bar', () => {
    const btn = renderDay({ isToday: true });
    expect(btn.classList.contains('flat-selected')).toBe(false);
    expect(screen.getByText('2').className).toContain('text-[var(--color-primary-accessible)]');
  });

  it('carries the calendar-day hook for the flat focus and hover rules', () => {
    expect(renderDay({}).classList.contains('flat-cal-day')).toBe(true);
  });

  it('tags an unpicked weekend day so its hover can darken the tint', () => {
    const SATURDAY = 5;
    expect(renderDay({ weekday: SATURDAY }).classList.contains('flat-cal-weekend')).toBe(true);
    cleanup();
    expect(renderDay({ weekday: SATURDAY, isSelected: true }).classList.contains('flat-cal-weekend')).toBe(false);
  });
});

describe('CalendarView — loading skeleton', () => {
  it('matches the loaded grid: rule borders, no transparent gaps', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CalendarView selectedDate="2026-11-02" onPickDate={vi.fn()} />
      </QueryClientProvider>,
    );
    const loading = screen.getByLabelText('Loading month');
    expect(loading.className).not.toContain('gap-px');
    const cell = loading.firstElementChild as HTMLElement;
    expect(cell.className).toContain('border-b');
    expect(cell.className).toContain('border-r');
    expect(cell.className).not.toContain('gap-px');
  });
});
