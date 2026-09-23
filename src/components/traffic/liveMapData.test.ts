import { describe, expect, it } from 'vitest';
import { buildFleetMarkers, dedupeAndSortBands, STALE_AFTER_MS } from './liveMapData';
import type { FleetLive, SpeedBand } from './useTrafficFeeds';

function band(overrides: Partial<SpeedBand>): SpeedBand {
  return {
    roadName: 'Orchard Rd',
    band: 4,
    startLat: 1.1,
    startLon: 103.1,
    endLat: 1.2,
    endLon: 103.2,
    ...overrides,
  };
}

describe('dedupeAndSortBands', () => {
  it('drops duplicate segments sharing the same road + coordinates', () => {
    const bands = [band({ band: 3 }), band({ band: 3 })];
    expect(dedupeAndSortBands(bands)).toHaveLength(1);
  });

  it('keeps segments that differ in coordinates even with the same road name', () => {
    const bands = [band({ band: 2 }), band({ band: 2, endLat: 1.9 })];
    expect(dedupeAndSortBands(bands)).toHaveLength(2);
  });

  it('sorts by band descending so congested links draw last (on top)', () => {
    const bands = [band({ roadName: 'A', band: 2 }), band({ roadName: 'B', band: 7 }), band({ roadName: 'C', band: 4 })];
    expect(dedupeAndSortBands(bands).map((b) => b.roadName)).toEqual(['B', 'C', 'A']);
  });
});

describe('buildFleetMarkers', () => {
  function fleet(overrides: Partial<FleetLive>): FleetLive {
    return {
      userName: 'driver1',
      vehicle: 'SGX1234A',
      vehicleModel: 'Hiace',
      jobNumber: 'DET-1001',
      lat: 1.3,
      lon: 103.8,
      accuracy: 10,
      at: new Date().toISOString(),
      ...overrides,
    };
  }

  it('shapes a fresh ping as not stale', () => {
    const now = Date.now();
    const [marker] = buildFleetMarkers([fleet({ at: new Date(now).toISOString() })], now);
    expect(marker.stale).toBe(false);
    expect(marker.ageMin).toBe(0);
  });

  it('flags a ping older than STALE_AFTER_MS as stale', () => {
    const now = Date.now();
    const staleAt = new Date(now - STALE_AFTER_MS - 60_000).toISOString();
    const [marker] = buildFleetMarkers([fleet({ at: staleAt })], now);
    expect(marker.stale).toBe(true);
    expect(marker.ageMin).toBeGreaterThan(10);
  });

  it('carries through position, identity, and job fields', () => {
    const now = Date.now();
    const [marker] = buildFleetMarkers([
      fleet({
        userName: 'driver2',
        vehicle: null,
        vehicleModel: null,
        jobNumber: null,
        lat: 1.4,
        lon: 103.9,
        at: new Date(now).toISOString(),
      }),
    ], now);
    expect(marker.position).toEqual([1.4, 103.9]);
    expect(marker.userName).toBe('driver2');
    expect(marker.vehicle).toBeNull();
    expect(marker.vehicleModel).toBeNull();
    expect(marker.jobNumber).toBeNull();
  });

  it('surfaces the human-readable job number and vehicle model', () => {
    const now = Date.now();
    const [marker] = buildFleetMarkers(
      [fleet({ jobNumber: 'DET-2048', vehicleModel: 'NV200', vehicle: 'SNG4523D' })],
      now,
    );
    expect(marker.jobNumber).toBe('DET-2048');
    expect(marker.vehicleModel).toBe('NV200');
    expect(marker.vehicle).toBe('SNG4523D');
  });

  it('disambiguates keys for entries sharing userName and timestamp via index', () => {
    const now = Date.now();
    const at = new Date(now).toISOString();
    const markers = buildFleetMarkers([fleet({ userName: 'driver1', at }), fleet({ userName: 'driver1', at })], now);
    expect(new Set(markers.map((m) => m.key)).size).toBe(2);
  });
});
