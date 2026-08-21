import { describe, expect, it } from 'vitest';
import { sanitizeVehicleFolder, sharePointFolderSegments } from './store';

describe('sharePointFolderSegments', () => {
  it('creates a plate folder from the vehicle number', () => {
    expect(sanitizeVehicleFolder('GBM6834D')).toBe('GBM6834D');
    expect(sharePointFolderSegments('GBM6834D', 'mobile-photos')).toEqual([
      'FleetOps',
      'GBM6834D',
      'mobile-photos',
    ]);
  });

  it('falls back to _unlinked when the plate is missing', () => {
    expect(sanitizeVehicleFolder(null)).toBe('_unlinked');
    expect(sanitizeVehicleFolder('  ')).toBe('_unlinked');
    expect(sharePointFolderSegments('', 'detailing')).toEqual([
      'FleetOps',
      '_unlinked',
      'detailing',
    ]);
  });

  it('strips characters that are not valid in a SharePoint folder name', () => {
    expect(sanitizeVehicleFolder('gbm-6834 d')).toBe('GBM-6834D');
  });
});
