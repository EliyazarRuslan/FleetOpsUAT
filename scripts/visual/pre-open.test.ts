import { afterEach, expect, it, vi } from 'vitest';
import PreopenLayout from '@/app/(dashboard)/pre-open/layout';
import { preopenSurfaceOn } from '@/server/preopen/surface';

vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('next/navigation', () => ({ notFound: () => { throw Error('not found'); } }));
vi.mock('@/server/preopen/surface', () => ({ preopenSurfaceOn: vi.fn(async () => false) }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it('only skips the schema probe in the flagged development fixture', async () => {
  vi.stubEnv('PREOPEN_QC_ENABLED', '1');
  vi.stubEnv('FLEETOPS_VISUAL_FIXTURES', '1');
  vi.stubEnv('NODE_ENV', 'development');
  await expect(PreopenLayout({ children: null })).resolves.toBeDefined();
  expect(preopenSurfaceOn).not.toHaveBeenCalled();
  vi.stubEnv('NODE_ENV', 'production');
  await expect(PreopenLayout({ children: null })).rejects.toThrow('not found');
  expect(preopenSurfaceOn).toHaveBeenCalledOnce();
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('FLEETOPS_VISUAL_FIXTURES', '');
  await expect(PreopenLayout({ children: null })).rejects.toThrow('not found');
  expect(preopenSurfaceOn).toHaveBeenCalledTimes(2);
});
