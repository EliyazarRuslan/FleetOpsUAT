/** @vitest-environment jsdom */
// src/app/m/(app)/sync/page.test.tsx
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';
import type { OfflineQueueState } from '@/lib/offline/useOfflineQueue';
import SyncPage from './page';

const { legacyCountMock } = vi.hoisted(() => ({ legacyCountMock: vi.fn<() => Promise<number>>() }));
vi.mock('@/lib/offline/queue', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/offline/queue')>(),
  legacyQueuedCount: legacyCountMock,
}));
let queryClient: QueryClient;
function renderPage() {
  return render(<QueryClientProvider client={queryClient}><SyncPage /></QueryClientProvider>);
}

const backMock = vi.fn();
const replaceMock = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: backMock, replace: replaceMock }),
}));

const logoutMock = vi.fn();
vi.mock('@/lib/mobile/auth-context', () => ({
  useMobileAuth: () => ({ logout: logoutMock }),
}));

const mockUseOfflineQueue = vi.fn<() => OfflineQueueState>();
vi.mock('@/lib/offline/useOfflineQueue', () => ({
  useOfflineQueue: () => mockUseOfflineQueue(),
}));

function makeItem(overrides: Partial<QueuedItem> = {}): QueuedItem {
  return {
    id: 'q-1',
    url: '/api/mobile/voucher-forms/7',
    method: 'PATCH',
    body: {},
    kind: 'voucher-draft',
    createdAt: Date.now(),
    ...overrides,
  };
}

function makeQueueState(overrides: Partial<OfflineQueueState> = {}): OfflineQueueState {
  return {
    online: true,
    pending: 0,
    failed: 0,
    items: [],
    storageError: false,
    flush: vi.fn(),
    clear: vi.fn(),
    retryItem: vi.fn(),
    discardItem: vi.fn(),
    retryAll: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  legacyCountMock.mockReset().mockResolvedValue(0);
  mockUseOfflineQueue.mockReset();
  // These are module-scope vi.fn()s (shared across the whole file, unlike
  // per-test fns built fresh in makeQueueState) — vi.restoreAllMocks() in
  // afterEach only restores spies, so clear their call history explicitly.
  backMock.mockClear();
  replaceMock.mockClear();
  logoutMock.mockClear();
});

afterEach(() => {
  // No global test-setup file wires @testing-library/react's auto-cleanup in
  // this repo — clean up explicitly so each test starts from an empty
  // document (see FlashToast.test.tsx).
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('SyncPage — empty queue', () => {
  it('renders the empty-state copy and no "Retry all" control', () => {
    mockUseOfflineQueue.mockReturnValue(makeQueueState());
    renderPage();

    expect(screen.getByText('Your work is synced')).toBeInTheDocument();
    expect(screen.getByText('Nothing is waiting for your account.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry all' })).not.toBeInTheDocument();
  });
});

describe('SyncPage — pending/failed grouping in the header subtitle', () => {
  it('shows "N waiting to send" when online with no failures', () => {
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({ online: true, pending: 2, failed: 0, items: [makeItem(), makeItem({ id: 'q-2' })] }),
    );
    renderPage();

    expect(screen.getByText('2 waiting to send')).toBeInTheDocument();
  });

  it('splits waiting vs needing retry when online with some failures', () => {
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({
        online: true,
        pending: 3,
        failed: 1,
        items: [makeItem(), makeItem({ id: 'q-2' }), makeItem({ id: 'q-3', failed: true })],
      }),
    );
    renderPage();

    expect(screen.getByText('2 waiting to send · 1 needs retry')).toBeInTheDocument();
  });

  it('shows the offline copy with the queued count when offline', () => {
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({ online: false, pending: 4, items: [makeItem()] }),
    );
    renderPage();

    expect(screen.getByText('Offline — 4 waiting to send. They send when you reconnect.')).toBeInTheDocument();
  });
});

describe('SyncPage — Retry all', () => {
  it('is disabled while offline', () => {
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({ online: false, pending: 2, items: [makeItem()] }),
    );
    renderPage();

    expect(screen.getByRole('button', { name: 'Retry all' })).toBeDisabled();
  });

  it('is enabled online, disables itself while the call is in flight, and re-enables once it resolves', async () => {
    let resolveRetry!: (v: { sent: number; failed: number }) => void;
    const retryAll = vi.fn(
      () =>
        new Promise<{ sent: number; failed: number }>((resolve) => {
          resolveRetry = resolve;
        }),
    );
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({ online: true, pending: 2, items: [makeItem()], retryAll }),
    );
    renderPage();

    const button = screen.getByRole('button', { name: 'Retry all' });
    expect(button).not.toBeDisabled();

    fireEvent.click(button);
    expect(retryAll).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(button).toBeDisabled());

    await act(async () => {
      resolveRetry({ sent: 2, failed: 0 });
    });
    await waitFor(() => expect(button).not.toBeDisabled());
  });

  it('shows a "nothing sent" message when the result is empty', async () => {
    const retryAll = vi.fn().mockResolvedValue({ sent: 0, failed: 0 });
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({ online: true, pending: 1, items: [makeItem()], retryAll }),
    );
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Retry all' }));

    await waitFor(() => {
      expect(screen.getByText('Nothing could be sent right now — will keep trying')).toBeInTheDocument();
    });
  });

  it('shows a "still failing" message with the count when every retried item failed again', async () => {
    const retryAll = vi.fn().mockResolvedValue({ sent: 0, failed: 2 });
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({
        online: true,
        pending: 2,
        failed: 2,
        items: [makeItem({ failed: true }), makeItem({ id: 'q-2', failed: true })],
        retryAll,
      }),
    );
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Retry all' }));

    await waitFor(() => {
      expect(screen.getByText('Still failing — 2 items')).toBeInTheDocument();
    });
  });

  it('shows a generic error message when retryAll rejects', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const retryAll = vi.fn().mockRejectedValue(new Error('network down'));
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({ online: true, pending: 1, items: [makeItem()], retryAll }),
    );
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Retry all' }));

    await waitFor(() => {
      expect(screen.getByText('Could not retry — try again.')).toBeInTheDocument();
    });
    expect(errSpy).toHaveBeenCalled();
  });
});

