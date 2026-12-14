import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GatewayResult } from './gateway';

const m = vi.hoisted(() => ({
  claimNext: vi.fn(),
  markSent: vi.fn(),
  markRetry: vi.fn(),
  markFailed: vi.fn(),
  hasSchema: vi.fn(),
  sendToMaximo: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getPool: async () => ({ pool: 'write' }) }));
vi.mock('./schema', () => ({ hasLimoInvoiceSchema: m.hasSchema }));
vi.mock('./store', () => ({ claimNext: m.claimNext, markSent: m.markSent, markRetry: m.markRetry, markFailed: m.markFailed }));
vi.mock('./gateway', async (importOriginal) => ({ ...(await importOriginal<typeof import('./gateway')>()), sendToMaximo: m.sendToMaximo }));

import { MX_SETTLE_SECONDS } from '@/lib/limoInvoice/types';
import { MAX_ATTEMPTS, MAX_PER_TICK, retryDelaySeconds, runLimoInvoiceSender, UNSETTLED_MIN_DELAY_SECONDS } from './runSender';

const REQUEST = {
  externalRef: 'L7P0AAH', customer: 'C00000430', costCentre: '015', description: 'BEING CHARGES',
  lines: [{ type: 'MISC - TRANSFER SERVICE', description: 'Base fare', amount: 487.5 }],
};
const claimed = (patch: Record<string, unknown> = {}) => ({ id: '7', external_ref: 'L7P0AAH', request_json: JSON.stringify(REQUEST), attempts: 1, ...patch });

const OK: GatewayResult = {
  ok: true,
  data: { created: true, salesOrder: 'SO1', agreement: 'GBCR~1', invoice: 'CXI00191502', invoiceStatus: 'REVIEWED', preTax: 487.5, gstPercent: 9, gst: 43.88, total: 531.38, amountMatches: true },
};
const fail = (code: string, retryable: boolean): GatewayResult => ({ ok: false, code, message: `${code} happened`, retryable });

