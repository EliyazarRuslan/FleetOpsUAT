/** @vitest-environment jsdom */
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubmitOrQueueInput } from '@/lib/offline/submitOrQueue';
import { agreementView } from '../_lib/agreementTestKit';
import { QUEUED_MESSAGE, type AgreementSigningView } from '../_lib/agreementTypes';

const m = vi.hoisted(() => ({
  push: vi.fn(),
  get: vi.fn(),
  post: vi.fn(),
  submit: vi.fn(),
  upload: vi.fn(),
  online: true,
  queued: [] as unknown[],
  logout: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: m.push, replace: m.replace }),
  useSearchParams: () => new URLSearchParams('id=7'),
}));
vi.mock('@/lib/mobile/auth-context', () => ({ useMobileAuth: () => ({ user: { fullName: 'Tan CCR' }, logout: m.logout }) }));
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => m.get(...a), post: (...a: unknown[]) => m.post(...a) },
  getMobileToken: () => 'tok',
}));
vi.mock('@/lib/mobile/useOnline', () => ({ useOnline: () => m.online }));
vi.mock('@/lib/offline/submitOrQueue', () => ({ submitOrQueue: (input: unknown) => m.submit(input) }));
vi.mock('@/lib/offline/queue', () => ({
  listQueued: vi.fn(async () => m.queued),
  discardQueued: vi.fn(async () => {}),
  removeQueued: vi.fn(async () => true),
  releaseClaim: vi.fn(async () => {}),
  isInFlight: () => false,
  claimQueued: vi.fn(async (id: string) => ({ ...(m.queued as { id: string }[]).find((i) => i.id === id), claimedUntil: 1 })),
}));
vi.mock('@/lib/offline/useOfflineQueue', () => ({ requestImmediateFlush: vi.fn(), useOfflineQueue: () => ({ items: [], online: m.online }) }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: (...a: unknown[]) => m.upload(...a) }));
vi.mock('./_components/AgreementPages', () => ({
  default: ({ only, signatureUrl }: { only?: number[]; signatureUrl?: string | null }) => (
    <div data-testid="pages" data-only={only?.join(',') ?? 'all'} data-signature={signatureUrl ? 'yes' : 'no'} />
  ),
}));
vi.mock('@/components/mobile/SignaturePad', () => ({
  default: ({ onChange }: { onChange: (b: Blob) => void }) => (
    <button type="button" onClick={() => onChange(new Blob(['png'], { type: 'image/png' }))}>Draw</button>
  ),
}));

import AgreementSignPage from './page';

const SIGN_URL = '/api/mobile/assignments/7/agreement-signing/sign';
const UNABLE_URL = '/api/mobile/assignments/7/agreement-signing/unable';
let server: AgreementSigningView;

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><AgreementSignPage /></QueryClientProvider>);
}

