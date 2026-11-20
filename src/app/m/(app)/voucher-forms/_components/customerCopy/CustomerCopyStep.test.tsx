/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';
import CustomerCopyStep from './CustomerCopyStep';
import { canSend, earlierSentLine, emailErrors, recipients, sendErrorMessage, sentLine, sentStampState, sharedLine } from './customerCopyModel';
import { canShareFile, shareOrDownload } from './sharePdf';

const post = vi.fn();
const get = vi.fn();
vi.mock('@/lib/mobile/client', async (orig) => ({
  ...(await orig<object>()),
  mobileApi: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
  getMobileToken: () => 'tok',
}));

const prefill = (email: string | null) => ({ sections: [{ sectionKey: 'open', vehicle: 'PRIMARY', customerEmail: email }] });

function renderStep(props: Partial<Parameters<typeof CustomerCopyStep>[0]> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <CustomerCopyStep voucherId={42} voucherNo="VF-000042" {...props} />
    </QueryClientProvider>,
  );
}

const setOnline = (v: boolean) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });

beforeEach(() => {
  setOnline(true);
  get.mockResolvedValue(prefill('lim@acme.sg'));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('customerCopyModel', () => {
  it('validates the list', () => {
    expect(emailErrors([''])).toEqual(['Enter the customer’s email.']);
    expect(emailErrors(['a@x.sg', 'nope', ''])).toEqual(['', 'That doesn’t look like an email address.', '']);
    expect(emailErrors(['a@x.sg', 'A@x.sg'])[1]).toBe('Already in the list.');
    expect(recipients([' A@x.sg ', '', 'b@y.sg'])).toEqual(['a@x.sg', 'b@y.sg']);
    expect(canSend(['a@x.sg', 'bad'])).toBe(false);
  });
  it('maps server refusals and formats the sent line', () => {
    expect(sendErrorMessage(409, 'Sign a stage first')).toBe('Sign a stage first');
    expect(sendErrorMessage(429)).toMatch(/Too many sends/);
    expect(sendErrorMessage(503)).toMatch(/use WhatsApp/);
    expect(sendErrorMessage(413)).toMatch(/too large/);
    expect(sentLine(['a@x.sg'], '2026-10-21T06:05:00Z')).toBe('Sent to a@x.sg at 14:05');
    expect(sentLine(['a@x.sg', 'b@y.sg'], null)).toBe('Sent to a@x.sg and 1 more');
  });
  it('formats the shared line — never "sent"', () => {
    expect(sharedLine(null)).toBe('');
    expect(sharedLine('2026-10-21T06:05:00Z')).toBe('Shared from this phone at 14:05');
  });
});

describe('sentStampState — is the "Sent to …" stamp for the stages signed now?', () => {
  const stamp = { sentTo: ['lim@acme.sg'], sentAt: '2026-11-17T06:05:00Z' };
  const signed = (...at: string[]) => at.map((signedAt, i) => ({ slotKey: `s${i}`, signedAt }));

  it('current when sent at or after the newest signature', () => {
    expect(sentStampState(stamp, signed('2026-11-17T02:00:00Z'))).toEqual({ sent: stamp, earlier: null });
    expect(sentStampState(stamp, signed('2026-11-17T02:00:00Z', '2026-11-17T06:05:00Z'))).toEqual({ sent: stamp, earlier: null });
  });

  it('an earlier copy once a stage is signed after it was sent', () => {
    expect(sentStampState(stamp, signed('2026-11-17T02:00:00Z', '2026-11-20T03:00:00Z'))).toEqual({ sent: null, earlier: stamp });
    expect(sentStampState({ sentTo: ['lim@acme.sg'], sentAt: null }, signed('2026-11-17T02:00:00Z'))).toEqual({ sent: null, earlier: { sentTo: ['lim@acme.sg'], sentAt: null } });
  });

  it('nothing sent: neither; no signatures: a stamp counts as current', () => {
    expect(sentStampState(null, signed('2026-11-17T02:00:00Z'))).toEqual({ sent: null, earlier: null });
    expect(sentStampState({ sentTo: [], sentAt: null }, [])).toEqual({ sent: null, earlier: null });
    expect(sentStampState(stamp, [])).toEqual({ sent: stamp, earlier: null });
  });

  it('words the earlier copy quietly', () => {
    expect(earlierSentLine(stamp)).toBe('Earlier copy sent to lim@acme.sg at 14:05.');
    expect(earlierSentLine({ sentTo: ['a@x.sg', 'b@y.sg'], sentAt: null })).toBe('Earlier copy sent to a@x.sg, b@y.sg.');
  });
});

const fillReady = async () => waitFor(() => expect(screen.getByLabelText('Customer email')).toHaveValue('lim@acme.sg'));

describe('CustomerCopyStep', () => {
  it('offers two actions, Email and WhatsApp — the old Share PDF label is gone', async () => {
    renderStep();
    await fillReady();
    expect(screen.getByRole('button', { name: 'Email' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'WhatsApp' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Share PDF/ })).toBeNull();
  });

  it('prefills the customer email and sends', async () => {
    post.mockResolvedValue({ sentTo: ['lim@acme.sg'], sentAt: '2026-10-21T06:05:00Z' });
    renderStep();
    await fillReady();
    fireEvent.click(screen.getByRole('button', { name: 'Email' }));
    await screen.findByText('Sent to lim@acme.sg at 14:05');
    expect(post).toHaveBeenCalledWith('/api/mobile/voucher-forms/42/send', { to: ['lim@acme.sg'] });
  });

  it('adds up to 3 addresses and validates inline before sending', async () => {
    get.mockResolvedValue(prefill(null));
    renderStep();
    fireEvent.click(screen.getByRole('button', { name: 'Email' }));
    expect(await screen.findByText('Enter the customer’s email.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Customer email'), { target: { value: 'a@x.sg' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Add another' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Add another' }));
    expect(screen.queryByRole('button', { name: '+ Add another' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Also send to (2)'), { target: { value: 'bad' } });
    expect(screen.getByText('That doesn’t look like an email address.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove address 2' }));
    expect(screen.queryByText('That doesn’t look like an email address.')).toBeNull();
  });

  it.each([
    [429, 'Too many sends — try again later.'],
    [503, 'Email isn’t set up — use WhatsApp instead.'],
    [413, 'The PDF is too large to email — use WhatsApp instead.'],
  ])('shows the %i refusal in plain words', async (status, message) => {
    post.mockRejectedValue(new MobileApiError('x', status));
    renderStep();
    await fillReady();
    fireEvent.click(screen.getByRole('button', { name: 'Email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('Email on a draft with an issued PDF sends like a signed one; a 409 shows the server’s own words', async () => {
    post.mockRejectedValueOnce(new MobileApiError('Sign a stage first', 409, 'NOT_SIGNED'));
    renderStep();
    await fillReady();
    fireEvent.click(screen.getByRole('button', { name: 'Email' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign a stage first');
    expect(post).toHaveBeenCalledTimes(1);
  });

  describe('PDF_OUT_OF_DATE', () => {
    const outOfDate = () => new MobileApiError('This voucher has a newer signature. Open it again to refresh the PDF, then send.', 409, 'PDF_OUT_OF_DATE');
    const urls = () => post.mock.calls.map((c) => c[0]);

    it('re-issues the PDF once, then sends again', async () => {
      post
        .mockRejectedValueOnce(outOfDate())
        .mockResolvedValueOnce({ pdfUrl: '/uploads/voucher-forms/42/b.pdf', final: false })
        .mockResolvedValueOnce({ sentTo: ['lim@acme.sg'], sentAt: '2026-10-21T06:05:00Z' });
      renderStep();
      await fillReady();
      fireEvent.click(screen.getByRole('button', { name: 'Email' }));
      await screen.findByText('Sent to lim@acme.sg at 14:05');
      expect(urls()).toEqual(['/api/mobile/voucher-forms/42/send', '/api/mobile/voucher-forms/42/generate', '/api/mobile/voucher-forms/42/send']);
      expect(post.mock.calls[1][1]).toEqual({});
    });

    it('a failed re-issue shows its server message and does not send', async () => {
      post.mockRejectedValueOnce(outOfDate()).mockRejectedValueOnce(new MobileApiError('Readings are missing for Close rental — open the voucher and complete them.', 409, 'STAGE_INCOMPLETE'));
      renderStep();
      await fillReady();
      fireEvent.click(screen.getByRole('button', { name: 'Email' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Readings are missing for Close rental — open the voucher and complete them.');
      expect(urls()).toEqual(['/api/mobile/voucher-forms/42/send', '/api/mobile/voucher-forms/42/generate']);
    });

    it('a failed retry shows its server message — no loop', async () => {
      post
        .mockRejectedValueOnce(outOfDate())
        .mockResolvedValueOnce({ pdfUrl: '/uploads/voucher-forms/42/b.pdf', final: false })
        .mockRejectedValueOnce(outOfDate());
      renderStep();
      await fillReady();
      fireEvent.click(screen.getByRole('button', { name: 'Email' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('This voucher has a newer signature. Open it again to refresh the PDF, then send.');
      expect(post).toHaveBeenCalledTimes(3);
    });
  });

  it('offline: both actions are disabled and the step says why', async () => {
    setOnline(false);
    renderStep();
    expect(screen.getByText('Connect to send the customer copy.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Email' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'WhatsApp' })).toBeDisabled();
  });

  it('held (a newer signature is still syncing): no Email or WhatsApp, only the reason', () => {
    renderStep({ hold: 'Signed — will sync. You can send the customer copy once it has synced.' });
    expect(screen.getByText('Signed — will sync. You can send the customer copy once it has synced.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Email' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'WhatsApp' })).toBeNull();
  });

  it('reopening a sent voucher shows the sent state; Send again reopens the form', () => {
    renderStep({ initialSent: { sentTo: ['lim@acme.sg'], sentAt: '2026-10-21T06:05:00Z' } });
    expect(screen.getByText('Sent to lim@acme.sg at 14:05')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Email' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send again' }));
    expect(screen.getByRole('button', { name: 'Email' })).toBeInTheDocument();
  });

  it('a copy sent before the newest signature: the Email form shows, with one quiet line about the earlier copy', async () => {
    renderStep({
      initialSent: { sentTo: ['lim@acme.sg'], sentAt: '2026-10-21T06:05:00Z' },
      signatures: [{ signedAt: '2026-10-21T02:00:00Z' }, { signedAt: '2026-10-24T03:00:00Z' }],
    });
    expect(screen.getByText('Earlier copy sent to lim@acme.sg at 14:05.')).toBeInTheDocument();
    expect(screen.queryByText('Sent to lim@acme.sg at 14:05')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send again' })).toBeNull();
    await fillReady();
    expect(screen.getByRole('button', { name: 'Email' })).toBeEnabled();
  });

  it('a copy sent after the newest signature keeps the sent banner', () => {
    renderStep({
      initialSent: { sentTo: ['lim@acme.sg'], sentAt: '2026-10-21T06:05:00Z' },
      signatures: [{ signedAt: '2026-10-21T02:00:00Z' }],
    });
    expect(screen.getByText('Sent to lim@acme.sg at 14:05')).toBeInTheDocument();
    expect(screen.queryByText(/Earlier copy/)).toBeNull();
  });

  it('skip records a reason (UI only) and can be undone; the reasons are unchanged', () => {
    renderStep();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText('Why not send it?')).toBeInTheDocument();
    expect(['Customer declined', 'No email', 'Will send later'].every((r) => screen.getByRole('button', { name: r }))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Customer declined' }));
    expect(screen.getByText('Not sent — customer declined.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send anyway' }));
    expect(screen.getByRole('button', { name: 'Email' })).toBeInTheDocument();
  });
});

describe('CustomerCopyStep — WhatsApp', () => {
  const pdfFetch = () => {
    globalThis.fetch = vi.fn(async () => new Response(new Blob(['%PDF']), { status: 200 })) as typeof fetch;
  };
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'canShare');
  });

  it('fetches the stored PDF, hands it to the share sheet and says when it was shared', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-21T06:05:00Z'));
    pdfFetch();
    const share = vi.fn(async () => undefined);
    Object.assign(navigator, { share, canShare: () => true });
    renderStep();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
    });
    expect(await screen.findByText('Shared from this phone at 14:05')).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/mobile/voucher-forms/42/pdf?current=1', { headers: { Authorization: 'Bearer tok' } });
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: 'VF-000042' }));
    expect(document.body.textContent).not.toMatch(/\bsent\b/i);
  });

  it('a closed share sheet says nothing', async () => {
    pdfFetch();
    Object.assign(navigator, { share: vi.fn(async () => { throw new DOMException('closed', 'AbortError'); }), canShare: () => true });
    renderStep();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
    });
    expect(screen.queryByText(/Shared from this phone/)).toBeNull();
    expect(screen.queryByText(/downloaded/)).toBeNull();
  });

  it('no file sharing on this phone: downloads it and tells the CCR to attach it — never "sent"', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:pdf');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    pdfFetch();
    renderStep();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
    });
    expect(await screen.findByText('PDF downloaded — attach it in WhatsApp.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\bsent\b/i);
  });
});

