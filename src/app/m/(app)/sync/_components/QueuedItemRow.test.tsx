/** @vitest-environment jsdom */
// src/app/m/(app)/sync/_components/QueuedItemRow.test.tsx
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QueuedItem } from '@/lib/offline/queue';
import QueuedItemRow from './QueuedItemRow';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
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
    expect(screen.getByText('Not sent — delete')).toBeInTheDocument();
    expect(screen.queryByText('Needs retry')).toBeNull();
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

describe('QueuedItemRow — queued job check-in / start refusals', () => {
  it('shows the CCE-pending copy (not "changed elsewhere") and keeps Retry for a failed job-start 409', () => {
    const item = makeItem({
      kind: 'job-start',
      failed: true,
      lastStatus: 409,
      lastError: 'Conflict — changed elsewhere',
      conflictOn409: true,
    });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);

    expect(
      screen.getByText('Waiting on the CCE replacement decision — retry once it is set'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Changed elsewhere — delete this copy.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('shows "Not the assigned SRT for this job" (not "Session expired") for a failed job-check-in 403', () => {
    const item = makeItem({ kind: 'job-check-in', failed: true, lastStatus: 403, lastError: 'Forbidden' });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);

    expect(screen.getByText('Not the assigned SRT for this job')).toBeInTheDocument();
    expect(screen.queryByText(/session expired/i)).not.toBeInTheDocument();
  });
});

describe('QueuedItemRow — a set-aside Early Job Depart', () => {
  it('says the Depart was not recorded, and to tell Traffic', () => {
    const item = makeItem({
      kind: 'job-depart', url: '/api/mobile/assignments/J9/depart', failed: true,
      lastStatus: 409, lastError: 'Conflict — changed elsewhere', conflictOn409: true,
    });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);

    expect(screen.getByText('Depart not recorded — tell Traffic')).toBeInTheDocument();
    expect(screen.getByText('Tell Traffic, then delete this copy.')).toBeInTheDocument();
    expect(screen.queryByText('Changed elsewhere — delete this copy.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
  });
});

describe('QueuedItemRow — a live claim (another replayer is sending this item right now)', () => {
  it('disables Retry and labels it "Sending…" while claimedUntil is in the future', () => {
    const item = makeItem({ failed: true, lastStatus: 500, claimedUntil: Date.now() + 60_000 });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);

    const button = screen.getByRole('button', { name: /sending/i });
    expect(button).toBeInTheDocument();
    expect(button).toBeDisabled();
    expect(screen.queryByText('Retry now')).not.toBeInTheDocument();
  });

  it('shows an enabled "Retry now" once the claim has expired', () => {
    const item = makeItem({ failed: true, lastStatus: 500, claimedUntil: Date.now() - 1 });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);

    const button = screen.getByRole('button', { name: /retry/i });
    expect(button).toBeInTheDocument();
    expect(button).not.toBeDisabled();
  });

  it('re-enables Retry once the claim naturally expires, with no external write-back at all', async () => {
    // Regression: the item object itself never changes when a claim simply
    // times out (no replayer wrote anything back) — without a local timer,
    // the row would keep showing "Sending…" forever until some unrelated
    // poll happened to re-render it with a fresh item reference.
    vi.useFakeTimers();
    const item = makeItem({ failed: true, lastStatus: 500, claimedUntil: Date.now() + 5000 });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);

    expect(screen.getByRole('button', { name: /sending/i })).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5300);
    });

    const button = screen.getByRole('button', { name: /retry/i });
    expect(button).not.toBeDisabled();
  });

  it('shows "Already sending…" when a click resolves { inFlight: true } (the claim went live between render and click)', async () => {
    const item = makeItem({ failed: true, lastStatus: 500 });
    const onRetry = vi.fn().mockResolvedValue({ inFlight: true });
    render(<QueuedItemRow item={item} online={true} onRetry={onRetry} onDiscard={noop} />);

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));

    await waitFor(() => {
      expect(screen.getByText('Already sending…')).toBeInTheDocument();
    });
    expect(onRetry).toHaveBeenCalledWith('x1');
  });
});

