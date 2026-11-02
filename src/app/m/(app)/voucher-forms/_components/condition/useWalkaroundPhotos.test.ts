/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { walkaroundPhotoId } from '@/lib/damageBilling/walkaround';
import type { QueuedItem } from '@/lib/offline/queue';
import { queuedWalkaroundShots, useWalkaroundPhotos } from './useWalkaroundPhotos';

vi.mock('@/lib/mobile/client', () => ({ getMobileToken: () => 'tok' }));
vi.mock('@/lib/offline/queue', () => ({ discardQueued: vi.fn() }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: vi.fn() }));

const COND = '3f2b8c1e-5d4a-4b7c-9e2f-1a2b3c4d5e6f';
const file = (name = 'a.jpg') => new File(['x'], name, { type: 'image/jpeg' });

beforeAll(() => {
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`);
  URL.revokeObjectURL = vi.fn();
});

function setup(over: Partial<Parameters<typeof useWalkaroundPhotos>[0]> = {}) {
  const upload = vi.fn(async (..._args: unknown[]): Promise<{ urls: string[]; queued: number; rejected: { photo: never; status: number }[] }> => ({ urls: ['/uploads/w.jpg'], queued: 0, rejected: [] }));
  const discard = vi.fn(async () => undefined);
  const hook = renderHook(() => useWalkaroundPhotos({ conditionId: COND, upload, discard, ...over }));
  return { hook, upload, discard };
}

describe('useWalkaroundPhotos', () => {
  it('starts from the server set and reports the missing angles in capture order', () => {
    const { hook } = setup({
      initial: [
        { id: 'w1', kind: 'WALKAROUND', angle: 'FRONT', url: '/uploads/f.jpg' },
        { id: 'm1', kind: 'MARK', angle: null, url: '/uploads/m.jpg' },
        { id: 'w2', kind: 'WALKAROUND', angle: 'ROOF', url: '/uploads/r.jpg' },
      ],
    });
    expect(hook.result.current.shots.FRONT).toMatchObject({ state: 'uploaded', previewUrl: '/uploads/f.jpg' });
    expect(hook.result.current.missing).toEqual(['REAR', 'LEFT', 'RIGHT', 'DASHBOARD', 'FUEL_GAUGE', 'INTERIOR', 'BOOT']);
  });

  it('uploads a shot as kind WALKAROUND + angle under the deterministic id, after dropping any queued older shot', async () => {
    const { hook, upload, discard } = setup();
    await act(() => hook.result.current.capture('BOOT', file()));
    const id = walkaroundPhotoId(COND, 'BOOT');
    expect(discard).toHaveBeenCalledWith(id);
    expect(upload).toHaveBeenCalledWith(
      [expect.objectContaining({ kind: 'image' })], 'tok',
      { category: 'vehicle-condition', conditionId: COND, kind: 'WALKAROUND', angle: 'BOOT' },
      { clientPhotoIds: [id] },
    );
    expect(discard.mock.invocationCallOrder[0]).toBeLessThan(upload.mock.invocationCallOrder[0]);
    expect(hook.result.current.shots.BOOT).toMatchObject({ clientPhotoId: id, state: 'uploaded' });
    expect(hook.result.current.missing).not.toContain('BOOT');
  });

  it('a retake keeps the same id; a queued shot counts as taken, a refused one does not', async () => {
    const { hook, upload } = setup();
    upload.mockResolvedValueOnce({ urls: [], queued: 1, rejected: [] });
    await act(() => hook.result.current.capture('FRONT', file()));
    expect(hook.result.current.shots.FRONT?.state).toBe('waiting');
    expect(hook.result.current.missing).not.toContain('FRONT');
    upload.mockResolvedValueOnce({ urls: [], queued: 0, rejected: [{ photo: {} as never, status: 413 }] });
    await act(() => hook.result.current.capture('FRONT', file('b.jpg')));
    expect(hook.result.current.shots.FRONT).toMatchObject({ state: 'refused', clientPhotoId: walkaroundPhotoId(COND, 'FRONT') });
    expect(hook.result.current.missing).toContain('FRONT');
    expect(upload.mock.calls.map((c) => (c[3] as { clientPhotoIds: string[] }).clientPhotoIds[0]))
      .toEqual([walkaroundPhotoId(COND, 'FRONT'), walkaroundPhotoId(COND, 'FRONT')]);
  });

  it('M5 #12: a shot still uploading is reported as uploading (the sign gate waits for it)', async () => {
    const { hook, upload } = setup();
    let finish: (v: { urls: string[]; queued: number; rejected: never[] }) => void = () => {};
    upload.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = hook.result.current.capture('BOOT', file()); });
    await vi.waitFor(() => expect(upload).toHaveBeenCalled());
    expect(hook.result.current.shots.BOOT?.state).toBe('uploading');
    expect(hook.result.current.uploading).toEqual(['BOOT']);
    await act(async () => { finish({ urls: ['/uploads/b.jpg'], queued: 0, rejected: [] }); await pending; });
    expect(hook.result.current.uploading).toEqual([]);
  });

  it('starts queued shots (page reopened offline) as waiting / set aside; a set-aside one never hides a server shot', () => {
    const { hook } = setup({
      initial: [{ id: 'w1', kind: 'WALKAROUND', angle: 'LEFT', url: '/uploads/l.jpg' }],
      queued: [
        { conditionId: COND, angle: 'REAR', clientPhotoId: 'q1', failed: false },
        { conditionId: COND, angle: 'LEFT', clientPhotoId: 'q2', failed: true },
        { conditionId: COND, angle: 'BOOT', clientPhotoId: 'q3', failed: true },
      ],
    });
    expect(hook.result.current.shots.REAR).toEqual({ angle: 'REAR', clientPhotoId: 'q1', previewUrl: '', state: 'waiting' });
    expect(hook.result.current.shots.LEFT?.state).toBe('uploaded');
    expect(hook.result.current.shots.BOOT?.state).toBe('refused');
    expect(hook.result.current.missing).toContain('BOOT');
    expect(hook.result.current.missing).not.toContain('REAR');
  });
});

describe('queuedWalkaroundShots', () => {
  it('picks walk-around uploads out of the queue by their photo fields', () => {
    const item = (id: string, fields: Record<string, string>, failed = false): QueuedItem => ({
      id, url: '/api/mobile/photos', method: 'POST', kind: 'mobile-photo', createdAt: 1, body: { blob: new Blob(['x']), fields }, ...(failed ? { failed } : {}),
    });
    const wf = (angle: string) => ({ category: 'vehicle-condition', kind: 'WALKAROUND', conditionId: COND, angle });
    expect(queuedWalkaroundShots([
      item('a', wf('FRONT')),
      item('b', wf('BOOT'), true),
      item('c', { ...wf('FRONT'), kind: 'MARK' }),
      item('d', wf('ROOF')),
      { ...item('e', wf('REAR')), body: { slotKey: 'x' } },
    ])).toEqual([
      { conditionId: COND, angle: 'FRONT', clientPhotoId: 'a', failed: false },
      { conditionId: COND, angle: 'BOOT', clientPhotoId: 'b', failed: true },
    ]);
  });
});
