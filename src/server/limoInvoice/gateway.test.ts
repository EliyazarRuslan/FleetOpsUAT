import { describe, expect, it, vi } from 'vitest';
import { MX_FEE_TYPE, type MxInvoiceRequest } from '@/lib/limoInvoice/types';
import { mockSend, sendToMaximo } from './gateway';

const endpoint = { url: 'https://mx.example.test/script/GB_FLEETOPS_LIMOBILL', maxAuth: 'dXNlcjpwdw==', timeoutMs: 30_000 };

const request: MxInvoiceRequest = {
  externalRef: 'L7P0AAH',
  customer: 'C00000430',
  costCentre: '015',
  description: 'BEING CHARGES FOR LIMOUSINE SERVICE - JOB L7P0AAH ON 12/12/2026',
  lines: [{ type: MX_FEE_TYPE.TRANSFER, description: 'Base fare', amount: 487.5 }],
};

const OK_BODY = {
  status: 'OK', created: true, externalRef: 'L7P0AAH', salesOrder: 'SO1228317', agreement: 'GBCR~12753',
  invoice: 'CXI00191502', invoiceStatus: 'REVIEWED', preTax: 487.5, gstPercent: 9, gst: 43.88, total: 531.38,
  expectedPreTax: 487.5, amountMatches: true,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('sendToMaximo', () => {
  it('posts the request as JSON with the MAXAUTH header and reads the invoice back', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(OK_BODY));
    const result = await sendToMaximo(request, endpoint, fetchMock);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(endpoint.url);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ MAXAUTH: endpoint.maxAuth, 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual(request);
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);

    expect(result).toEqual({
      ok: true,
      data: {
        created: true, salesOrder: 'SO1228317', agreement: 'GBCR~12753', invoice: 'CXI00191502', invoiceStatus: 'REVIEWED',
        preTax: 487.5, gstPercent: 9, gst: 43.88, total: 531.38, amountMatches: true,
      },
    });
  });

  it.each([
    ['CUSTOMER_NOT_FOUND', false],
    ['INVALID_REQUEST', false],
    ['REFERENCE_CONFLICT', false],
    ['NUMBER_COLLISION', true],
    ['MAXIMO_ERROR', true],
  ])('reports Maximo error %s (retry: %s)', async (code, retryable) => {
    const fetchMock = vi.fn().mockResolvedValue(json({ status: 'ERROR', code, message: 'explained by Maximo' }));
    expect(await sendToMaximo(request, endpoint, fetchMock)).toEqual({ ok: false, code, message: 'explained by Maximo', retryable });
  });

  it('retries a network failure or a timeout', async () => {
    const failed = await sendToMaximo(request, endpoint, vi.fn().mockRejectedValue(new Error('ECONNRESET')));
    expect(failed).toMatchObject({ ok: false, code: 'NETWORK', retryable: true });
    const timedOut = await sendToMaximo(request, endpoint, vi.fn().mockRejectedValue(Object.assign(new Error('aborted'), { name: 'TimeoutError' })));
    expect(timedOut).toMatchObject({ ok: false, code: 'TIMEOUT', retryable: true });
  });

  it.each([
    ['getaddrinfo ENOTFOUND mxuat.example', 'ENOTFOUND', 'Could not reach Maximo: fetch failed (getaddrinfo ENOTFOUND mxuat.example)'],
    ['unable to verify the first certificate', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'Could not reach Maximo: fetch failed (UNABLE_TO_VERIFY_LEAF_SIGNATURE: unable to verify the first certificate)'],
    ['unexpected redirect', undefined, 'Could not reach Maximo: fetch failed (unexpected redirect)'],
    ['', 'ECONNREFUSED', 'Could not reach Maximo: fetch failed (ECONNREFUSED)'],
  ])('says why the network call failed: %s', async (causeMessage, code, message) => {
    // Node's fetch throws "fetch failed" and keeps the reason on `cause`.
    const cause = Object.assign(new Error(causeMessage), code ? { code } : {});
    const failed = await sendToMaximo(request, endpoint, vi.fn().mockRejectedValue(new TypeError('fetch failed', { cause })));
    expect(failed).toEqual({ ok: false, code: 'NETWORK', message, retryable: true });
  });

  it('keeps the login out of a network failure reason', async () => {
    const password = 'made-up-pass';
    const login = { ...endpoint, maxAuth: Buffer.from(`user:${password}`, 'utf8').toString('base64') };
    const cause = new Error(`bad header ${login.maxAuth} for ${password}`);
    const failed = await sendToMaximo(request, login, vi.fn().mockRejectedValue(new TypeError('fetch failed', { cause })));
    expect(failed.ok).toBe(false);
    if (failed.ok) return;
    expect(failed.message).not.toContain(login.maxAuth);
    expect(failed.message).not.toContain(password);
    expect(failed.message).toContain('***');
  });

  it('reports a refused login without retrying', async () => {
    const result = await sendToMaximo(request, endpoint, vi.fn().mockResolvedValue(new Response('denied', { status: 401 })));
    expect(result).toMatchObject({ ok: false, code: 'HTTP_401', retryable: false });
  });

  it('retries a server error', async () => {
    const result = await sendToMaximo(request, endpoint, vi.fn().mockResolvedValue(new Response('oops', { status: 503 })));
    expect(result).toMatchObject({ ok: false, code: 'HTTP_503', retryable: true });
  });

  it.each([
    ['a body that is not JSON', new Response('<html>login</html>', { status: 200 })],
    ['an OK without a CXI invoice number', json({ ...OK_BODY, invoice: 'LXI00000001' })],
    ['an OK for another reference', json({ ...OK_BODY, externalRef: 'OTHER' })],
    ['an unknown status', json({ status: 'MAYBE' })],
  ])('treats %s as a bad response and retries', async (_label, response) => {
    const result = await sendToMaximo(request, endpoint, vi.fn().mockResolvedValue(response));
    expect(result).toMatchObject({ ok: false, code: 'BAD_RESPONSE', retryable: true });
  });

  it('never puts the login in an error message', async () => {
    const result = await sendToMaximo(request, endpoint, vi.fn().mockRejectedValue(new Error(`failed with ${endpoint.maxAuth}`)));
    expect(JSON.stringify(result)).not.toContain(endpoint.maxAuth);
  });
});

