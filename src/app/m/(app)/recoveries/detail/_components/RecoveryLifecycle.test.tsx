/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RecoveryLifecycle from './RecoveryLifecycle';
import type { RecoveryDetail } from './types';

afterEach(cleanup);

const detail = (over: Partial<RecoveryDetail>) => ({ status: 'OPEN', vouchersIssued: 0, photos: [], ...over }) as RecoveryDetail;
const props = { accepting: false, updating: false, onAccept: vi.fn(), onStatus: vi.fn() };

describe('RecoveryLifecycle', () => {
  it('open pool: Accept with the first-wins explanation', () => {
    const onAccept = vi.fn();
    render(<RecoveryLifecycle {...props} onAccept={onAccept} detail={detail({ assigneeName: null })} />);
    expect(screen.getByText(/First to accept takes the job/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accept This Job' }));
    expect(onAccept).toHaveBeenCalledOnce();
  });

  it('taken by someone else: no progress buttons, says whose they are', () => {
    render(<RecoveryLifecycle {...props} detail={detail({ assigneeName: 'Bala', mine: false })} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/updated by Bala/)).toBeInTheDocument();
  });

  it('mine, on site: Vehicle Recovered sends RECOVERED', () => {
    const onStatus = vi.fn();
    render(<RecoveryLifecycle {...props} onStatus={onStatus} detail={detail({ assigneeName: 'Me', mine: true, recoveryStatus: 'ONSITE' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Vehicle Recovered' }));
    expect(onStatus).toHaveBeenCalledWith('RECOVERED');
  });

  it('resolved: nothing to do', () => {
    const { container } = render(<RecoveryLifecycle {...props} detail={detail({ status: 'RESOLVED', assigneeName: 'Me', mine: true })} />);
    expect(container.innerHTML).toBe('');
  });
});
