/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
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
});
