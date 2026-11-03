import { describe, expect, it } from 'vitest';
import { readyReturnToast } from './readyReturnToast';

const payload = { detailingJobId: 'dj 1', vehicleNumber: 'SGP1234A', vendorName: 'ABC Motor' };

describe('readyReturnToast', () => {
  it.each([['traffic_controller'], ['super_admin']])('%s sees it with a link to the job', (role) => {
    expect(readyReturnToast(payload, ['cce', role])).toEqual({
      message: 'SGP1234A ready for collection at ABC Motor',
      action: { label: 'View', href: '/command-center?job=dj%201' },
    });
  });
  it.each([['cce'], ['ccr'], ['manager']])('%s does not', (role) => {
    expect(readyReturnToast(payload, [role])).toBeNull();
  });
  it('tolerates a sparse payload', () => {
    expect(readyReturnToast({ vehicleNumber: null, vendorName: '', detailingJobId: null }, ['traffic_controller'])).toEqual({
      message: 'A vehicle ready for collection',
      action: { label: 'View', href: '/command-center' },
    });
    expect(readyReturnToast(null, ['traffic_controller'])?.message).toBe('A vehicle ready for collection');
  });
});