describe('SyncPage — session expired prompt', () => {
  // The page derives `sessionExpired` straight from the queue's items — a
  // replay attempt (retryAll/retryItem, run by the hook, not the page) that
  // comes back 401/403 writes that status onto the item, which is what
  // flips this on. Simulate that outcome directly via the mocked hook state.
  it('appears when an item was last rejected with 401/403, and its action logs out and goes to /m/login', () => {
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({
        pending: 1,
        failed: 1,
        items: [makeItem({ failed: true, lastStatus: 401, lastError: 'Unauthorized' })],
      }),
    );
    renderPage();

    expect(screen.getByText('Session expired')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(logoutMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith('/m/login');
  });

  it('does not appear when no item has a 401/403 status', () => {
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({ pending: 1, items: [makeItem({ lastStatus: 500 })] }),
    );
    renderPage();

    expect(screen.queryByText('Session expired')).not.toBeInTheDocument();
  });

  it('does not appear for a 403 on a queued job-check-in item (that means "not the assigned SRT", not an expired session)', () => {
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({
        pending: 1,
        failed: 1,
        items: [makeItem({ kind: 'job-check-in', failed: true, lastStatus: 403, lastError: 'Forbidden' })],
      }),
    );
    renderPage();

    expect(screen.queryByText('Session expired')).not.toBeInTheDocument();
  });
});

describe('SyncPage — storage error', () => {
  it('renders the storage-error copy and hides the item list', () => {
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({ storageError: true, pending: 1, items: [makeItem()] }),
    );
    renderPage();

    expect(screen.getByText("Can't read the offline queue")).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Queued items' })).not.toBeInTheDocument();
  });
});

describe('SyncPage — row actions reach the hook', () => {
  it("wires a row's Retry to retryItem with that item's id", async () => {
    const retryItem = vi.fn().mockResolvedValue({ sent: 1, failed: 0 });
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({
        pending: 1,
        failed: 1,
        items: [makeItem({ id: 'q-42', failed: true, lastStatus: 500 })],
        retryItem,
      }),
    );
    renderPage();

    // Two "retry" buttons render (the header's "Retry all" and this row's
    // own action) — target the row's by its aria-label, which is derived
    // from the item's description (see QueuedItemRow's `actionAriaLabel`).
    fireEvent.click(screen.getByRole('button', { name: /retry voucher draft/i }));

    await waitFor(() => expect(retryItem).toHaveBeenCalledWith('q-42'));
  });

  it("wires a row's Discard (after confirm) to discardItem with that item's id", async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const discardItem = vi.fn().mockResolvedValue(undefined);
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({
        pending: 1,
        items: [makeItem({ id: 'q-99' })],
        discardItem,
      }),
    );
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: /discard/i }));

    await waitFor(() => expect(discardItem).toHaveBeenCalledWith('q-99'));
  });

  it('does not call discardItem when the confirm dialog is dismissed', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const discardItem = vi.fn().mockResolvedValue(undefined);
    mockUseOfflineQueue.mockReturnValue(
      makeQueueState({ pending: 1, items: [makeItem({ id: 'q-99' })], discardItem }),
    );
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: /discard/i }));

    expect(discardItem).not.toHaveBeenCalled();
  });
});


it('shows a count-only recovery notice for older captures without claiming they are synced', async () => {
  legacyCountMock.mockResolvedValue(2);
  mockUseOfflineQueue.mockReturnValue(makeQueueState());
  renderPage();
  expect(await screen.findByText('Older unsent work needs recovery')).toBeInTheDocument();
  expect(screen.getByText(/This phone has 2 saved items/)).toBeInTheDocument();
  expect(screen.getByText(/Contact the office with this phone for recovery/)).toBeInTheDocument();
  expect(screen.getByText('No queued work for your account')).toBeInTheDocument();
  expect(screen.queryByText('Your work is synced')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Retry all' })).not.toBeInTheDocument();
});

describe('discard-only agreement conflicts', () => {
  const dead = makeItem({ kind: 'agreement-sign', failed: true, conflictOn409: true, lastStatus: 409 });
  it('hides Retry all and the retry subtitle when nothing can be retried', () => {
    mockUseOfflineQueue.mockReturnValue(makeQueueState({ pending: 1, failed: 1, items: [dead] }));
    renderPage();
    expect(screen.queryByRole('button', { name: 'Retry all' })).toBeNull();
    expect(screen.queryByText(/needs retry/i)).toBeNull();
  });

  it('counts only retryable items in a mixed queue', () => {
    mockUseOfflineQueue.mockReturnValue(makeQueueState({ pending: 2, failed: 1, items: [dead, makeItem({ id: 'q2' })] }));
    renderPage();
    expect(screen.getByRole('button', { name: 'Retry all' })).toBeEnabled();
    expect(screen.getByText('1 waiting to send')).toBeInTheDocument();
  });
});
