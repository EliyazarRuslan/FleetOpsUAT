/** @vitest-environment jsdom */
// src/app/m/(app)/sync/_components/QueuedItemRow.test.tsx
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';
import QueuedItemRow from './QueuedItemRow';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeItem(overrides: Partial<QueuedItem> = {}): QueuedItem {
  return {
    id: 'x1',
    url: '/api/mobile/voucher-forms/7',
    method: 'PATCH',
    body: {},
    kind: 'voucher-draft',
    createdAt: Date.now(),
    ...overrides,
  };
}

const noop = () => Promise.resolve();

describe('QueuedItemRow — conflictOn409 dead end', () => {
  it('hides Retry and shows the "changed elsewhere" hint for a failed conflictOn409 409', () => {
    const item = makeItem({ failed: true, lastStatus: 409, lastError: 'Conflict — changed elsewhere', conflictOn409: true });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);

    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
    expect(screen.getByText('Changed elsewhere — delete this copy.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /discard/i })).toBeInTheDocument();
  });

  it('shows Retry (no hint) for an ordinary failed item, even at status 409, when conflictOn409 is not set', () => {
    const item = makeItem({ failed: true, lastStatus: 409, lastError: 'dup', conflictOn409: false });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);

    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByText('Changed elsewhere — delete this copy.')).not.toBeInTheDocument();
  });

  it('shows Retry (no hint) for a conflictOn409 item that has not failed yet (still queued)', () => {
    const item = makeItem({ conflictOn409: true });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);

    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByText('Changed elsewhere — delete this copy.')).not.toBeInTheDocument();
  });

  it('shows Retry (no hint) for a conflictOn409 item failed on a DIFFERENT status (e.g. 401, not 409)', () => {
    const item = makeItem({ failed: true, lastStatus: 401, lastError: 'expired', conflictOn409: true });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);

    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByText('Changed elsewhere — delete this copy.')).not.toBeInTheDocument();
  });
});
