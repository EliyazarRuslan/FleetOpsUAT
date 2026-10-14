// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EarlyJobView } from '@/lib/claims/earlyStart';
import EarlyJobBar from './EarlyJobBar';

afterEach(cleanup);

const view = (over: Partial<EarlyJobView> = {}): EarlyJobView => ({
  state: 'SCHEDULED', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false, ...over,
});
const at = (hhmm: string) => new Date(`2026-10-14T${hhmm}:00+08:00`).toISOString();
type Props = Parameters<typeof EarlyJobBar>[0];
const bar = (v: EarlyJobView, extra: Partial<Props> = {}) =>
  render(<EarlyJobBar view={v} started={false} departOpen departing={false} queued={false} error="" onDepart={vi.fn()} {...extra} />);

describe('EarlyJobBar', () => {
  it('shows the $25 badge and Depart on a scheduled Early Job', () => {
    const onDepart = vi.fn();
    bar(view(), { onDepart });
    expect(screen.getByText('$25 Early Job — depart before 08:30')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Depart' }));
    expect(onDepart).toHaveBeenCalled();
    expect(screen.getByText('Tap when you leave for the job')).toBeTruthy();
  });

  it('keeps Depart disabled before 07:00', () => {
    const onDepart = vi.fn();
    bar(view(), { onDepart, departOpen: false });
    const btn = screen.getByRole('button', { name: 'Depart' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText('Depart opens at 07:00')).toBeTruthy();
  });

  it('confirms an on-time Depart', () => {
    bar(view({ state: 'ON_TIME', departedAt: at('08:12') }));
    expect(screen.getByText('Departed 08:12 ✓')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Depart' })).toBeNull();
    expect(screen.queryByText(/Early Job —/)).toBeNull();
  });

  it('says a late or capped Depart is held for Traffic', () => {
    bar(view({ state: 'LATE', departedAt: at('08:41') }));
    expect(screen.getByText('Departed 08:41 — held for Traffic')).toBeTruthy();
    cleanup();
    bar(view({ state: 'LATE', departedAt: at('08:05'), capReached: true }));
    expect(screen.getByText('Departed 08:05 — already have an early $25 today, held for Traffic')).toBeTruthy();
  });

  it('shows a queued Depart as waiting to sync', () => {
    bar(view({ departedAt: at('08:12') }), { queued: true });
    expect(screen.getByText('Departed 08:12 — will sync when online')).toBeTruthy();
  });

  it('offers Depart on an untagged job without the badge, and hides once started', () => {
    bar(view({ state: 'UNTAGGED' }));
    expect(screen.queryByText(/Early Job/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Depart' })).toBeTruthy();
    cleanup();
    const { container } = bar(view({ state: 'UNTAGGED' }), { started: true });
    expect(container.innerHTML).toBe('');
  });

  it('keeps the result line after Start', () => {
    bar(view({ state: 'ON_TIME', departedAt: at('08:12') }), { started: true });
    expect(screen.getByText('Departed 08:12 ✓')).toBeTruthy();
  });

  it('shows the server error', () => {
    bar(view(), { error: 'Depart opens at 07:00 on the job day (2026-10-14)' });
    expect(screen.getByRole('alert').textContent).toBe('Depart opens at 07:00 on the job day (2026-10-14)');
  });

  it('keeps one polite live region mounted and swaps only its text', () => {
    const { container, rerender } = bar(view());
    const live = container.querySelector('[aria-live="polite"]');
    expect(live).not.toBeNull();
    expect(live?.textContent).toBe('');
    rerender(<EarlyJobBar view={view({ state: 'ON_TIME', departedAt: at('08:12') })} started={false} departOpen
      departing={false} queued={false} error="" onDepart={vi.fn()} />);
    expect(container.querySelector('[aria-live="polite"]')).toBe(live);
    expect(live?.textContent).toBe('Departed 08:12 ✓');
  });
});

