/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompletionReceipt } from '@/lib/mobile/receipt';
import { dismissReceipt, showReceipt } from '@/lib/mobile/receiptStore';

let pathname = '/m/assignments/detailing';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ useOfflineQueue: () => ({ items: [], online: true }) }));

import ReceiptHost from './ReceiptHost';

const vibrate = vi.fn();

const receipt = (over: Partial<CompletionReceipt> = {}): CompletionReceipt => ({
  title: 'Detailing Form',
  plate: 'SGP1234A',
  jobRef: null,
  visit: null,
  submittedAt: 1_800_000_000_000,
  work: 'submitted',
  queueId: 'rep-1',
  evidence: { received: 1, onPhone: 0, needsRetry: 0, lost: 0 },
  evidenceMatch: [{ field: 'jobId', value: 'J1' }],
  job: { completed: false },
  claim: null,
  showOn: '/m/assignments',
  ...over,
});

beforeEach(() => {
  pathname = '/m/assignments/detailing';
  vibrate.mockReset();
  Object.defineProperty(window.navigator, 'vibrate', { value: vibrate, configurable: true });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }),
  });
});

afterEach(() => {
  act(() => dismissReceipt());
  cleanup();
});

describe('ReceiptHost', () => {
  it('shows nothing on the form, then the receipt on the screen it navigates to', () => {
    const { rerender } = render(<ReceiptHost />);
    act(() => showReceipt(receipt()));
    expect(screen.queryByTestId('completion-receipt')).toBeNull();
    pathname = '/m/assignments';
    rerender(<ReceiptHost />);
    expect(screen.getByTestId('completion-receipt')).toHaveTextContent('Submitted');
  });

  it('vibrates only for a fully received outcome — never for one saved on the phone', () => {
    pathname = '/m/assignments';
    const { rerender } = render(<ReceiptHost />);
    act(() => showReceipt(receipt({ work: 'saved-on-phone' })));
    rerender(<ReceiptHost />);
    expect(screen.getByTestId('completion-receipt')).toHaveTextContent('Saved on this phone — waiting to send');
    expect(vibrate).not.toHaveBeenCalled();
    act(() => showReceipt(receipt({ submittedAt: 1_800_000_000_001 })));
    expect(vibrate).toHaveBeenCalledTimes(1);
  });

  it('Done dismisses it; leaving the screen drops it', () => {
    pathname = '/m/assignments';
    const { rerender } = render(<ReceiptHost />);
    act(() => showReceipt(receipt()));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByTestId('completion-receipt')).toBeNull();

    act(() => showReceipt(receipt({ submittedAt: 1_800_000_000_002 })));
    expect(screen.getByTestId('completion-receipt')).toBeInTheDocument();
    pathname = '/m/recoveries';
    rerender(<ReceiptHost />);
    pathname = '/m/assignments';
    rerender(<ReceiptHost />);
    expect(screen.queryByTestId('completion-receipt')).toBeNull();
  });

  it('respects reduced motion (no animation class)', () => {
    pathname = '/m/assignments';
    render(<ReceiptHost />);
    act(() => showReceipt(receipt()));
    expect(screen.getByTestId('completion-receipt')).not.toHaveClass('animate-scale-in');
  });
});
