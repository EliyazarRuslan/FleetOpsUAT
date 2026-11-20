// Placeholder for milestone M2: the real Maximo write path is not built yet.
// Status reads already work, straight from Fabric.
import { HeldError } from '@/lib/maximo/errors';
import type { MaximoGateway } from './gateway';
import { readFabricStatuses } from './fabric';

function notConfigured(): never {
  throw new HeldError('GATEWAY_NOT_CONFIGURED');
}

export function liveGateway(): MaximoGateway {
  return {
    mode: 'live',
    findWorkOrder: async () => notConfigured(),
    createWorkOrder: async () => notConfigured(),
    updateWorkOrder: async () => notConfigured(),
    readStatuses: (refs) => readFabricStatuses(refs),
  };
}