function stubLive() {
  vi.stubEnv('LIMO_MX_INVOICE_MODE', 'live');
  vi.stubEnv('LIMO_MX_INVOICE_URL', 'https://mx.example.test/script');
  vi.stubEnv('LIMO_MX_INVOICE_USER', 'fleetops');
  vi.stubEnv('LIMO_MX_INVOICE_PASSWORD', 'secret');
  vi.stubEnv('LIMO_MX_INVOICE_TIMEOUT_MS', '90000');
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  stubLive();
  m.hasSchema.mockResolvedValue(true);
  m.claimNext.mockResolvedValue(null);
  m.markSent.mockResolvedValue(true);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('runLimoInvoiceSender', () => {
  it('does nothing while switched off', async () => {
    vi.stubEnv('LIMO_MX_INVOICE_MODE', 'off');
    expect(await runLimoInvoiceSender()).toEqual({ skipped: 'off', sent: 0, retried: 0, failed: 0 });
    expect(m.claimNext).not.toHaveBeenCalled();
  });

  it('does nothing before the migration, or without a Maximo connection', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect((await runLimoInvoiceSender()).skipped).toBe('no-schema');
    m.hasSchema.mockResolvedValue(true);
    vi.stubEnv('LIMO_MX_INVOICE_URL', 'http://plain.example.test');
    expect((await runLimoInvoiceSender()).skipped).toBe('not-configured');
    expect(m.claimNext).not.toHaveBeenCalled();
  });

  it('sends a queued invoice and stores what Maximo returned', async () => {
    m.claimNext.mockResolvedValueOnce(claimed()).mockResolvedValueOnce(null);
    m.sendToMaximo.mockResolvedValue(OK);

    expect(await runLimoInvoiceSender()).toEqual({ skipped: null, sent: 1, retried: 0, failed: 0 });
    expect(m.sendToMaximo.mock.calls[0][0]).toEqual(REQUEST);
    expect(m.markSent).toHaveBeenCalledWith(expect.anything(), '7', OK.data, 'live');
    // The lease outlasts the 90 s call timeout; only rows queued in this mode are taken.
    expect(m.claimNext.mock.calls[0][1]).toBeGreaterThan(90);
    expect(m.claimNext.mock.calls[0][2]).toBe('live');
  });

  it('puts the numbers Maximo issued on record before storing them', async () => {
    const events: string[] = [];
    vi.mocked(console.log).mockImplementation((line: string) => { events.push(`log ${line}`); });
    m.markSent.mockImplementation(async () => { events.push('store'); return true; });
    m.claimNext.mockResolvedValueOnce(claimed()).mockResolvedValueOnce(null);
    m.sendToMaximo.mockResolvedValue(OK);

    await runLimoInvoiceSender();
    expect(events).toHaveLength(2);
    expect(events[0]).toContain('L7P0AAH → CXI00191502 / SO1');
    expect(events[1]).toBe('store');
  });

  it('says loudly when Maximo issued an invoice but its row was no longer queued', async () => {
    m.markSent.mockResolvedValue(false);
    m.claimNext.mockResolvedValueOnce(claimed()).mockResolvedValueOnce(null);
    m.sendToMaximo.mockResolvedValue(OK);

    expect(await runLimoInvoiceSender()).toMatchObject({ sent: 0, failed: 1 });
    expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toContain('CXI00191502');
  });

  it('survives a failed store: the next tick replays the same reference', async () => {
    m.markSent.mockRejectedValueOnce(new Error('db down'));
    // The tick ends at the failed store, so only one claim is made.
    m.claimNext.mockResolvedValueOnce(claimed());
    m.sendToMaximo.mockResolvedValue(OK);

    expect(await runLimoInvoiceSender()).toEqual({ skipped: null, sent: 0, retried: 0, failed: 0 });
    expect(vi.mocked(console.log).mock.calls.flat().join(' ')).toContain('CXI00191502');
  });

  it('sends one at a time, in claim order, up to the per-tick limit', async () => {
    const order: string[] = [];
    let inFlight = 0;
    m.claimNext.mockImplementation(async () => claimed({ id: String(order.length + 1) }));
    m.sendToMaximo.mockImplementation(async () => {
      inFlight += 1;
      expect(inFlight).toBe(1);
      await Promise.resolve();
      inFlight -= 1;
      return OK;
    });
    m.markSent.mockImplementation(async (_pool, id: string) => { order.push(id); return true; });

    const result = await runLimoInvoiceSender();
    expect(result.sent).toBe(MAX_PER_TICK);
    expect(order).toEqual(['1', '2', '3', '4', '5']);
  });

  it('retries a transient failure with a growing wait', async () => {
    m.claimNext.mockResolvedValueOnce(claimed({ attempts: 2 })).mockResolvedValueOnce(null);
    m.sendToMaximo.mockResolvedValue(fail('TIMEOUT', true));

    expect(await runLimoInvoiceSender()).toMatchObject({ retried: 1, failed: 0 });
    expect(m.markRetry).toHaveBeenCalledWith(expect.anything(), '7', 'TIMEOUT', 'TIMEOUT happened', retryDelaySeconds(2, 'TIMEOUT'));
    expect(m.markFailed).not.toHaveBeenCalled();
  });

  it('fails at once on a refusal that needs a person', async () => {
    m.claimNext.mockResolvedValueOnce(claimed()).mockResolvedValueOnce(null);
    m.sendToMaximo.mockResolvedValue(fail('CUSTOMER_NOT_FOUND', false));

    expect(await runLimoInvoiceSender()).toMatchObject({ retried: 0, failed: 1 });
    expect(m.markFailed).toHaveBeenCalledWith(expect.anything(), '7', 'CUSTOMER_NOT_FOUND', 'CUSTOMER_NOT_FOUND happened');
  });

  it('gives up after the last attempt', async () => {
    m.claimNext.mockResolvedValueOnce(claimed({ attempts: MAX_ATTEMPTS })).mockResolvedValueOnce(null);
    m.sendToMaximo.mockResolvedValue(fail('NETWORK', true));

    expect(await runLimoInvoiceSender()).toMatchObject({ retried: 0, failed: 1 });
    expect(m.markRetry).not.toHaveBeenCalled();
  });

  it.each([
    ['not JSON', 'nope'],
    ['for another reference', JSON.stringify({ ...REQUEST, externalRef: 'OTHER' })],
    ['without lines', JSON.stringify({ ...REQUEST, lines: [] })],
  ])('fails a saved request that is %s without calling Maximo', async (_label, requestJson) => {
    m.claimNext.mockResolvedValueOnce(claimed({ request_json: requestJson })).mockResolvedValueOnce(null);
    expect(await runLimoInvoiceSender()).toMatchObject({ failed: 1 });
    expect(m.sendToMaximo).not.toHaveBeenCalled();
    expect(m.markFailed.mock.calls[0][2]).toBe('BAD_SNAPSHOT');
  });

  it('uses the mock gateway in mock mode', async () => {
    vi.stubEnv('LIMO_MX_INVOICE_MODE', 'mock');
    vi.stubEnv('LIMO_MX_INVOICE_URL', '');
    m.claimNext.mockResolvedValueOnce(claimed()).mockResolvedValueOnce(null);

    expect(await runLimoInvoiceSender()).toMatchObject({ sent: 1 });
    expect(m.sendToMaximo).not.toHaveBeenCalled();
    expect(m.markSent.mock.calls[0][2]).toMatchObject({ invoice: 'MOCK00000007' });
    expect(m.markSent.mock.calls[0][3]).toBe('mock');
  });

  it('never throws, and can run again after a database failure', async () => {
    m.claimNext.mockRejectedValueOnce(new Error('db down'));
    expect(await runLimoInvoiceSender()).toEqual({ skipped: null, sent: 0, retried: 0, failed: 0 });
    m.claimNext.mockResolvedValue(null);
    expect((await runLimoInvoiceSender()).skipped).toBeNull();
  });

  it('skips a tick that starts while another is still sending', async () => {
    let release: (value: GatewayResult) => void = () => undefined;
    m.claimNext.mockResolvedValueOnce(claimed()).mockResolvedValue(null);
    m.sendToMaximo.mockReturnValue(new Promise<GatewayResult>((resolve) => { release = resolve; }));

    const first = runLimoInvoiceSender();
    await vi.waitFor(() => expect(m.sendToMaximo).toHaveBeenCalled());
    expect((await runLimoInvoiceSender()).skipped).toBe('busy');
    release(OK);
    expect((await first).sent).toBe(1);
  });
});

describe('retryDelaySeconds', () => {
  it('grows from 1 minute to 1 hour', () => {
    expect([1, 2, 3, 4, 5, 9].map((attempts) => retryDelaySeconds(attempts))).toEqual([60, 300, 900, 3600, 3600, 3600]);
  });

  it.each(['TIMEOUT', 'NETWORK', 'BAD_RESPONSE', 'HTTP_502'])('waits at least 5 minutes after %s — Maximo may still be working on the call', (code) => {
    expect(retryDelaySeconds(1, code)).toBe(300);
    expect(retryDelaySeconds(3, code)).toBe(900);
  });

  it('retries a number collision after a minute: Maximo answered, nothing is in flight', () => {
    expect(retryDelaySeconds(1, 'NUMBER_COLLISION')).toBe(60);
  });

  it('shares its settling time with "Send now", which may not go sooner', () => {
    expect(UNSETTLED_MIN_DELAY_SECONDS).toBe(MX_SETTLE_SECONDS);
  });
});
