import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  mode: vi.fn(),
  getPool: vi.fn(),
  getReadPool: vi.fn(),
  hasSchema: vi.fn(),
  listOpen: vi.fn(),
  saveStatuses: vi.fn(),
  readStatuses: vi.fn(),
  ports: vi.fn(),
  writeState: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getPool: m.getPool, getReadPool: m.getReadPool, sql: {} }));
vi.mock('./config', () => ({ maximoSyncMode: m.mode }));
vi.mock('./schema', () => ({ hasMaximoSyncSchema: m.hasSchema }));
vi.mock('./store', () => ({ listOpenWorkOrders: m.listOpen, saveStatuses: m.saveStatuses }));
vi.mock('./gateway', () => ({ maximoPorts: m.ports }));
vi.mock('./syncState', () => ({
  SYNC_SOURCE: { sync: 'maximo-wo-sync', status: 'maximo-wo-status', reconcile: 'maximo-reconcile' },
  writeMaximoSyncState: m.writeState,
}));

import { runMaximoStatusPoll } from './statusPoll';

const refs = [{ wonum: 'W1', siteid: 'GBE' }, { wonum: 'W2', siteid: 'GBE' }];

beforeEach(() => {
  vi.resetAllMocks();
  m.mode.mockReturnValue('live');
  m.getReadPool.mockResolvedValue({ request: () => ({}) });
  m.hasSchema.mockResolvedValue(true);
  m.ports.mockReturnValue({ gateway: { readStatuses: m.readStatuses } });
  m.listOpen.mockResolvedValue(refs);
  m.readStatuses.mockResolvedValue([]);
  m.saveStatuses.mockResolvedValue(0);
  m.writeState.mockResolvedValue(undefined);
});

describe('runMaximoStatusPoll', () => {
  it('off: returns before any pool or store call', async () => {
    m.mode.mockReturnValue('off');
    expect(await runMaximoStatusPoll()).toEqual({ skipped: 'off', read: 0, changed: 0 });
    for (const f of [m.getPool, m.getReadPool, m.hasSchema, m.listOpen, m.readStatuses, m.saveStatuses, m.writeState, m.ports]) {
      expect(f).not.toHaveBeenCalled();
    }
  });

  it('tables missing: no read, no state write', async () => {
    m.hasSchema.mockResolvedValue(false);
    expect(await runMaximoStatusPoll()).toEqual({ skipped: 'no-schema', read: 0, changed: 0 });
    expect(m.listOpen).not.toHaveBeenCalled();
    expect(m.writeState).not.toHaveBeenCalled();
  });

  it('reads statuses for open work orders and saves them', async () => {
    const list = [{ wonum: 'W1', siteid: 'GBE', status: 'APPR', statusAt: null }];
    m.readStatuses.mockResolvedValue(list);
    m.saveStatuses.mockResolvedValue(1);
    const r = await runMaximoStatusPoll();
    expect(m.ports).toHaveBeenCalledWith('live');
    expect(m.listOpen).toHaveBeenCalledWith(1000, 'live');
    expect(m.readStatuses).toHaveBeenCalledWith(refs);
    expect(m.saveStatuses).toHaveBeenCalledWith(list);
    expect(r).toEqual({ skipped: null, read: 1, changed: 1 });
    expect(m.writeState).toHaveBeenCalledWith('maximo-wo-status', expect.objectContaining({ status: 'OK', count: 1 }));
  });

  it('uses the mock gateway in mock mode', async () => {
    m.mode.mockReturnValue('mock');
    await runMaximoStatusPoll();
    expect(m.ports).toHaveBeenCalledWith('mock');
    expect(m.listOpen).toHaveBeenCalledWith(1000, 'mock');
  });

  it('no open work orders: no gateway call, OK with count 0', async () => {
    m.listOpen.mockResolvedValue([]);
    const r = await runMaximoStatusPoll();
    expect(m.readStatuses).not.toHaveBeenCalled();
    expect(r).toEqual({ skipped: null, read: 0, changed: 0 });
    expect(m.writeState).toHaveBeenCalledWith('maximo-wo-status', expect.objectContaining({ status: 'OK', count: 0 }));
  });

  it('never throws: a failing reader logs and writes ERROR', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    m.readStatuses.mockRejectedValue(new Error('fabric down'));
    const r = await runMaximoStatusPoll();
    expect(r).toEqual({ skipped: null, read: 0, changed: 0 });
    expect(err).toHaveBeenCalledWith(expect.stringContaining('[maximo]'), expect.anything());
    expect(m.writeState).toHaveBeenCalledWith('maximo-wo-status', expect.objectContaining({ status: 'ERROR' }));
    err.mockRestore();
  });
});
