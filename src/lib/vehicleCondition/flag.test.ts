import { afterEach, describe, expect, it, vi } from 'vitest';
import { conditionEnabled } from './flag';

describe('conditionEnabled (server)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('defaults off', () => {
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', '');
    expect(conditionEnabled()).toBe(false);
  });

  it.each(['1', 'true', 'TRUE', 'yes', 'on'])('turns on for %s', (v) => {
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', v);
    expect(conditionEnabled()).toBe(true);
  });

  it('ignores the client-only variable on the server', () => {
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', '');
    vi.stubEnv('NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED', 'true');
    expect(conditionEnabled()).toBe(false);
  });
});