describe('QueuedItemRow — photo items speak the evidence vocabulary', () => {
  const photoItem = (overrides: Partial<QueuedItem> = {}) =>
    makeItem({
      kind: 'mobile-photo',
      url: '/api/mobile/photos',
      method: 'POST',
      body: { blob: new Blob(['x']), fileName: 'photo.jpg', fields: { jobId: 'J1' } },
      ...overrides,
    });

  it('a waiting photo is "On this phone" and says it sends automatically', () => {
    render(<QueuedItemRow item={photoItem()} online={false} onRetry={noop} onDiscard={noop} />);
    expect(screen.getByText('On this phone')).toBeInTheDocument();
    expect(screen.getByText('It sends automatically when you are back online.')).toBeInTheDocument();
    expect(screen.queryByText('Waiting')).not.toBeInTheDocument();
  });

  it('a refused photo is "Needs retry" with a plain recovery step; Retry and Delete stay', () => {
    const item = photoItem({ failed: true, lastStatus: 413, lastError: 'Photo too large — refused by the server' });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);
    expect(screen.getByText('Needs retry')).toBeInTheDocument();
    expect(screen.getByText(/The office refused this file/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /delete/i })).toBeInTheDocument();
  });
});

describe('QueuedItemRow — plain-language recovery for non-photo work', () => {
  it('says a waiting report is saved on this phone and sends automatically', () => {
    render(<QueuedItemRow item={makeItem({ kind: 'detailing-report' })} online={true} onRetry={noop} onDiscard={noop} />);
    expect(screen.getByText('Saved on this phone')).toBeInTheDocument();
    expect(screen.getByText('It sends automatically — or tap Retry now.')).toBeInTheDocument();
  });

  it('a mileage-refused report shows the notice and sends the CCR back to the job to correct it', () => {
    const notice = 'Current mileage 1,200 km is below the last service reading (45,000 km). Correct it and resubmit.';
    const item = makeItem({
      kind: 'detailing-report',
      url: '/api/mobile/detailing-reports',
      failed: true,
      lastStatus: 400,
      lastError: notice,
      needsAttention: { code: 'MILEAGE_BELOW_SERVICE', currentKm: 1200, floorKm: 45000 },
    });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);
    expect(screen.getByText(notice)).toBeInTheDocument();
    expect(screen.getByText('Open the job, correct the Current Mileage, then submit again.')).toBeInTheDocument();
    expect(screen.queryByText(/office could not accept/i)).not.toBeInTheDocument();
  });

  it('tells the runner to sign in again for a failed 401', () => {
    const item = makeItem({ failed: true, lastStatus: 401, lastError: 'expired' });
    render(<QueuedItemRow item={item} online={true} onRetry={noop} onDiscard={noop} />);
    expect(screen.getByText('Needs retry')).toBeInTheDocument();
    expect(screen.getByText('Sign in again, then tap Retry now.')).toBeInTheDocument();
  });
});

describe('QueuedItemRow — a Submit set aside for unsigned voucher stages (SIGNATURES_MISSING)', () => {
  const signaturesMissing = (overrides: Partial<QueuedItem> = {}) => makeItem({
    id: 'crid-1', kind: 'detailing-report', url: '/api/mobile/detailing-reports', method: 'POST',
    failed: true, lastStatus: 409, lastCode: 'SIGNATURES_MISSING', lastError: 'Customer car · Out not signed', conflictOn409: true,
    ...overrides,
  });

  it('offers Retry next to Discard, shows the server reason and what to do — not the dead-end hint', () => {
    render(<QueuedItemRow item={signaturesMissing()} online={true} onRetry={noop} onDiscard={noop} />);

    expect(screen.getByRole('button', { name: /retry/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /discard/i })).toBeInTheDocument();
    expect(screen.getByText('Customer car · Out not signed')).toBeInTheDocument();
    expect(screen.getByText('Sign it on the voucher, then tap Retry now.')).toBeInTheDocument();
    expect(screen.queryByText('Changed elsewhere — delete this copy.')).not.toBeInTheDocument();
  });

  it('Retry re-queues the item through onRetry', async () => {
    const onRetry = vi.fn().mockResolvedValue({ sent: 1, failed: 0 });
    render(<QueuedItemRow item={signaturesMissing()} online={true} onRetry={onRetry} onDiscard={noop} />);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => expect(onRetry).toHaveBeenCalledWith('crid-1'));
  });

  it('any other 409 conflict on a Submit stays Discard-only', () => {
    render(<QueuedItemRow item={signaturesMissing({ lastCode: 'JOB_COMPLETED', lastError: 'Conflict — changed elsewhere' })} online={true} onRetry={noop} onDiscard={noop} />);
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
    expect(screen.getByText('Changed elsewhere — delete this copy.')).toBeInTheDocument();
  });

  it('an item set aside before the code was recorded stays Discard-only', () => {
    render(<QueuedItemRow item={signaturesMissing({ lastCode: undefined })} online={true} onRetry={noop} onDiscard={noop} />);
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
  });
});
