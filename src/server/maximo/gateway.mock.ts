// In-memory Maximo for MAXIMO_SYNC_MODE=mock and tests. Nothing here leaves the process.
import { randomBytes } from 'node:crypto';
import { HeldError, RejectedError } from '@/lib/maximo/errors';
import { MOCK_WONUM_PREFIX, type MaximoAsset, type WorkOrderIntent, type WorkOrderRef, type WorkOrderStatus } from '@/lib/maximo/types';
import { normalizeVehiclePlate } from '@/lib/vehiclePlate';
import type { AssetResolver, MaximoGateway } from './gateway';

type Op = 'find' | 'create' | 'update' | 'read';
type StoredWorkOrder = { ref: WorkOrderRef; intent: WorkOrderIntent; status: string };

export interface MockGateway extends MaximoGateway {
  /** Test hook: the next call of that operation rejects once with this error. */
  failNext(op: Op, error: Error): void;
  /** Stored work orders keyed by externalRefId. */
  workOrders(): ReadonlyMap<string, StoredWorkOrder>;
}

const INITIAL_STATUS = 'WAPPR';

export function createMockGateway(): MockGateway {
  const store = new Map<string, StoredWorkOrder>();
  const failures = new Map<Op, Error>();

  const checkFailure = (op: Op) => {
    const error = failures.get(op);
    if (error) {
      failures.delete(op);
      throw error;
    }
  };

  const statusOf = (ref: WorkOrderRef): string => {
    for (const entry of store.values()) {
      if (entry.ref.wonum === ref.wonum && entry.ref.siteid === ref.siteid) return entry.status;
    }
    return INITIAL_STATUS;
  };

  return {
    mode: 'mock',
    failNext: (op, error) => {
      failures.set(op, error);
    },
    workOrders: () => store,
    async findWorkOrder(externalRefId) {
      checkFailure('find');
      return store.get(externalRefId)?.ref ?? null;
    },
    async createWorkOrder(intent) {
      checkFailure('create');
      if (store.has(intent.externalRefId)) throw new RejectedError('Mock: a work order already exists for this job');
      const ref: WorkOrderRef = {
        wonum: `${MOCK_WONUM_PREFIX}${randomBytes(4).toString('hex').toUpperCase()}`,
        siteid: intent.siteid,
      };
      store.set(intent.externalRefId, { ref, intent, status: INITIAL_STATUS });
      return ref;
    },
    async updateWorkOrder(ref, intent) {
      checkFailure('update');
      const existing = store.get(intent.externalRefId);
      store.set(intent.externalRefId, { ref, intent, status: existing?.status ?? INITIAL_STATUS });
    },
    async readStatuses(refs): Promise<WorkOrderStatus[]> {
      checkFailure('read');
      return refs.map((ref) => ({ ...ref, status: statusOf(ref), statusAt: null }));
    },
  };
}

export function mockResolveAsset(siteIds: readonly string[]): AssetResolver {
  return async (plate: string): Promise<MaximoAsset> => {
    const normalized = typeof plate === 'string' ? normalizeVehiclePlate(plate) : '';
    if (!normalized) throw new HeldError('PLATE_MISSING');
    return { assetnum: `MOCK-ASSET-${normalized}`, siteid: siteIds[0], agreement: null, customer: null };
  };
}
