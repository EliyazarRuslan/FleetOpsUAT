// @vitest-environment jsdom
// Rentals lane hand-out waits for the rental agreement (D5/D13).
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RentalAgreement } from '../_lib/useRentalAgreement';

const nav = vi.hoisted(() => ({ replace: vi.fn(), back: vi.fn(), push: vi.fn(), params: new URLSearchParams() }));
const ag = vi.hoisted(() => ({
  state: null as unknown as RentalAgreement,
  jobIds: [] as string[],
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace, back: nav.back, push: nav.push }),
  useSearchParams: () => nav.params,
}));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<typeof import('@/lib/mobile/client')>()),
  mobileApi: { post: vi.fn() },
  getMobileToken: vi.fn(() => null),
}));
vi.mock('@/lib/mobile/receiptStore', () => ({ showReceipt: vi.fn() }));
vi.mock('@/components/mobile/MobilePhotoPicker', () => ({ default: () => null }));
vi.mock('../_lib/useRentalAgreement', () => ({
  useRentalAgreement: (jobId: string) => { ag.jobIds.push(jobId); return ag.state; },
}));

import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import RentalForm from './RentalForm';

const post = () => vi.mocked(mobileApi.post);
const REASON = 'Customer must sign the rental agreement.';

function agreement(over: Partial<RentalAgreement> = {}): RentalAgreement {
  return { toSign: false, canSign: true, pending: null, dataUpdatedAt: 0, beforeHandOut: vi.fn(async () => 'clear' as const), recheck: vi.fn(), ...over };
}

function renderForm(mode: 'check-out' | 'check-in' = 'check-out', params = 'vehicle=SBA1234A&jobId=job-1') {
  nav.params = new URLSearchParams(params);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = () => <QueryClientProvider client={client}><RentalForm mode={mode} /></QueryClientProvider>;
  const view = render(ui());
  return { rerender: () => view.rerender(ui()) };
}

const handOut = () => screen.getByRole('button', { name: 'Confirm hand-out' });

afterEach(cleanup);
beforeEach(() => {
  post().mockReset();
  nav.replace.mockReset();
  nav.push.mockReset();
  ag.jobIds = [];
  ag.state = agreement();
});

