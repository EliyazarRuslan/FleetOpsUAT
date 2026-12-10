/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';
import { VOUCHER_FAMILIES } from '@/lib/vehicleVouchers/families';
import { useNewVoucher } from './useNewVoucher';

const post = vi.fn();
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { post: (...a: unknown[]) => post(...a) },
}));

const rentalSt = VOUCHER_FAMILIES.find((f) => f.id === 'rental-st')!;

async function createManual() {
  const onCreated = vi.fn();
  const { result } = renderHook(() => useNewVoucher('Tan Ah Kow', onCreated));
  act(() => result.current.pickFamily(rentalSt));
  act(() => result.current.pickLeg('open'));
  act(() => result.current.pickJob(null));
  await act(async () => result.current.pickClass('PASSENGER'));
  return { result, onCreated };
}

afterEach(() => {
  vi.restoreAllMocks();
  post.mockReset();
});

describe('useNewVoucher — a create that fails', () => {
  it('an unexpected error shows the generic message and is logged with its context, not dropped', async () => {
    const boom = new TypeError('Failed to fetch');
    post.mockRejectedValue(boom);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result, onCreated } = await createManual();
    expect(result.current.error).toBe('Could not start the voucher. Try again.');
    expect(result.current.creating).toBe(false);
    expect(onCreated).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('rental-st-open-passenger'), boom);
  });

  it('a server refusal shows the server’s words', async () => {
    post.mockRejectedValue(new MobileApiError('Job is closed', 409));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = await createManual();
    expect(result.current.error).toBe('Job is closed');
    expect(log).not.toHaveBeenCalled();
  });
});
