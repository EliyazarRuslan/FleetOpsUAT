// The port through which the work-order sync talks to Maximo (spec 2026-11-20).
import type { MaximoAsset, WorkOrderIntent, WorkOrderRef, WorkOrderStatus } from '@/lib/maximo/types';
import { resolveFabricAsset } from './fabric';
import { maximoSiteIds } from './config';
import { createMockGateway, mockResolveAsset, type MockGateway } from './gateway.mock';
import { liveGateway } from './gateway.live';

export interface MaximoGateway {
  readonly mode: 'mock' | 'live';
  findWorkOrder(externalRefId: string, siteIds: readonly string[]): Promise<WorkOrderRef | null>;
  createWorkOrder(intent: WorkOrderIntent): Promise<WorkOrderRef>;
  updateWorkOrder(ref: WorkOrderRef, intent: WorkOrderIntent): Promise<void>;
  readStatuses(refs: readonly WorkOrderRef[]): Promise<WorkOrderStatus[]>;
}

export type AssetResolver = (plate: string) => Promise<MaximoAsset>;

export interface MaximoPorts {
  gateway: MaximoGateway;
  resolveAsset: AssetResolver;
}

let sharedMock: MockGateway | undefined;

export function maximoPorts(mode: 'mock' | 'live'): MaximoPorts {
  if (mode === 'mock') {
    sharedMock ??= createMockGateway();
    return { gateway: sharedMock, resolveAsset: mockResolveAsset(maximoSiteIds()) };
  }
  return { gateway: liveGateway(), resolveAsset: (plate) => resolveFabricAsset(plate) };
}