describe('CustomerCopyStep — WhatsApp with a PDF behind its signatures (409 PDF_OUT_OF_DATE)', () => {
  const BEHIND = 'This voucher has a newer signature. Open it again to refresh the PDF, then send.';
  const behind = () => new Response(JSON.stringify({ success: false, error: BEHIND, code: 'PDF_OUT_OF_DATE' }), { status: 409 });
  const pdf = () => new Response(new Blob(['%PDF']), { status: 200 });
  const share = vi.fn(async () => undefined);
  const fetches = () => vi.mocked(globalThis.fetch).mock.calls.map((c) => c[0]);
  beforeEach(() => {
    Object.assign(navigator, { share, canShare: () => true });
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'canShare');
  });
  const tapWhatsApp = async () => {
    renderStep();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
    });
  };

  it('re-issues the PDF once, fetches it once more, then shares', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(behind()).mockResolvedValueOnce(pdf()) as typeof fetch;
    post.mockResolvedValueOnce({ pdfUrl: '/uploads/voucher-forms/42/b.pdf', final: false });
    await tapWhatsApp();
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(post.mock.calls).toEqual([['/api/mobile/voucher-forms/42/generate', {}]]);
    expect(fetches()).toEqual(['/api/mobile/voucher-forms/42/pdf?current=1', '/api/mobile/voucher-forms/42/pdf?current=1']);
  });

  it('a failed re-issue shows its server message and shares nothing', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(behind()) as typeof fetch;
    post.mockRejectedValueOnce(new MobileApiError('Readings are missing for Close rental — open the voucher and complete them.', 409, 'STAGE_INCOMPLETE'));
    await tapWhatsApp();
    expect(await screen.findByText('Readings are missing for Close rental — open the voucher and complete them.')).toBeInTheDocument();
    expect(share).not.toHaveBeenCalled();
    expect(fetches()).toHaveLength(1);
  });

  it('a retry that is still behind shows the server message — no loop, nothing shared', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(behind()).mockResolvedValueOnce(behind()) as typeof fetch;
    post.mockResolvedValueOnce({ pdfUrl: '/uploads/voucher-forms/42/b.pdf', final: false });
    await tapWhatsApp();
    expect(await screen.findByText(BEHIND)).toBeInTheDocument();
    expect(share).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
    expect(fetches()).toHaveLength(2);
  });
});

describe('sharePdf', () => {
  const file = new File(['%PDF'], 'VF-000042.pdf', { type: 'application/pdf' });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'canShare');
  });

  it('uses the share sheet when files can be shared', async () => {
    const share = vi.fn(async () => undefined);
    Object.assign(navigator, { share, canShare: () => true });
    expect(canShareFile(file)).toBe(true);
    await expect(shareOrDownload(file, 'VF-000042')).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith({ files: [file], title: 'VF-000042' });
    share.mockRejectedValueOnce(new DOMException('closed', 'AbortError'));
    await expect(shareOrDownload(file, 'VF-000042')).resolves.toBe('cancelled');
  });

  it('falls back to a download where sharing files is unsupported', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:pdf');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    expect(canShareFile(file)).toBe(false);
    await expect(shareOrDownload(file, 'VF-000042')).resolves.toBe('downloaded');
    expect(click).toHaveBeenCalled();
  });
});
