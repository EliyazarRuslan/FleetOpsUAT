import { describe, expect, it } from 'vitest';
import { fleetColumnsFor } from './fleetListingColumns';

const rows = [{ id: '1', vehicleNumber: 'SBA1A', backupCce: 'BOB', salesman: 'TOM' }];

describe('fleetColumnsFor', () => {
  it('shows the customer and salesperson on CCE fleet listing', () => {
    expect(fleetColumnsFor('cce', rows).map((c) => c.key)).toEqual(['vehicle', 'customer', 'model', 'cce', 'backup', 'salesperson', 'servicing', 'dispatch']);
  });
  it('drops Customer and Salesperson on IDLE (every row is IDLE)', () => {
    expect(fleetColumnsFor('idle', rows).map((c) => c.key)).toEqual(['vehicle', 'model', 'cce', 'backup', 'servicing', 'dispatch']);
  });
  it('still hides people columns that are empty on this page', () => {
    expect(fleetColumnsFor('cce', [{ id: '1', backupCce: '#N/A', salesman: '' }]).map((c) => c.key)).not.toContain('backup');
  });
});
