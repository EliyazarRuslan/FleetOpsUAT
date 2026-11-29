// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import KanbanView from './KanbanView';
import SummaryStrip from './SummaryStrip';
import type { DetailingJob } from '../_lib/types';

afterEach(cleanup);

// jsdom has no ResizeObserver; the board's proxy scrollbar measures with one.
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });

const LIVE = [
  { key: '0930', label: '0930 - 1000', maxSlots: 15 },
  { key: '1130', label: '1130 - 1200', maxSlots: 15 },
  { key: '1330', label: '1330 - 1400', maxSlots: 15 },
];
const job = (id: string) => ({ id, vehicleNumber: id, status: 'PENDING' }) as unknown as DetailingJob;
const detail = {
  slots: { '0930': [], '1130': [], '1330': [job('SBA1')] } as Record<string, DetailingJob[]>,
  // 1330 also holds one completed job — booked counts it, the board lists one card.
  slotBooked: { '1330': 2 },
};

describe('Board capacity = Table capacity', () => {
  it('reads the live capacities and the shared booked count, not the seed 9/9/7', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <KanbanView
          detail={detail}
          timedSlots={LIVE}
          date="2026-10-11"
          waitlist={[]}
          breakdowns={[]}
          setExpandedKanbanJob={vi.fn()}
          setExpandedId={vi.fn()}
          switchToTableView={vi.fn()}
        />
      </QueryClientProvider>,
    );
    const bars = screen.getAllByRole('progressbar').map((b) => b.getAttribute('aria-label'));
    expect(bars).toEqual(['0 of 15 booked', '0 of 15 booked', '2 of 15 booked']);
    expect(screen.getByText('Open breakdown cases')).toBeTruthy();
    // The bar must stay below the lanes rather than floating over their cards.
    const scrollbar = document.querySelector('[aria-label="Scroll the board sideways"]')!;
    expect(scrollbar.classList.contains("sticky")).toBe(false);
    expect(scrollbar.classList.contains("relative")).toBe(true);
    // Only one bar: the scroller's own native scrollbar is hidden behind the proxy.
    expect(scrollbar.previousElementSibling?.classList.contains('scrollbar-none')).toBe(true);
  });

  it('breakdown cards drop the planner boilerplate prefix', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <KanbanView
          detail={detail}
          timedSlots={LIVE}
          date="2026-10-11"
          waitlist={[]}
          breakdowns={[{ id: 'b1', status: 'OPEN', summary: 'Breakdown job from Command Center: Flat tyre', vehicle: { vehicleNumber: 'SBB2B' } }]}
          setExpandedKanbanJob={vi.fn()}
          setExpandedId={vi.fn()}
          switchToTableView={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText('Flat tyre')).toBeTruthy();
    expect(screen.queryByText(/Breakdown job from Command Center/)).toBeNull();
  });

  it('KPI slot tiles show the same booked count against the same capacity', () => {
    render(
      <SummaryStrip
        summary={{ total: 2, picCount: 1, completed: 1 }}
        detail={detail}
        timedSlots={LIVE}
        waitlistCount={0}
        breakdownCount={0}
        readyReturnCount={0}
      />,
    );
    expect(screen.getAllByText('0/15')).toHaveLength(2);
    expect(screen.getByText('2/15')).toBeTruthy();
    expect(screen.getByText('Excl. cancelled')).toBeTruthy();
  });
});
