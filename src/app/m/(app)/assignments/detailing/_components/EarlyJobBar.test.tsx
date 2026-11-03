// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EarlyJobView } from '@/lib/claims/earlyStart';
import { ACTION_EFFECT } from '@/lib/mobile/statusLanguage';
import { deriveNextAction, type NextActionInput } from '../_lib/nextAction';
import { departInput } from '../_lib/detailingView';
import EarlyJobBar from './EarlyJobBar';
import VisitActionArea, { type ActionBusy, type ActionHandlers } from './DetailingActionBar';

afterEach(cleanup);

const view = (over: Partial<EarlyJobView> = {}): EarlyJobView => ({
  state: 'SCHEDULED', departedAt: null, cutoff: '08:30', opensAt: '07:00', amount: 25, capReached: false, ...over,
});
const at = (hhmm: string) => new Date(`2026-10-14T${hhmm}:00+08:00`).toISOString();

const notStarted: NextActionInput = {
  isCompleted: false, reopenStatus: null, scopeLocked: false, notStarted: true, submitError: '',
  startBlockedReason: null, manualStart: true, isReadyReturn: false, openRental: false, closeRental: false,
  submitLocked: false, showCollected: false, collected: false, showDelivered: false, delivered: false,
  showReturn: false, returned: false, showScopeCompleted: false, scopeCompleted: false, openClose: false,
  readingRequired: true, submitToWorkshop: false,
};
const idle: ActionBusy = {
  saving: false, submitting: false, scopeCompleting: false, starting: false, departing: false, collecting: false,
  returning: false, delivering: false, failing: false, reopening: false,
};
const handlers = (): ActionHandlers => ({
  onReopen: vi.fn(), onDepart: vi.fn(), onStart: vi.fn(), onCollected: vi.fn(), onDelivered: vi.fn(),
  onReturn: vi.fn(), onScopeCompleted: vi.fn(), onSubmit: vi.fn(), onSave: vi.fn(), onFailed: vi.fn(),
});

interface Extra { departOpen?: boolean; departing?: boolean; queued?: boolean; error?: string; h?: ActionHandlers }

/** The unstarted visit's action bar: Depart from the plan, the status above it (as the page wires it). */
function bar(v: EarlyJobView, extra: Extra = {}) {
  const h = extra.h ?? handlers();
  const early = { view: v, departOpen: extra.departOpen ?? true, blocksStart: Boolean(extra.departing), holdsStart: v.state === 'SCHEDULED' && !v.departedAt, manualStart: true };
  const plan = deriveNextAction({
    ...notStarted,
    startBlockedReason: early.blocksStart ? 'Saving Depart…' : null,
    depart: departInput(early),
  });
  const status = <EarlyJobBar view={v} started={false} queued={extra.queued ?? false} error={extra.error ?? ''} />;
  const ui = (s: typeof status) => (
    <VisitActionArea
      reviewMode={false}
      plan={plan}
      busy={{ ...idle, departing: Boolean(extra.departing) }}
      handlers={h}
      feedback={{ submitError: '', offlineFlash: false, savedFlash: false, requiredHint: null }}
      openRental={false}
      departStatus={s}
    />
  );
  return { ...render(ui(status)), h };
}

describe('EarlyJobBar in the visit action bar', () => {
  it('shows the $25 tag and Depart on a scheduled Early Job', () => {
    const { h } = bar(view());
    expect(screen.getByText('$25 Early Job — depart before 08:30')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Depart' }));
    expect(h.onDepart).toHaveBeenCalled();
    expect(screen.getByText(ACTION_EFFECT.depart)).toBeTruthy();
  });

  it('keeps Depart disabled before 07:00', () => {
    bar(view(), { departOpen: false });
    const btn = screen.getByRole('button', { name: 'Depart' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText('Depart opens at 07:00.')).toBeTruthy();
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

  it('offers Depart on an untagged job without the tag, and hides once started', () => {
    bar(view({ state: 'UNTAGGED' }));
    expect(screen.queryByText(/Early Job/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Depart' })).toBeTruthy();
    cleanup();
    const { container } = render(<EarlyJobBar view={view({ state: 'UNTAGGED' })} started queued={false} error="" />);
    expect(container.innerHTML).toBe('');
  });

  it('keeps the result line after Start', () => {
    render(<EarlyJobBar view={view({ state: 'ON_TIME', departedAt: at('08:12') })} started queued={false} error="" />);
    expect(screen.getByText('Departed 08:12 ✓')).toBeTruthy();
  });

  it('shows the server error', () => {
    bar(view(), { error: 'Depart opens at 07:00 on the job day (2026-10-14)' });
    expect(screen.getByRole('alert').textContent).toBe('Depart opens at 07:00 on the job day (2026-10-14)');
  });

  it('keeps one polite live region mounted and swaps only its text', () => {
    const { container, rerender } = render(<EarlyJobBar view={view()} started={false} queued={false} error="" />);
    const live = container.querySelector('[aria-live="polite"]');
    expect(live).not.toBeNull();
    expect(live?.textContent).toBe('');
    rerender(<EarlyJobBar view={view({ state: 'ON_TIME', departedAt: at('08:12') })} started={false} queued={false} error="" />);
    expect(container.querySelector('[aria-live="polite"]')).toBe(live);
    expect(live?.textContent).toBe('Departed 08:12 ✓');
  });

  it('a Depart in flight holds Start (Start never overtakes it)', () => {
    bar(view({ state: 'UNTAGGED' }), { departing: true });
    expect((screen.getByRole('button', { name: /Start Job/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText('Saving Depart…').length).toBeGreaterThan(0);
  });
});
