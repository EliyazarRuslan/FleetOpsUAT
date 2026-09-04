import { describe, expect, it } from 'vitest';
import { mapDataGovTrafficImages } from './dataGovCameras';

describe('mapDataGovTrafficImages', () => {
  it('maps cameras from the first items[] snapshot', () => {
    expect(mapDataGovTrafficImages({
      items: [{
        cameras: [
          {
            camera_id: '2701',
            image: 'https://images.data.gov.sg/cam.jpg',
            location: { latitude: 1.45, longitude: 103.77 },
          },
        ],
      }],
    })).toEqual([{
      id: '2701',
      latitude: 1.45,
      longitude: 103.77,
      imageUrl: 'https://images.data.gov.sg/cam.jpg',
    }]);
  });

  it('drops cameras with non-numeric coordinates', () => {
    expect(mapDataGovTrafficImages({
      items: [{
        cameras: [
          { camera_id: '1', image: 'a', location: { latitude: 'x', longitude: 1 } },
          { camera_id: '2', image: 'b', location: { latitude: 1.3, longitude: 103.8 } },
        ],
      }],
    })).toEqual([{
      id: '2',
      latitude: 1.3,
      longitude: 103.8,
      imageUrl: 'b',
    }]);
  });

  it('returns [] for empty or malformed payloads', () => {
    expect(mapDataGovTrafficImages(null)).toEqual([]);
    expect(mapDataGovTrafficImages({})).toEqual([]);
    expect(mapDataGovTrafficImages({ items: [] })).toEqual([]);
  });
});
