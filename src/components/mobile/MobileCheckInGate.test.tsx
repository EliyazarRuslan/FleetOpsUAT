/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { StrictMode, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';
import MobileCheckInGate from './MobileCheckInGate';

const checkInOrQueueMock = vi.fn();
vi.mock('@/lib/offline/jobStart', () => ({
  checkInOrQueue: (...args: unknown[]) => checkInOrQueueMock(...args),
}));

beforeEach(() => checkInOrQueueMock.mockReset());
afterEach(() => cleanup());

describe('MobileCheckInGate', () => {
  it('opens the form once the check-in is sent', async () => {
    checkInOrQueueMock.mockResolvedValueOnce('sent');
    const onCheckedIn = vi.fn();
    render(<MobileCheckInGate jobId="J9" onCheckedIn={onCheckedIn} />);
    expect(screen.getByText('Checking in…')).toBeInTheDocument();
    await waitFor(() => expect(onCheckedIn).toHaveBeenCalledTimes(1));
    expect(checkInOrQueueMock).toHaveBeenCalledWith('J9');
  });

  it('opens the form when the check-in was queued offline', async () => {
    checkInOrQueueMock.mockResolvedValueOnce('queued');
    const onCheckedIn = vi.fn();
    render(<MobileCheckInGate jobId="J9" onCheckedIn={onCheckedIn} />);
    await waitFor(() => expect(onCheckedIn).toHaveBeenCalledTimes(1));
  });

  it('shows the server rejection with a retry that checks in again', async () => {
    checkInOrQueueMock
      .mockRejectedValueOnce(new MobileApiError('Only the assigned SRT can start this job', 403))
      .mockResolvedValueOnce('sent');
    const onCheckedIn = vi.fn();
    render(<MobileCheckInGate jobId="J9" jobLabel="GBC68R" onCheckedIn={onCheckedIn} />);
    await screen.findByText("Couldn't load job");
    expect(screen.getByText('Only the assigned SRT can start this job')).toBeInTheDocument();
    expect(screen.getByText('GBC68R')).toBeInTheDocument();
    expect(onCheckedIn).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    });
    await waitFor(() => expect(onCheckedIn).toHaveBeenCalledTimes(1));
    expect(checkInOrQueueMock).toHaveBeenCalledTimes(2);
  });

  it('resolves exactly once under StrictMode double-invoked effects', async () => {
    checkInOrQueueMock.mockResolvedValue('sent');
    const onCheckedIn = vi.fn();
    render(
      <StrictMode>
        <MobileCheckInGate jobId="J9" onCheckedIn={onCheckedIn} />
      </StrictMode>,
    );
    // The gate itself never hides "Checking in…" — the calling page unmounts
    // it once `onCheckedIn` fires (see the `checkedIn` state in
    // breakdown/page.tsx) — so the load-bearing assertion here is that
    // StrictMode's double-invoked effect still resolves the callback once.
    await waitFor(() => expect(onCheckedIn).toHaveBeenCalledTimes(1));
  });

  it('does not hang when the parent re-renders with a new callback identity mid check-in', async () => {
    let resolveCheckIn: (value: 'sent') => void = () => {};
    checkInOrQueueMock.mockReturnValueOnce(
      new Promise<'sent'>((resolve) => {
        resolveCheckIn = resolve;
      }),
    );
    const spy = vi.fn();

    function Wrapper() {
      const [, setBump] = useState(0);
      return (
        <div>
          <button type="button" onClick={() => setBump((n) => n + 1)}>
            bump
          </button>
          {/* Inline arrow gives a new `onCheckedIn` identity on every re-render,
              matching how the real page passes it. */}
          <MobileCheckInGate jobId="J9" onCheckedIn={() => spy()} />
        </div>
      );
    }

    render(<Wrapper />);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'bump' }));
    });
    await act(async () => {
      resolveCheckIn('sent');
    });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(checkInOrQueueMock).toHaveBeenCalledTimes(1);
  });

  it('shows a generic message for a non-MobileApiError failure', async () => {
    checkInOrQueueMock.mockRejectedValueOnce(new Error('IndexedDB not available'));
    const onCheckedIn = vi.fn();
    render(<MobileCheckInGate jobId="J9" onCheckedIn={onCheckedIn} />);
    await screen.findByText('Check-in failed. Please try again.');
    expect(onCheckedIn).not.toHaveBeenCalled();
  });

  it('opens the form when a retry resolves to queued', async () => {
    checkInOrQueueMock
      .mockRejectedValueOnce(new MobileApiError('Only the assigned SRT can start this job', 403))
      .mockResolvedValueOnce('queued');
    const onCheckedIn = vi.fn();
    render(<MobileCheckInGate jobId="J9" onCheckedIn={onCheckedIn} />);
    await screen.findByText("Couldn't load job");
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    });
    await waitFor(() => expect(onCheckedIn).toHaveBeenCalledTimes(1));
  });
});
