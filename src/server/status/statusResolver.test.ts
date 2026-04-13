import { describe, expect, it } from 'vitest';
import { resolveVehicleStatus } from './statusResolver';

describe('resolveVehicleStatus', () => {
  it('prefers breakdown and active replacement state over manual status labels', () => {
    const result = resolveVehicleStatus({
      vehicle: { id: 'veh_1' },
      activeBreakdown: { id: 'bd_1', status: 'OPEN' },
      activeAssignment: { id: 'ra_1', status: 'ACTIVE' },
      manualStatus: 'AVAILABLE',
    });

    expect(result.code).toBe('BREAKDOWN');
  });
});
