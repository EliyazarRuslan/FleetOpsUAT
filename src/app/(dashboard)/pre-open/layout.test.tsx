import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  flag: vi.fn(), schema: vi.fn(), readPool: vi.fn(), connection: vi.fn(),
  notFound: vi.fn(() => { throw new Error('NEXT_NOT_FOUND'); }),
}));
vi.mock('@/lib/db', () => ({ getReadPool: m.readPool, getPool: vi.fn(), sql: {} }));
vi.mock('@/lib/preopen/flag', () => ({ preopenQcEnabled: m.flag }));
vi.mock('@/server/preopen/schema', () => ({ hasPreopenQcSchema: m.schema }));
vi.mock('next/navigation', () => ({ notFound: m.notFound }));
vi.mock('next/server', () => ({ connection: m.connection }));

import PreopenLayout from './layout';

const render = () => PreopenLayout({ children: 'page' });

beforeEach(() => {
  vi.clearAllMocks();
  m.flag.mockReturnValue(true);
  m.schema.mockResolvedValue(true);
  m.readPool.mockResolvedValue({ tag: 'read' });
  m.connection.mockResolvedValue(undefined);
});

describe('pre-open layout (HARD RULE 4)', () => {
  it('flag off: 404 before any request-time API, pool or schema probe', async () => {
    m.flag.mockReturnValue(false);
    await expect(render()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(m.connection).not.toHaveBeenCalled();
    expect(m.readPool).not.toHaveBeenCalled();
    expect(m.schema).not.toHaveBeenCalled();
  });

  it('flag on but schema absent: 404 (the page does not exist yet)', async () => {
    m.schema.mockResolvedValue(false);
    await expect(render()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(m.connection).toHaveBeenCalled();
    expect(m.schema).toHaveBeenCalledWith({ tag: 'read' });
  });

  it('flag on and schema present: renders the page inside a Suspense boundary', async () => {
    const out = await render();
    expect(m.notFound).not.toHaveBeenCalled();
    expect(out.props.children).toBe('page');
  });
});
