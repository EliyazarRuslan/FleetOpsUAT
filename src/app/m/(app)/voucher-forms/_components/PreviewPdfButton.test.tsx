/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileApiError } from '@/lib/mobile/client';
import PreviewPdfButton from './PreviewPdfButton';
import { fetchPreviewPdf } from './previewPdf';

vi.mock('@/lib/mobile/client', async (orig) => ({ ...(await orig<object>()), getMobileToken: () => 'tok' }));

const setOnline = (v: boolean) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });
const pdf = () => new Response(new Blob(['%PDF'], { type: 'application/pdf' }), { status: 200 });
const refusal = (status: number, error: string, code?: string) =>
  new Response(JSON.stringify({ success: false, error, ...(code ? { code } : {}) }), { status, headers: { 'Content-Type': 'application/json' } });

let stub: { location: { href: string }; close: ReturnType<typeof vi.fn> };

beforeEach(() => {
  setOnline(true);
  stub = { location: { href: '' }, close: vi.fn() };
  vi.spyOn(window, 'open').mockImplementation(() => stub as unknown as Window);
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const tap = async () => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Preview PDF|Preparing/ }));
  });
};

describe('fetchPreviewPdf', () => {
  it('reads the watermarked draft through the authenticated preview route', async () => {
    globalThis.fetch = vi.fn(async () => pdf()) as typeof fetch;
    const file = await fetchPreviewPdf(42, 'VF-000042');
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/mobile/voucher-forms/42/preview', { headers: { Authorization: 'Bearer tok' }, cache: 'no-store' });
    expect(file.name).toBe('VF-000042-draft.pdf');
    expect(file.type).toBe('application/pdf');
  });

  it('a refusal keeps its status, code and words', async () => {
    globalThis.fetch = vi.fn(async () => refusal(409, 'Voucher cannot be previewed', 'VOUCHER_LOCKED')) as typeof fetch;
    const err = await fetchPreviewPdf(42, 'VF-000042').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MobileApiError);
    expect(err).toMatchObject({ status: 409, code: 'VOUCHER_LOCKED', message: 'Voucher cannot be previewed' });
  });
});

describe('PreviewPdfButton', () => {
  it('saves what is on screen BEFORE asking for the preview, then opens it like the issued PDF', async () => {
    const order: string[] = [];
    const beforeFetch = vi.fn(async () => {
      await Promise.resolve();
      order.push('flush');
    });
    globalThis.fetch = vi.fn(async () => {
      order.push('preview');
      return pdf();
    }) as typeof fetch;
    render(<PreviewPdfButton voucherId={42} voucherNo="VF-000042" beforeFetch={beforeFetch} />);
    await tap();
    expect(order).toEqual(['flush', 'preview']);
    expect(window.open).toHaveBeenCalledWith('', '_blank');
    expect(stub.location.href).toBe('blob:preview');
  });

  it('reads "Preparing…" and is disabled while the preview loads', async () => {
    let release: (r: Response) => void = () => undefined;
    globalThis.fetch = vi.fn(() => new Promise<Response>((resolve) => { release = resolve; })) as typeof fetch;
    render(<PreviewPdfButton voucherId={42} voucherNo="VF-000042" beforeFetch={async () => undefined} />);
    await tap();
    expect(screen.getByRole('button', { name: 'Preparing…' })).toBeDisabled();
    await act(async () => {
      release(pdf());
    });
    expect(screen.getByRole('button', { name: 'Preview PDF' })).toBeEnabled();
  });

  it('429: says to try again later and closes the blank tab', async () => {
    globalThis.fetch = vi.fn(async () => refusal(429, 'Too many previews — try again later')) as typeof fetch;
    render(<PreviewPdfButton voucherId={42} voucherNo="VF-000042" beforeFetch={async () => undefined} />);
    await tap();
    expect(screen.getByRole('alert')).toHaveTextContent('Too many previews — try again later.');
    expect(stub.close).toHaveBeenCalled();
  });

  it('another refusal shows the server’s words', async () => {
    globalThis.fetch = vi.fn(async () => refusal(409, 'A signature image no longer matches what was signed. Ask the office to review this voucher.', 'SIGNATURE_MISMATCH')) as typeof fetch;
    render(<PreviewPdfButton voucherId={42} voucherNo="VF-000042" beforeFetch={async () => undefined} />);
    await tap();
    expect(screen.getByRole('alert')).toHaveTextContent('A signature image no longer matches what was signed.');
  });

  it('held by the page (an edit only saved on the phone): disabled, with the reason it is given', () => {
    render(<PreviewPdfButton voucherId={42} voucherNo="VF-000042" beforeFetch={async () => undefined} disabled disabledReason="Connect to preview the PDF." />);
    expect(screen.getByRole('button', { name: 'Preview PDF' })).toBeDisabled();
    expect(screen.getByText('Connect to preview the PDF.')).toBeInTheDocument();
  });

  it('offline and held: the reason shows once', () => {
    setOnline(false);
    render(<PreviewPdfButton voucherId={42} voucherNo="VF-000042" beforeFetch={async () => undefined} disabled disabledReason="Connect to preview the PDF." />);
    expect(screen.getAllByText('Connect to preview the PDF.')).toHaveLength(1);
  });

  it('offline: disabled, says to connect, opens nothing', () => {
    setOnline(false);
    render(<PreviewPdfButton voucherId={42} voucherNo="VF-000042" beforeFetch={async () => undefined} />);
    expect(screen.getByText('Connect to preview the PDF.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview PDF' })).toBeDisabled();
    expect(window.open).not.toHaveBeenCalled();
  });
});