describe('sendToMaximo — review hardening', () => {
  it("keeps the script's own refusal when it comes with an error status", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ status: 'ERROR', code: 'CUSTOMER_NOT_FOUND', message: 'Customer C1 not found' }, 400));
    expect(await sendToMaximo(request, endpoint, fetchMock)).toEqual({ ok: false, code: 'CUSTOMER_NOT_FOUND', message: 'Customer C1 not found', retryable: false });
  });

  it('never takes a success body from an error status', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(OK_BODY, 500));
    expect(await sendToMaximo(request, endpoint, fetchMock)).toMatchObject({ ok: false, code: 'HTTP_500', retryable: true });
  });

  it('refuses the login status whatever the body says', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ status: 'ERROR', code: 'MAXIMO_ERROR', message: 'x' }, 401));
    expect(await sendToMaximo(request, endpoint, fetchMock)).toMatchObject({ ok: false, code: 'HTTP_401', retryable: false });
  });

  it("flattens Maximo's message to one line, so it cannot forge log lines", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ status: 'ERROR', code: 'MAXIMO_ERROR', message: 'BMXAA1234E\r\n[limo-mx-invoice] L1 → CXI00000001\u0000 done' }));
    const result = await sendToMaximo(request, endpoint, fetchMock);
    expect(!result.ok && result.message).toBe('BMXAA1234E [limo-mx-invoice] L1 → CXI00000001 done');
  });

  it('removes the password itself from a transport error, not only the header value', async () => {
    const secret = { ...endpoint, maxAuth: Buffer.from('fleetops:S3cret-Pass').toString('base64') };
    const fetchMock = vi.fn().mockRejectedValue(new Error(`connect failed for fleetops:S3cret-Pass (${secret.maxAuth})`));
    const result = await sendToMaximo(request, secret, fetchMock);
    expect(!result.ok && result.message).not.toContain('S3cret-Pass');
    expect(!result.ok && result.message).not.toContain(secret.maxAuth);
  });
});

describe('mockSend', () => {
  it('answers like Maximo with a MOCK invoice number and 9% GST', () => {
    const result = mockSend(request, 42);
    expect(result).toEqual({
      ok: true,
      data: {
        created: true, salesOrder: 'MOCKSO0000042', agreement: null, invoice: 'MOCK00000042', invoiceStatus: 'REVIEWED',
        preTax: 487.5, gstPercent: 9, gst: 43.88, total: 531.38, amountMatches: true,
      },
    });
  });
});
