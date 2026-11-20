import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkOrderIntent } from '@/lib/maximo/types';

const readFabricStatuses = vi.fn();
vi.mock('./fabric', () => ({ readFabricStatuses: (...a: unknown[]) => readFabricStatuses(...a), resolveFabricAsset: vi.fn() }));

import { liveGateway } from './gateway.live';

describe('live gateway placeholder', () => {
  beforeEach(() => readFabricStatuses.mockReset());

  it('find, create and update are held as GATEWAY_NOT_CONFIGURED', async () => {
    const gw = liveGateway();
    const ref = { wonum: 'W', siteid: 'GBE' };
    const intent = {} as WorkOrderIntent;
    await expect(gw.findWorkOrder('J', ['GBE'])).rejects.toMatchObject({ code: 'GATEWAY_NOT_CONFIGURED' });
    await expect(gw.createWorkOrder(intent)).rejects.toMatchObject({ code: 'GATEWAY_NOT_CONFIGURED' });
    await expect(gw.updateWorkOrder(ref, intent)).rejects.toMatchObject({ code: 'GATEWAY_NOT_CONFIGURED' });
  });

  it('readStatuses delegates to Fabric', async () => {
    const out = [{ wonum: 'W', siteid: 'GBE', status: 'APPR', statusAt: null }];
    readFabricStatuses.mockResolvedValue(out);
    const refs = [{ wonum: 'W', siteid: 'GBE' }];
    expect(await liveGateway().readStatuses(refs)).toBe(out);
    expect(readFabricStatuses).toHaveBeenCalledWith(refs);
  });
});
