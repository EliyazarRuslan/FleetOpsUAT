// @vitest-environment jsdom
// Rentals lane hand-out waits for the rental agreement (D5/D13).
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
  return { toSign: false, pending: null, beforeHandOut: vi.fn(async () => 'clear' as const), recheck: vi.fn(), ...over };
}

function renderForm(mode: 'check-out' | 'check-in' = 'check-out', params = 'vehicle=SBA1234A&jobId=job-1') {
  nav.params = new URLSearchParams(params);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><RentalForm mode={mode} /></QueryClientProvider>);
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
  it('holds the hand-out with the reason and a way to the sign screen', async () => {
    ag.state = agreement({ toSign: true });
    renderForm();
    expect(handOut()).toBeDisabled();
    expect(screen.getAllByText(REASON).length).toBeGreaterThan(0);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Get agreement signed' })); });
    expect(nav.push).toHaveBeenCalledWith('/m/assignments/detailing/agreement?id=job-1&from=rentals');
  });

  it('a signature queued on the phone lets the hand-out go and sends it first', async () => {
    const beforeHandOut = vi.fn(async () => 'clear' as const);
    ag.state = agreement({ pending: 'sign', beforeHandOut });
    post().mockResolvedValueOnce({ eventId: 'e1' });
    renderForm();
    expect(screen.getByText(/Signature saved on this phone/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(handOut()); });
    expect(beforeHandOut).toHaveBeenCalledOnce();
    expect(beforeHandOut.mock.invocationCallOrder[0]).toBeLessThan(post().mock.invocationCallOrder[0]);
    expect(nav.replace).toHaveBeenCalledWith('/m/rentals?jobId=job-1');
  });

  it('a queued signature that cannot upload yet keeps the CCR on the form', async () => {
    ag.state = agreement({ pending: 'sign', beforeHandOut: vi.fn(async () => 'pending' as const) });
    renderForm();
    await act(async () => { fireEvent.click(handOut()); });
    expect(post()).not.toHaveBeenCalled();
    expect(screen.getByText(/Signature still uploading/)).toBeInTheDocument();
    expect(handOut()).toBeEnabled();
  });

  it('the server 409 shows the agreement notice and re-reads the agreement', async () => {
    const recheck = vi.fn();
    ag.state = agreement({ recheck });
    post().mockRejectedValueOnce(new MobileApiError(REASON, 409, 'AGREEMENT_SIGN_REQUIRED'));
    renderForm();
    await act(async () => { fireEvent.click(handOut()); });
    expect(screen.getByRole('alert')).toHaveTextContent(REASON);
    expect(screen.getByRole('button', { name: 'Get agreement signed' })).toBeInTheDocument();
    expect(recheck).toHaveBeenCalledOnce();
    expect(handOut()).toBeDisabled();
    expect(nav.replace).not.toHaveBeenCalled();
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
