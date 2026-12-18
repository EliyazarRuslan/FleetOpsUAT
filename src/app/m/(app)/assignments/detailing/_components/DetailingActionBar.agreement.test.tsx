/** @vitest-environment jsdom */
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGREEMENT_SIGN_REASON, deriveNextAction, type NextActionInput } from '../_lib/nextAction';
import type { AgreementHold } from '../_lib/useVisitMilestones';

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push }), usePathname: () => '/m/assignments/detailing' }));
import VisitActionArea, { type ActionBusy, type ActionHandlers } from './DetailingActionBar';

afterEach(() => {
  cleanup();
  nav.push.mockReset();
});

const input: NextActionInput = {
  isCompleted: false, reopenStatus: null, scopeLocked: false, notStarted: false, submitError: '',
  startBlockedReason: null, manualStart: false, isReadyReturn: false, openRental: true, closeRental: false,
  submitLocked: false, showCollected: false, collected: false, showDelivered: true, delivered: false,
  showReturn: false, returned: false, showScopeCompleted: true, scopeCompleted: false, openClose: false,
  readingRequired: false, submitToWorkshop: false,
};
const idle: ActionBusy = {
  saving: false, submitting: false, scopeCompleting: false, starting: false, departing: false, collecting: false,
  returning: false, delivering: false, failing: false, reopening: false,
};
const handlers = (): ActionHandlers => ({
  onReopen: vi.fn(), onDepart: vi.fn(), onStart: vi.fn(), onCollected: vi.fn(), onDelivered: vi.fn(), onReturn: vi.fn(),
  onScopeCompleted: vi.fn(), onSubmit: vi.fn(), onSave: vi.fn(), onFailed: vi.fn(),
});

function renderBar(over: Partial<NextActionInput>, hold: AgreementHold | null = null, onBeforeLeave = vi.fn(async () => true)) {
  const h = handlers();
  render(
    <VisitActionArea
      reviewMode={false}
      plan={deriveNextAction({ ...input, ...over })}
      busy={idle}
      handlers={h}
      feedback={{ submitError: '', offlineFlash: false, savedFlash: false, requiredHint: null, agreementHold: hold }}
      openRental
      agreementLink={{ assignmentId: '7', onBeforeLeave }}
    />,
  );
  return { h, onBeforeLeave };
}

describe('VisitActionArea — rental agreement', () => {
  it('locked Delivered shows the reason and "Get agreement signed", which saves then opens the sign screen', async () => {
    const { onBeforeLeave } = renderBar({ agreementToSign: true });
    expect(screen.getByRole('button', { name: 'Delivered' })).toBeDisabled();
    expect(screen.getByText(AGREEMENT_SIGN_REASON)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Get agreement signed' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/m/assignments/detailing/agreement?id=7'));
    expect(onBeforeLeave).toHaveBeenCalled();
  });

  it('a failed save keeps the CCR on the job', async () => {
    renderBar({ agreementToSign: true }, null, vi.fn(async () => false));
    fireEvent.click(screen.getByRole('button', { name: 'Get agreement signed' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Get agreement signed' })).not.toHaveAttribute('aria-busy'));
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('a queued sign: Delivered enabled, no link', () => {
    renderBar({ agreementToSign: true, agreementPending: 'sign' });
    expect(screen.getByRole('button', { name: 'Delivered' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Get agreement signed' })).not.toBeInTheDocument();
  });

  it('still uploading: Retry presses Delivered again; "Can\'t get signature" opens the sign screen', async () => {
    const { h } = renderBar({ agreementToSign: true, agreementPending: 'sign' }, 'uploading');
    expect(screen.getByRole('alert')).toHaveTextContent('Signature still uploading');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.onDelivered).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: "Can't get signature" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/m/assignments/detailing/agreement?id=7'));
  });

  it('server wants a signature: the reason with "Get agreement signed", no Retry', () => {
    renderBar({}, 'required');
    expect(screen.getByRole('alert')).toHaveTextContent(AGREEMENT_SIGN_REASON);
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Get agreement signed' })).toBeInTheDocument();
  });
});

describe('VisitActionArea — agreement hold, said once', () => {
  it('"required" with the primary already locked for the agreement shows the reason once', () => {
    renderBar({ agreementToSign: true }, 'required');
    expect(screen.getAllByText(AGREEMENT_SIGN_REASON)).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Get agreement signed' })).toHaveLength(1);
  });

  it('while Delivered is busy, the hold\'s link waits too', () => {
    const h = handlers();
    render(
      <VisitActionArea
        reviewMode={false}
        plan={deriveNextAction({ ...input, agreementToSign: true, agreementPending: 'sign' })}
        busy={{ ...idle, delivering: true }}
        handlers={h}
        feedback={{ submitError: '', offlineFlash: false, savedFlash: false, requiredHint: null, agreementHold: 'uploading' }}
        openRental
        agreementLink={{ assignmentId: '7' }}
      />,
    );
    expect(screen.getByRole('button', { name: "Can't get signature" })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled();
  });
});

it.each([null, 'sign', 'unable'] as const)('keeps a single signing link after delivery with pending %s', async pending => {
  const { onBeforeLeave } = renderBar({ delivered: true, agreementToSign: !pending, agreementPending: pending });
  fireEvent.click(screen.getByRole('button', { name: 'Get agreement signed' }));
  await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/m/assignments/detailing/agreement?id=7'));
  expect(onBeforeLeave).toHaveBeenCalledOnce();
});

it('does not offer signing after the visit closes', () => {
  renderBar({ delivered: true, scopeCompleted: true, agreementToSign: true });
  expect(screen.queryByRole('button', { name: 'Get agreement signed' })).toBeNull();
});
