import { describe, expect, it } from 'vitest';
import { HeldError, RejectedError } from '@/lib/maximo/errors';
import type { WorkOrderIntent } from '@/lib/maximo/types';
import { createMockGateway, mockResolveAsset } from './gateway.mock';

const intent = (externalRefId: string): WorkOrderIntent => ({
  externalRefId,
  siteid: 'GBE',
  assetnum: 'A1',
  plate: 'SBA1234A',
  description: 'd',
  longDescription: 'l',
  worktype: 'CM',
  vendorCost: '10.00',
  total: '10.00',
  agreement: null,
  customer: null,
  mileageIn: null,
  vendorName: 'V',
});

describe('mock gateway', () => {
  it('create then find returns the same ref with a MOCK number', async () => {
    const gw = createMockGateway();
    const ref = await gw.createWorkOrder(intent('J1'));
    expect(ref.wonum).toMatch(/^MOCK-[0-9A-F]{8}$/);
    expect(ref.siteid).toBe('GBE');
    expect(await gw.findWorkOrder('J1', ['GBE'])).toEqual(ref);
    expect(await gw.findWorkOrder('J2', ['GBE'])).toBeNull();
  });

  it('two creates give different numbers', async () => {
    const gw = createMockGateway();
    const a = await gw.createWorkOrder(intent('J1'));
    const b = await gw.createWorkOrder(intent('J2'));
    expect(a.wonum).not.toBe(b.wonum);
  });

  it('a second create for the same job is rejected loudly and keeps the first work order', async () => {
    const gw = createMockGateway();
    const first = await gw.createWorkOrder(intent('J1'));
    const err = await gw.createWorkOrder(intent('J1')).catch((e) => e);
    expect(err).toBeInstanceOf(RejectedError);
    expect(err.message).toBe('Mock: a work order already exists for this job');
    expect(gw.workOrders().size).toBe(1);
    expect(await gw.findWorkOrder('J1', ['GBE'])).toEqual(first);
  });

  it('failNext rejects once then works', async () => {
    const gw = createMockGateway();
    const err = new Error('boom');
    gw.failNext('create', err);
    await expect(gw.createWorkOrder(intent('J1'))).rejects.toBe(err);
    await expect(gw.createWorkOrder(intent('J1'))).resolves.toBeDefined();
  });

  it('update of an unknown ref stores it and statuses read WAPPR', async () => {
    const gw = createMockGateway();
    const ref = { wonum: 'MOCK-00000000', siteid: 'GBE' };
    await gw.updateWorkOrder(ref, intent('J9'));
    expect(gw.workOrders().get('J9')?.ref).toEqual(ref);
    expect(await gw.readStatuses([ref])).toEqual([{ ...ref, status: 'WAPPR', statusAt: null }]);
    const unknown = { wonum: 'X', siteid: 'GBE' };
    expect(await gw.readStatuses([unknown])).toEqual([{ ...unknown, status: 'WAPPR', statusAt: null }]);
  });
});

describe('mockResolveAsset', () => {
  it('uses the normalised plate and first site', async () => {
    const asset = await mockResolveAsset(['GBE', 'X'])('sba 1234-a');
    expect(asset).toEqual({ assetnum: 'MOCK-ASSET-SBA1234A', siteid: 'GBE', agreement: null, customer: null });
  });

  it('holds on a missing plate', async () => {
    const resolve = mockResolveAsset(['GBE']);
    for (const plate of ['', '   ', null as unknown as string]) {
      await expect(resolve(plate)).rejects.toMatchObject({ code: 'PLATE_MISSING' });
    }
    await expect(resolve('')).rejects.toBeInstanceOf(HeldError);
  });
});
