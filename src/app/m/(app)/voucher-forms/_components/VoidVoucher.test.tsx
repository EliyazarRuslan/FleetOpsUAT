/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { post: (...a: unknown[]) => m.post(...a) },
}));

import { MobileApiError, MobileNetworkError } from '@/lib/mobile/client';
import VoidVoucher from './VoidVoucher';

function setup() {
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const beforeVoid = vi.fn(async () => undefined);
  const onVoided = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <VoidVoucher voucherId={26} voucherNo="VF-000026" beforeVoid={beforeVoid} onVoided={onVoided} />
    </QueryClientProvider>,
  );
  return { invalidate, beforeVoid, onVoided };
}

const openSheet = () => fireEvent.click(screen.getByRole('button', { name: 'Void this form' }));
const typeReason = (text: string) => fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: text } });
const confirm = () => act(async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Void form' }));
});

beforeEach(() => {
  m.post.mockResolvedValue({ id: 26, status: 'VOID' });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('VoidVoucher', () => {
  it('asks for a reason before it can be confirmed', () => {
    setup();
    openSheet();
    expect(screen.getByRole('heading', { name: 'Void VF-000026?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Void form' })).toBeDisabled();
    typeReason('   ');
    expect(screen.getByRole('button', { name: 'Void form' })).toBeDisabled();
    typeReason('Wrong form');
    expect(screen.getByRole('button', { name: 'Void form' })).toBeEnabled();
  });

  it('saves what is pending, voids with the reason, refreshes the lists and reports back', async () => {
    const { invalidate, beforeVoid, onVoided } = setup();
    openSheet();
    typeReason('  Wrong form — this is a rental  ');
    await confirm();
    await waitFor(() => expect(onVoided).toHaveBeenCalledTimes(1));
    expect(beforeVoid).toHaveBeenCalledTimes(1);
    expect(beforeVoid.mock.invocationCallOrder[0]).toBeLessThan(m.post.mock.invocationCallOrder[0]);
    expect(m.post).toHaveBeenCalledWith('/api/mobile/voucher-forms/26/void', { reason: 'Wrong form — this is a rental' });
    expect(invalidate.mock.calls.map((c) => c[0]?.queryKey)).toEqual([
      ['mobile-voucher-forms'], ['mobile-voucher-form', '26'], ['mobile-job-voucher'],
    ]);
  });

  it('a refusal keeps the sheet open with the server’s reason, and nothing is reported', async () => {
    m.post.mockRejectedValueOnce(new MobileApiError('This voucher has a signed stage, so it can’t be voided here. Ask the office.', 409, 'VOUCHER_SIGNED'));
    const { onVoided } = setup();
    openSheet();
    typeReason('Wrong job');
    await confirm();
    expect(await screen.findByRole('alert')).toHaveTextContent('Ask the office');
    expect(onVoided).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Void form' })).toBeEnabled();
  });

  it('offline: says to connect', async () => {
    m.post.mockRejectedValueOnce(new MobileNetworkError('offline'));
    setup();
    openSheet();
    typeReason('Wrong job');
    await confirm();
    expect(await screen.findByRole('alert')).toHaveTextContent('Connect to void this form.');
  });

  it('Cancel closes the sheet without voiding', () => {
    setup();
    openSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(m.post).not.toHaveBeenCalled();
  });
});
