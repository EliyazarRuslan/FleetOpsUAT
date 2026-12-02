// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACK_TO_BACK_ACTION_LABEL, BACK_TO_BACK_NEEDS_SIGNAL } from '@/lib/backToBack/copy';

vi.mock('@/components/mobile/MobilePhotoPicker', () => ({ default: () => null }));

import DashboardCheckSheet from './DashboardCheckSheet';

afterEach(cleanup);

function renderSheet(overrides: Partial<Parameters<typeof DashboardCheckSheet>[0]> = {}) {
  render(
    <DashboardCheckSheet
      isOpen onClose={vi.fn()} eyebrow="Replacement · Return" vehicleNumber="SKA5678B" energy="FUEL"
      floorKm={null} lastServiceKm={null} lastServiceDate={null} nextServiceKm={null} previousKm={null} previousLabel="At handover"
      confirmLabel="Confirm return" busyLabel="Saving…" busy={false} serverError="" onSubmit={vi.fn()} onSkipReturn={vi.fn()}
      {...overrides}
    />,
  );
}

describe('DashboardCheckSheet — Back-To-Back choice', () => {
  it('shows the third choice with the exact label and runs it', () => {
    const onChoose = vi.fn();
    renderSheet({ backToBack: { disabledReason: null, onChoose } });
    expect(screen.getByRole('button', { name: 'Replacement stays with customer' })).toBeTruthy();
    const choice = screen.getByRole('button', { name: BACK_TO_BACK_ACTION_LABEL });
    expect(BACK_TO_BACK_ACTION_LABEL).toBe('Replacement not available – Back-To-Back job');
    fireEvent.click(choice);
    expect(onChoose).toHaveBeenCalledTimes(1);
  });

  it('offline: shown disabled with "Back-To-Back needs signal"', () => {
    const onChoose = vi.fn();
    renderSheet({ backToBack: { disabledReason: BACK_TO_BACK_NEEDS_SIGNAL, onChoose } });
    const choice = screen.getByRole('button', { name: BACK_TO_BACK_ACTION_LABEL }) as HTMLButtonElement;
    expect(choice.disabled).toBe(true);
    expect(screen.getByText(BACK_TO_BACK_NEEDS_SIGNAL)).toBeTruthy();
    fireEvent.click(choice);
    expect(onChoose).not.toHaveBeenCalled();
  });

  // M4: at 390px the choice sat below the fold. With Back-To-Back offered,
  // both ways out (stays-out + Back-To-Back) come before the readings form.
  it('places both ways out before the readings form, so they show without scrolling', () => {
    renderSheet({ backToBack: { disabledReason: null, onChoose: vi.fn() } });
    const b2b = screen.getByRole('button', { name: BACK_TO_BACK_ACTION_LABEL });
    const staysOut = screen.getByRole('button', { name: 'Replacement stays with customer' });
    const mileage = screen.getByText('Mileage');
    const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(b2b, mileage)).toBe(true);
    expect(before(staysOut, mileage)).toBe(true);
    expect(before(staysOut, b2b)).toBe(true);
  });

  it('without Back-To-Back the stays-out choice keeps its place after the readings (normal jobs unchanged)', () => {
    renderSheet();
    const staysOut = screen.getByRole('button', { name: 'Replacement stays with customer' });
    const mileage = screen.getByText('Mileage');
    expect(Boolean(mileage.compareDocumentPosition(staysOut) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });

  it('not offered (scope refused / table missing / not the RETURN check) → absent', () => {
    renderSheet();
    expect(screen.queryByRole('button', { name: BACK_TO_BACK_ACTION_LABEL })).toBeNull();
  });
});
