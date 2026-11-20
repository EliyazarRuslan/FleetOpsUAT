import { afterEach, describe, expect, it, vi } from 'vitest';
import { jobMarkingEnabled, jobMarkingEnabledInBrowserBundle } from './flag';

describe('jobMarkingEnabled (server)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is off when neither flag is set', () => {
    vi.stubEnv('JOB_MARKING_ENABLED', '');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', '');
    expect(jobMarkingEnabled()).toBe(false);
  });

  it('is off when only job marking is on', () => {
    vi.stubEnv('JOB_MARKING_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', '');
    expect(jobMarkingEnabled()).toBe(false);
  });

  it('is off when only vehicle condition is on', () => {
    vi.stubEnv('JOB_MARKING_ENABLED', '');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(jobMarkingEnabled()).toBe(false);
  });

  it('is on only when both flags are on', () => {
    vi.stubEnv('JOB_MARKING_ENABLED', 'on');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', '1');
    expect(jobMarkingEnabled()).toBe(true);
  });

  it('ignores the client-only variable on the server', () => {
    vi.stubEnv('JOB_MARKING_ENABLED', '');
    vi.stubEnv('NEXT_PUBLIC_JOB_MARKING_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(jobMarkingEnabled()).toBe(false);
  });
});

describe('jobMarkingEnabledInBrowserBundle (client components)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('reads the public flags only, with no window branch — the same answer on the server render and in the browser', () => {
    vi.stubEnv('JOB_MARKING_ENABLED', 'true');
    vi.stubEnv('VEHICLE_CONDITION_ENABLED', 'true');
    expect(jobMarkingEnabledInBrowserBundle()).toBe(false);
    vi.stubEnv('NEXT_PUBLIC_JOB_MARKING_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED', '1');
    expect(jobMarkingEnabledInBrowserBundle()).toBe(true);
  });

  it('is off unless vehicle condition is on as well', () => {
    vi.stubEnv('NEXT_PUBLIC_JOB_MARKING_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_VEHICLE_CONDITION_ENABLED', '');
    expect(jobMarkingEnabledInBrowserBundle()).toBe(false);
  });
});
