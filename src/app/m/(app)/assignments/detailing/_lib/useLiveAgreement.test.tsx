// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { focusManager, QueryClient } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import type { DetailingCard } from '@/lib/mobile/types';
import { EMPTY_FORM } from './formDefaults';
import { useLiveAgreement } from './useLiveAgreement';

const load = vi.hoisted(() => vi.fn());
vi.mock('./loadDetailingCard', () => ({ loadDetailingCard: load }));
afterEach(() => { cleanup(); focusManager.setFocused(undefined); vi.useRealTimers(); });

it('refreshes serially while visible and online and preserves edits and card facts', async () => {
  vi.useFakeTimers();
  const client = new QueryClient();
  const pending = Promise.withResolvers<unknown>();
  load.mockReturnValueOnce(pending.promise).mockResolvedValue({ card: null });
  const { result, rerender, unmount } = renderHook((online: boolean) => {
    const [form, setForm] = useState({ ...EMPTY_FORM, detailingJobId: 'j', remarks: 'typing' });
    const [card, setCard] = useState<DetailingCard | null>({ id: 'j', remarks: 'keep' } as DetailingCard);
    useLiveAgreement(client, 'j', online, setCard, setForm);
    return { form, card };
  }, { initialProps: true });
  const focus = () => window.dispatchEvent(new Event('focus'));
  focusManager.setFocused(false);
  focus();
  await vi.advanceTimersByTimeAsync(60000);
  expect(load).not.toHaveBeenCalled();
  focusManager.setFocused(true);
  focus();
  await vi.advanceTimersByTimeAsync(60000);
  expect(load).toHaveBeenCalledTimes(1);
  const change = { agreementNo: 'N', agreementStatus: 'ACTIVE' };
  await act(async () => pending.resolve({ card: { id: 'j', ...change, remarks: 'ignore' } }));
  expect(result.current.form).toMatchObject({ ...change, remarks: 'typing' });
  expect(result.current.card).toMatchObject({ ...change, remarks: 'keep' });
  rerender(false);
  focus();
  await vi.advanceTimersByTimeAsync(60000);
  expect(load).toHaveBeenCalledTimes(1);
  rerender(true);
  await vi.advanceTimersByTimeAsync(60000);
  expect(load).toHaveBeenCalledTimes(3);
  unmount();
  focus();
  expect(load).toHaveBeenCalledTimes(3);
});

it('cancels a check on hide and ignores late answers for a previous job', async () => {
  const client = new QueryClient();
  const first = Promise.withResolvers<unknown>();
  const second = Promise.withResolvers<unknown>();
  load.mockReset().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const setCard = vi.fn();
  const setForm = vi.fn();
  const { rerender } = renderHook((id: string) => useLiveAgreement(client, id, true, setCard, setForm),
    { initialProps: 'j' });
  window.dispatchEvent(new Event('focus'));
  focusManager.setFocused(false);
  expect(load.mock.calls[0][2].aborted).toBe(true);
  await act(async () => first.resolve({ card: { id: 'j', agreementNo: 'A' } }));
  focusManager.setFocused(true);
  expect(load).toHaveBeenCalledTimes(2);
  rerender('other');
  await act(async () => second.resolve({ card: { id: 'j', agreementNo: 'A' } }));
  expect(setCard).not.toHaveBeenCalled();
  expect(setForm).not.toHaveBeenCalled();
});