describe('RentalForm hand-out — rental agreement', () => {
  it('another CCR\'s agreement still holds the hand-out and says who signs, even after a 409 re-read', async () => {
    ag.state = agreement({ toSign: true, canSign: false });
    post().mockRejectedValueOnce(new MobileApiError(REASON, 409, 'AGREEMENT_SIGN_REQUIRED'));
    const { rerender } = renderForm();
    expect(handOut()).toBeDisabled();
    expect(screen.getByText("The CCR on this job's handover gets it signed, or ask the office.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Get agreement signed' })).toBeNull();
    ag.state = agreement({ toSign: true, canSign: false, dataUpdatedAt: 9 });
    rerender();
    expect(handOut()).toBeDisabled();
    expect(screen.getAllByText(REASON).length).toBeGreaterThan(0);
  });

  it('holds the hand-out; the sticky bar gives the reason and the way to the sign screen', async () => {
    ag.state = agreement({ toSign: true });
    renderForm();
    expect(handOut()).toBeDisabled();
    // Reason beside the button (disabledReason: visible on short phones too) and in the top notice.
    expect(screen.getAllByText(REASON)).toHaveLength(2);
    const links = screen.getAllByRole('button', { name: 'Get agreement signed' });
    expect(links).toHaveLength(2);
    await act(async () => { fireEvent.click(links[links.length - 1]); });
    expect(nav.push).toHaveBeenCalledWith('/m/assignments/detailing/agreement?id=job-1&from=rentals');
  });

  it('pins the hand-out bar after the form and preserves form submission', async () => {
    post().mockResolvedValueOnce({ eventId: 'e1' });
    renderForm();
    const form = document.querySelector('form')!;
    expect(form.nextElementSibling).toBe(handOut().closest('.sticky'));
    expect(form).toHaveClass('flex-1');
    expect(form).not.toHaveClass('overflow-y-auto');
    await act(async () => { fireEvent.submit(form); });
    expect(post()).toHaveBeenCalledOnce();
  });

  it('Enter in a field cannot post a held hand-out', async () => {
    ag.state = agreement({ toSign: true });
    renderForm();
    await act(async () => { fireEvent.submit(document.querySelector('form') as HTMLFormElement); });
    expect(post()).not.toHaveBeenCalled();
  });

  it('a signature queued on the phone lets the hand-out go and sends it first', async () => {
    const beforeHandOut = vi.fn(async () => 'clear' as const);
    ag.state = agreement({ pending: 'sign', beforeHandOut });
    post().mockResolvedValueOnce({ eventId: 'e1' });
    renderForm();
    expect(screen.getByText(/Signature saved on this phone/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Can't get signature" })).toBeInTheDocument();
    await act(async () => { fireEvent.click(handOut()); });
    expect(beforeHandOut).toHaveBeenCalledOnce();
    expect(beforeHandOut.mock.invocationCallOrder[0]).toBeLessThan(post().mock.invocationCallOrder[0]);
    expect(nav.replace).toHaveBeenCalledWith('/m/rentals?jobId=job-1');
  });

  it('a queued signature that cannot upload keeps the CCR on the form with Retry and the way out', async () => {
    const beforeHandOut = vi.fn(async (): Promise<'clear' | 'pending'> => 'pending');
    ag.state = agreement({ pending: 'sign', beforeHandOut });
    renderForm();
    await act(async () => { fireEvent.click(handOut()); });
    expect(post()).not.toHaveBeenCalled();
    expect(screen.getByText('Signature still uploading')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: "Can't get signature" }).length).toBeGreaterThan(0);
    beforeHandOut.mockResolvedValueOnce('clear');
    post().mockResolvedValueOnce({ eventId: 'e1' });
    // Older iOS (<16) has no requestSubmit: Retry must not depend on it.
    const proto = HTMLFormElement.prototype as { requestSubmit?: unknown };
    const requestSubmit = proto.requestSubmit;
    delete proto.requestSubmit;
    try {
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })); });
    } finally {
      proto.requestSubmit = requestSubmit;
    }
    expect(post()).toHaveBeenCalledOnce();
  });

  it('a server 409 holds the form and re-reads; a newer read that is not awaiting lets it go', async () => {
    const recheck = vi.fn();
    ag.state = agreement({ recheck });
    post().mockRejectedValueOnce(new MobileApiError(REASON, 409, 'AGREEMENT_SIGN_REQUIRED'));
    const { rerender } = renderForm();
    await act(async () => { fireEvent.click(handOut()); });
    expect(screen.getAllByRole('alert').some((el) => el.textContent?.includes(REASON))).toBe(true);
    expect(recheck).toHaveBeenCalledOnce();
    expect(handOut()).toBeDisabled();
    expect(nav.replace).not.toHaveBeenCalled();

    ag.state = agreement({ recheck, dataUpdatedAt: 5 });
    rerender();
    expect(handOut()).toBeEnabled();
    expect(screen.queryByText(REASON)).toBeNull();
  });

  it('a by-plate hand-out (no job) refused for the agreement says so and unlocks on another plate', async () => {
    post().mockRejectedValueOnce(new MobileApiError(REASON, 409, 'AGREEMENT_SIGN_REQUIRED'));
    renderForm('check-out', '');
    fireEvent.change(screen.getByLabelText(/Vehicle No\./), { target: { value: 'SBA1234A' } });
    await act(async () => { fireEvent.click(handOut()); });
    const alert = screen.getAllByRole('alert').find((el) => el.textContent?.includes(REASON));
    expect(alert).toHaveTextContent("Open this car's job from Jobs to get it signed.");
    expect(handOut()).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Vehicle No\./), { target: { value: 'SBZ9999Z' } });
    expect(handOut()).toBeEnabled();
    expect(screen.queryByText(REASON)).toBeNull();
  });

  it('a return (check-in) never asks for the agreement', () => {
    ag.state = agreement({ toSign: true });
    renderForm('check-in');
    expect(ag.jobIds.every((id) => id === '')).toBe(true);
  });

  it('a hand-out with no job (by plate) shows no notice', () => {
    renderForm('check-out', 'vehicle=SBA1234A');
    expect(ag.jobIds.every((id) => id === '')).toBe(true);
    expect(screen.queryByText(REASON)).toBeNull();
    expect(handOut()).toBeEnabled();
  });
});
