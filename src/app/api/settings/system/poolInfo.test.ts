import { afterEach, describe, expect, it, vi } from 'vitest';
import { poolInfo } from './poolInfo';

describe('poolInfo', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('never exposes the DB host or the DB username', () => {
    vi.stubEnv('PLATFORM_SERVER', '10.0.0.5');
    vi.stubEnv('PLATFORM_USER', 'ReadUser');
    vi.stubEnv('PLATFORM_DATABASE', 'GBCR_Platform');
    const info = poolInfo('PLATFORM');
    expect(info).not.toHaveProperty('server');
    expect(info).not.toHaveProperty('user');
    expect(JSON.stringify(info)).not.toContain('10.0.0.5');
    expect(JSON.stringify(info)).not.toContain('ReadUser');
  });

  it('keeps the database name and encryption flag', () => {
    vi.stubEnv('DB_DATABASE', 'GBCR_Platform');
    vi.stubEnv('DB_ENCRYPT', 'false');
    expect(poolInfo('DB')).toEqual({ database: 'GBCR_Platform', encrypt: false });
  });

  it('defaults encryption to on', () => {
    vi.stubEnv('DB_ENCRYPT', '');
    expect(poolInfo('DB').encrypt).toBe(true);
  });
});
