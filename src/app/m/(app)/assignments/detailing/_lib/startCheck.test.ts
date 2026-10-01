import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/mobile/client', () => ({ getMobileToken: () => null }));
vi.mock('./uploadDetailingPhotos', () => ({ uploadReadingPhoto: vi.fn() }));

import { startPayload } from './startCheck';
import type { DashboardCheck } from '../_components/mileage/DashboardCheckSheet';

const check: DashboardCheck = {
  reading: { odometer: 81204, energy: 'FUEL', fuelEighths: 4, batteryPct: null, photoTakenAt: null, clientReadingId: 'rd_1' },
  photo: { file: new File([], 'd.jpg'), previewUrl: 'blob:x', kind: 'image' },
};

describe('startPayload', () => {
  it('is empty without a check (recovery lane)', () => {
    expect(startPayload()).toEqual({});
  });

  it('customer vehicle: mileage + reading, role USER', () => {
    expect(startPayload(check)).toEqual({ currentMileage: 81204, reading: check.reading, readingRole: 'USER' });
  });

  it('replacement: reading with role REPLACEMENT and NO job mileage', () => {
    const body = startPayload(check, 'REPLACEMENT');
    expect(body).toEqual({ reading: check.reading, readingRole: 'REPLACEMENT' });
    expect(body.currentMileage).toBeUndefined();
  });
});
