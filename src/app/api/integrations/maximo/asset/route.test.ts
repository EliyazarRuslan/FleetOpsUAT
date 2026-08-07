import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  recordInbound: vi.fn(),
  markProcessed: vi.fn(),
  markError: vi.fn(),
}));

vi.mock('@/server/integrations/maximo/messages', () => ({
  recordInbound: m.recordInbound,
  markProcessed: m.markProcessed,
  markError: m.markError,
}));

import { POST } from './route';

const SECRET = 'test-secret-value';

function postReq(body: unknown, key?: string) {
  return new NextRequest('http://localhost/api/integrations/maximo/asset', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(key !== undefined ? { 'x-integration-key': key } : {}),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const validAsset = {
  assetnum: 'SBA1234X',
  siteid: 'GBE',
  status: 'OPERATING',
  description: 'Test vehicle',
  meamsgid: 'MSG-001',
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.MAXIMO_WEBHOOK_SECRET = SECRET;
  m.recordInbound.mockResolvedValue({ duplicate: false, id: 42 });
  m.markProcessed.mockResolvedValue(undefined);
  m.markError.mockResolvedValue(undefined);
});

afterEach(() => {
  delete process.env.MAXIMO_WEBHOOK_SECRET;
});

describe('POST /api/integrations/maximo/asset', () => {
  it('returns 503 when the integration secret is not configured', async () => {
    delete process.env.MAXIMO_WEBHOOK_SECRET;
    const res = await POST(postReq(validAsset, SECRET));
    expect(res.status).toBe(503);
    expect(m.recordInbound).not.toHaveBeenCalled();
  });

  it('returns 401 on wrong key', async () => {
    const res = await POST(postReq(validAsset, 'wrong-key'));
    expect(res.status).toBe(401);
    expect(m.recordInbound).not.toHaveBeenCalled();
  });

  it('returns 401 when key header is missing', async () => {
    const res = await POST(postReq(validAsset));
    expect(res.status).toBe(401);
  });

  it('returns 400 on invalid JSON', async () => {
    const res = await POST(postReq('{not-json', SECRET));
    expect(res.status).toBe(400);
  });

  it('returns 400 when required fields are missing', async () => {
    const res = await POST(postReq({ siteid: 'GBE' }, SECRET));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
  });

  it('stores a valid flat payload and marks it processed', async () => {
    const res = await POST(postReq(validAsset, SECRET));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toEqual({ messageId: 42, assetnum: 'SBA1234X' });
    expect(m.recordInbound).toHaveBeenCalledWith(
      expect.objectContaining({
        iface: 'GB_MX_FO_ASSET',
        externalMsgId: 'MSG-001',
        correlationId: 'SBA1234X',
      }),
    );
    expect(m.markProcessed).toHaveBeenCalledWith(42);
  });

  it('unwraps a Maximo object-structure envelope', async () => {
    const res = await POST(postReq({ GB_MX_FO_ASSET: validAsset }, SECRET));
    expect(res.status).toBe(200);
    expect(m.recordInbound).toHaveBeenCalledWith(
      expect.objectContaining({ correlationId: 'SBA1234X' }),
    );
  });

  it('acknowledges duplicate meamsgid redeliveries without reprocessing', async () => {
    m.recordInbound.mockResolvedValue({ duplicate: true, id: null });
    const res = await POST(postReq(validAsset, SECRET));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toEqual({ duplicate: true });
    expect(m.markProcessed).not.toHaveBeenCalled();
  });

  it('returns 500 and logs when storage fails', async () => {
    m.recordInbound.mockRejectedValue(new Error('db down'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await POST(postReq(validAsset, SECRET));
    expect(res.status).toBe(500);
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
