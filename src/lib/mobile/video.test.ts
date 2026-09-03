import { describe, expect, it } from 'vitest';
import { validateVideoPick } from './video';

describe('validateVideoPick', () => {
  it('accepts a clip within all caps', () => {
    expect(validateVideoPick({ sizeBytes: 40 * 1024 * 1024, durationSec: 45, existingVideos: 0 })).toBeNull();
  });
  it('accepts when duration is unknown but size is fine', () => {
    expect(validateVideoPick({ sizeBytes: 1024, durationSec: null, existingVideos: 2 })).toBeNull();
  });
  it('rejects the fourth video', () => {
    expect(validateVideoPick({ sizeBytes: 1024, durationSec: 5, existingVideos: 3 })).toMatch(/Up to 3 videos/);
  });
  it('rejects oversize clips with the size in the message', () => {
    expect(validateVideoPick({ sizeBytes: 150 * 1024 * 1024, durationSec: 30, existingVideos: 0 })).toMatch(/150MB — limit is 100MB/);
  });
  it('rejects clips over 60 seconds', () => {
    expect(validateVideoPick({ sizeBytes: 1024, durationSec: 61.2, existingVideos: 0 })).toMatch(/61s — limit is 60s/);
  });
});
