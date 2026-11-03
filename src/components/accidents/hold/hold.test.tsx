// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AccidentHold } from '@/lib/accidents/bookingHold';
import AccidentHoldAlert from './AccidentHoldAlert';
import AccidentHoldDialog from './AccidentHoldDialog';

afterEach(cleanup);

const HOLD: AccidentHold = {
  level: 'BLOCK', plate: 'SBA1234A', caseId: 'c1', incidentNo: 'ACC-2026-00007', status: 'UNDER_REPAIR', severity: 'MAJOR',
};

describe('AccidentHoldAlert', () => {
  it('renders nothing without a hold', () => {
    const { container } = render(<AccidentHoldAlert hold={null} />);
    expect(container.innerHTML).toBe('');
    render(<AccidentHoldAlert hold={{ ...HOLD, level: 'NONE' }} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('block: names the case, says it cannot go out, links to the drawer', () => {
    render(<AccidentHoldAlert hold={HOLD} />);
    expect(screen.getByRole('alert').textContent).toContain('SBA1234A has open accident case ACC-2026-00007 (Under repair).');
    expect(screen.getByRole('alert').textContent).toContain('cannot be booked out');
    expect(screen.getByRole('link', { name: 'Open case' }).getAttribute('href')).toBe('/accidents?tab=incidents&case=c1');
  });

  it('warn: amber tone and a softer next step', () => {
    render(<AccidentHoldAlert hold={{ ...HOLD, level: 'WARN', status: 'REPORTED', severity: 'MINOR' }} />);
    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('status-warning');
    expect(alert.textContent).toContain('can still be booked out');
  });
});

describe('AccidentHoldDialog', () => {
  const state = (canOverride: boolean) => ({
    conflict: { hold: HOLD, canOverride, message: 'blocked' },
    onOverride: vi.fn(),
    onClose: vi.fn(),
  });

  it('nothing while closed', () => {
    const { container } = render(<AccidentHoldDialog state={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('with override permission: needs a 10+ character reason, then retries with it', () => {
    const s = state(true);
    render(<AccidentHoldDialog state={s} />);
    const go = screen.getByRole('button', { name: 'Override and book' });
    fireEvent.change(screen.getByLabelText(/Reason for the override/), { target: { value: 'too short' } });
    expect(go).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText(/Reason for the override/), { target: { value: ' Customer accepted the dent ' } });
    fireEvent.click(go);
    expect(s.onOverride).toHaveBeenCalledWith('Customer accepted the dent');
  });

  it('without permission: no reason field, names the incident and who to ask', () => {
    const s = state(false);
    render(<AccidentHoldDialog state={s} />);
    expect(screen.queryByLabelText(/Reason/)).toBeNull();
    expect(screen.getByRole('dialog').textContent).toContain('Ask a manager to override the hold');
    expect(screen.getByRole('dialog').textContent).toContain('ACC-2026-00007');
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(s.onClose).toHaveBeenCalled();
    expect(s.onOverride).not.toHaveBeenCalled();
  });
});
