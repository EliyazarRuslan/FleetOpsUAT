import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HeldError, TransientError } from '@/lib/maximo/errors';

type Call = { text: string; params: Record<string, unknown> };
const calls: Call[] = [];
let responder: (call: Call) => unknown[] | Promise<unknown[]> = () => [];
let poolError: Error | null = null;

vi.mock('@/lib/maxdb', () => ({
  getMaxPool: async () => {
    if (poolError) throw poolError;
    return {
      request: () => {
        const params: Record<string, unknown> = {};
        const req = {
          input: (name: string, ...rest: unknown[]) => {
            params[name] = rest[rest.length - 1];
            return req;
          },
          query: async (text: string) => {
            const call = { text, params };
            calls.push(call);
            return { recordset: await responder(call) };
          },
        };
        return req;
      },
    };
  },
}));

import { readFabricStatuses, resolveFabricAsset } from './fabric';

const asset = (assetnum: string) => ({ assetnum, siteid: 'GBE', agreement: 'AG1', customer: 'C1' });

beforeEach(() => {
  calls.length = 0;
  responder = () => [];
  poolError = null;
});

describe('resolveFabricAsset', () => {
  it('binds the normalised plate and one parameter per site, no site literal in SQL', async () => {
    responder = () => [asset('A1')];
    const result = await resolveFabricAsset('sba 1234-a', ['GBE', 'GBX']);
    expect(result).toEqual(asset('A1'));
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual({ s0: 'GBE', s1: 'GBX', plate: 'SBA1234A' });
    expect(calls[0].text).toContain('IN (@s0, @s1)');
    expect(calls[0].text).not.toMatch(/GBE|GBX|SBA1234A/);
  });

  it('holds ASSET_NOT_FOUND on zero rows', async () => {
    await expect(resolveFabricAsset('SBA1234A', ['GBE'])).rejects.toMatchObject({ code: 'ASSET_NOT_FOUND' });
  });

  it('holds ASSET_AMBIGUOUS naming both assets', async () => {
    responder = () => [asset('A1'), asset('A2')];
    const err = await resolveFabricAsset('SBA1234A', ['GBE']).catch((e) => e);
    expect(err).toBeInstanceOf(HeldError);
    expect(err.code).toBe('ASSET_AMBIGUOUS');
    expect(err.message).toContain('A1');
    expect(err.message).toContain('A2');
  });

  it('turns a pool failure into TransientError and logs it', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    poolError = new Error('down');
    await expect(resolveFabricAsset('SBA1234A', ['GBE'])).rejects.toBeInstanceOf(TransientError);
    expect(spy).toHaveBeenCalledWith(expect.stringMatching(/^\[maximo\]/), poolError);
    spy.mockRestore();
  });

  it('turns a query failure into TransientError and logs it', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    responder = () => {
      throw new Error('timeout');
    };
    await expect(resolveFabricAsset('SBA1234A', ['GBE'])).rejects.toBeInstanceOf(TransientError);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('holds PLATE_MISSING on a blank plate with no pool call', async () => {
    for (const plate of ['', '  ', null as unknown as string]) {
      await expect(resolveFabricAsset(plate, ['GBE'])).rejects.toMatchObject({ code: 'PLATE_MISSING' });
    }
    expect(calls).toHaveLength(0);
  });
});

describe('readFabricStatuses', () => {
  it('returns [] for no refs without touching the pool', async () => {
    poolError = new Error('should not be called');
    expect(await readFabricStatuses([])).toEqual([]);
  });

  it('reads statusdate as wall-clock text, never through a Date', async () => {
    responder = () => [
      { wonum: 'W1', siteid: 'GBE', status: 'APPR', statusdate: '2026-11-01T10:00:00' },
      { wonum: 'W2', siteid: 'GBE', status: 'WAPPR', statusdate: null },
    ];
    const out = await readFabricStatuses([
      { wonum: 'W1', siteid: 'GBE' },
      { wonum: 'W2', siteid: 'GBE' },
    ]);
    expect(out).toEqual([
      { wonum: 'W1', siteid: 'GBE', status: 'APPR', statusAt: '2026-11-01T10:00:00' },
      { wonum: 'W2', siteid: 'GBE', status: 'WAPPR', statusAt: null },
    ]);
    expect(calls[0].text).toContain('CONVERT(VARCHAR(19), w.statusdate, 126) AS statusdate');
    expect(calls[0].params).toEqual({ site: 'GBE', w0: 'W1', w1: 'W2' });
  });

  it('drops a statusdate that is not full wall-clock text', async () => {
    responder = () => [
      { wonum: 'W1', siteid: 'GBE', status: 'APPR', statusdate: new Date('2026-11-01T10:00:00Z') },
      { wonum: 'W2', siteid: 'GBE', status: 'APPR', statusdate: '01/11/2026' },
    ];
    const out = await readFabricStatuses([{ wonum: 'W1', siteid: 'GBE' }, { wonum: 'W2', siteid: 'GBE' }]);
    expect(out.map((o) => o.statusAt)).toEqual([null, null]);
  });

  it('chunks 450 refs over two sites into three queries of at most 200', async () => {
    const refs = [
      ...Array.from({ length: 250 }, (_, i) => ({ wonum: `A${i}`, siteid: 'S1' })),
      ...Array.from({ length: 200 }, (_, i) => ({ wonum: `B${i}`, siteid: 'S2' })),
    ];
    await readFabricStatuses(refs);
    expect(calls).toHaveLength(3);
    const sizes = calls.map((c) => Object.keys(c.params).filter((k) => k.startsWith('w')).length);
    expect(sizes).toEqual([200, 50, 200]);
    expect(calls.map((c) => c.params.site)).toEqual(['S1', 'S1', 'S2']);
  });

  it('turns a failure into TransientError and logs it', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    poolError = new Error('down');
    await expect(readFabricStatuses([{ wonum: 'W', siteid: 'GBE' }])).rejects.toBeInstanceOf(TransientError);
    expect(spy).toHaveBeenCalledWith(expect.stringMatching(/^\[maximo\]/), poolError);
    spy.mockRestore();
  });
});