async function signNow() {
  await screen.findByRole('button', { name: 'Sign agreement' });
  fireEvent.change(screen.getByLabelText('NRIC / FIN (last 4)'), { target: { value: '123A' } });
  fireEvent.click(screen.getByRole('button', { name: 'Draw' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'I have read and agree to the terms of this agreement' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Sign agreement' }));
  });
}

beforeEach(() => {
  server = agreementView();
  m.get.mockImplementation(async () => ({ signing: server }));
  m.online = true;
  m.queued = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  if (typeof URL.createObjectURL !== 'function') {
    Object.assign(URL, { createObjectURL: () => 'blob:sig', revokeObjectURL: () => {} });
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  m.submit.mockReset();
  m.upload.mockReset();
  m.post.mockReset();
  m.logout.mockReset();
  m.replace.mockReset();
});

describe('AgreementSignPage', () => {
  it('shows every page and the form while the agreement awaits a signature', async () => {
    renderPage();
    expect(await screen.findByRole('button', { name: 'Sign agreement' })).toBeDisabled();
    expect(screen.getByTestId('pages')).toHaveAttribute('data-only', 'all');
    expect(screen.getByLabelText('Name')).toHaveValue('Lim Ah Seng');
  });

  it('offline: the sign is kept on the phone and the screen says so; the form is gone', async () => {
    m.online = false;
    m.upload.mockResolvedValue({ urls: [], queued: 1, rejected: [] });
    m.submit.mockImplementation(async (input: SubmitOrQueueInput) => {
      m.queued = [{ id: input.id, kind: input.kind, failed: false, createdAt: 1, url: input.url }];
      return { status: 'queued' };
    });
    renderPage();
    await signNow();
    expect(await screen.findByText(QUEUED_MESSAGE)).toBeInTheDocument();
    const call = m.submit.mock.calls[0][0] as SubmitOrQueueInput;
    expect(call).toMatchObject({ url: SIGN_URL, kind: 'agreement-sign', forceQueue: true });
    // The form is gone; "Can't get signature" stays only as the way to give up this queued sign (D6).
    expect(screen.queryByRole('button', { name: 'Sign agreement' })).not.toBeInTheDocument();
    expect(screen.getByTestId('pages')).toHaveAttribute('data-signature', 'yes');
  });

  it('a sign already queued on reopen hides the form (unable only as the give-up path)', async () => {
    m.queued = [{ kind: 'agreement-sign', failed: false, createdAt: 1, url: SIGN_URL }];
    renderPage();
    expect(await screen.findByText(QUEUED_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign agreement' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: "Can't get signature" })).toHaveLength(1);
  });

  it('a queued can-not-sign hides the sign form', async () => {
    m.queued = [{ kind: 'agreement-unable', failed: false, createdAt: 1, url: UNABLE_URL }];
    renderPage();
    expect(await screen.findByText(QUEUED_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign agreement' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Signed/)).not.toBeInTheDocument();
  });

  it("Can't get signature sends the reason and shows the office follow-up", async () => {
    m.submit.mockImplementation(async (input: SubmitOrQueueInput) => {
      server = agreementView({ status: 'unable', canSign: false });
      void input;
      return { status: 'sent', data: { signing: { ...server } } };
    });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: "Can't get signature" }));
    fireEvent.click(screen.getByRole('radio', { name: 'Customer refused to sign' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    });
    expect(await screen.findByText("Marked as can't sign — the office will follow up.")).toBeInTheDocument();
    expect((m.submit.mock.calls[0][0] as SubmitOrQueueInput)).toMatchObject({ url: UNABLE_URL, body: expect.objectContaining({ reason: 'customer_refused' }) });
  });

  it('online sign: shows Signed, then the PDF and Email once stamped', async () => {
    m.upload.mockResolvedValue({ urls: ['/uploads/sig.png'], queued: 0, rejected: [] });
    m.submit.mockImplementation(async () => {
      server = agreementView({ status: 'signed', stampStatus: 'done', signerName: 'Lim Ah Seng', signedUrl: '/api/x/signed?v=s1', canSign: false });
      return { status: 'sent', data: { signing: server } };
    });
    renderPage();
    await signNow();
    expect(await screen.findByText('Signed by Lim Ah Seng')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open signed PDF' })).toBeInTheDocument();
    m.post.mockResolvedValue({ ok: true });
    fireEvent.click(screen.getByRole('button', { name: 'Email customer a copy' }));
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Send copy' }));
    });
    await waitFor(() => expect(m.post).toHaveBeenCalledWith('/api/mobile/assignments/7/agreement-signing/send', { to: ['lim@example.com'] }));
    expect(await screen.findByText('Copy sent to lim@example.com')).toBeInTheDocument();
  });

  it('a refused sign keeps the form and shows the reason', async () => {
    m.upload.mockResolvedValue({ urls: ['/uploads/sig.png'], queued: 0, rejected: [] });
    m.submit.mockResolvedValue({ status: 'conflict', code: 'AGREEMENT_SIGN_ALREADY_SIGNED' });
    renderPage();
    await signNow();
    expect(await screen.findByRole('alert')).toHaveTextContent('This agreement was already signed on another phone.');
    expect(screen.getByRole('button', { name: 'Sign agreement' })).toBeInTheDocument();
  });

  it('offline sign does not re-read the agreement over the network', async () => {
    m.online = false;
    m.upload.mockResolvedValue({ urls: [], queued: 1, rejected: [] });
    m.submit.mockImplementation(async (input: SubmitOrQueueInput) => {
      m.queued = [{ id: input.id, kind: input.kind, failed: false, createdAt: 1, url: input.url }];
      return { status: 'queued' };
    });
    renderPage();
    await screen.findByRole('button', { name: 'Sign agreement' });
    const reads = m.get.mock.calls.length;
    await signNow();
    await screen.findByText(QUEUED_MESSAGE);
    expect(m.get.mock.calls.length).toBe(reads);
  });

  it('a queued sign shows its line even when the agreement is not on the phone', async () => {
    m.online = false;
    m.get.mockRejectedValue(new Error('Network error'));
    m.queued = [{ kind: 'agreement-sign', failed: false, createdAt: 1, url: SIGN_URL }];
    renderPage();
    expect(await screen.findByText(QUEUED_MESSAGE)).toHaveClass('bg-[var(--status-success-bg)]', 'text-[var(--status-success-fg)]');
    expect(screen.queryByText("You're offline")).not.toBeInTheDocument();
  });

  it('a queued sign the server has already confirmed shows as signed', async () => {
    server = agreementView({ status: 'signed', stampStatus: 'done', signerName: 'Lim Ah Seng', signedUrl: '/x?v=s1', canSign: false });
    m.queued = [{ kind: 'agreement-sign', failed: false, createdAt: 1, url: SIGN_URL }];
    renderPage();
    expect(await screen.findByText('Signed by Lim Ah Seng')).toBeInTheDocument();
    expect(screen.queryByText(QUEUED_MESSAGE)).not.toBeInTheDocument();
  });

  it('a signed agreement shows no unsigned page and no empty box (the stamped PDF is the record)', async () => {
    server = agreementView({ status: 'signed', stampStatus: 'done', signerName: 'Lim', signedUrl: '/x?v=s1', canSign: false, box: null });
    renderPage();
    await screen.findByText('Signed by Lim');
    expect(screen.queryByTestId('pages')).not.toBeInTheDocument();
  });

  it('offline: Open signed PDF and Email wait for signal', async () => {
    m.online = false;
    server = agreementView({ status: 'signed', stampStatus: 'done', signerName: 'Lim', signedUrl: '/x?v=s1', canSign: false });
    renderPage();
    expect(await screen.findByRole('button', { name: 'Open signed PDF' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Email customer a copy' })).toBeDisabled();
    expect(screen.getByText('Needs signal.')).toBeInTheDocument();
  });

  it('a 401 signs out and goes to login', async () => {
    const { MobileApiError } = await import('@/lib/mobile/client');
    m.get.mockRejectedValue(new MobileApiError('Unauthorized', 401));
    renderPage();
    await waitFor(() => expect(m.logout).toHaveBeenCalled());
    expect(m.replace).toHaveBeenCalledWith('/m/login');
  });

  it('a dropped connection shows plain words, not the browser error', async () => {
    m.upload.mockResolvedValue({ urls: ['/uploads/sig.png'], queued: 0, rejected: [] });
    m.submit.mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    await signNow();
    expect(await screen.findByRole('alert')).toHaveTextContent("No signal — try again when you're back online.");
  });

  it('empty and closed states', async () => {
    m.get.mockResolvedValueOnce({ signing: null });
    renderPage();
    expect(await screen.findByText('No agreement to sign')).toBeInTheDocument();
    cleanup();
    server = agreementView({ canSign: false });
    renderPage();
    expect(await screen.findByText('Not open for signing')).toBeInTheDocument();
  });

  it('offline with nothing saved: says to open it once with signal', async () => {
    m.online = false;
    m.get.mockRejectedValue(new Error('Network error'));
    renderPage();
    expect(await screen.findByText("You're offline")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('AgreementSignPage — giving up a queued sign', () => {
  it("Can't get signature over a queued sign drops the sign and its image, then queues the can't-sign", async () => {
    const { discardQueued, removeQueued } = await import('@/lib/offline/queue');
    m.queued = [{
      id: 'q-sign', kind: 'agreement-sign', failed: false, createdAt: 1, url: SIGN_URL,
      body: { signatureClientPhotoId: 'photo-1' },
    }];
    m.submit.mockImplementation(async (input: SubmitOrQueueInput) => {
      m.queued = [{ id: input.id, kind: input.kind, failed: false, createdAt: 2, url: input.url }];
      return { status: 'queued' };
    });
    renderPage();
    await screen.findByText(QUEUED_MESSAGE);
    fireEvent.click(screen.getByRole('button', { name: "Can't get signature" }));
    fireEvent.click(screen.getByRole('radio', { name: 'Customer refused to sign' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    });
    expect(vi.mocked(removeQueued).mock.calls.map((c) => c[0])).toEqual(['q-sign']);
    expect(vi.mocked(discardQueued).mock.calls.map((c) => c[0])).toEqual(['photo-1']);
    expect((m.submit.mock.calls[0][0] as SubmitOrQueueInput)).toMatchObject({ url: UNABLE_URL, kind: 'agreement-unable' });
    expect(await screen.findByText(QUEUED_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Can't get signature" })).not.toBeInTheDocument();
  });
});
