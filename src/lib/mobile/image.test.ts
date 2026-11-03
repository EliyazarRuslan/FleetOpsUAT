import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONDITION_MAX_EDGE, downsampleImage, normalizeConditionPhoto } from './image';

interface FakeCanvas { width: number; height: number; getContext: () => unknown; toBlob: (cb: (b: Blob | null) => void, type: string, q: number) => void }

const m = vi.hoisted(() => ({
  bitmap: { width: 4032, height: 3024, close: vi.fn() },
  decode: vi.fn(),
  drawImage: vi.fn(),
  ops: [] as string[],
  toBlobArgs: [] as Array<{ type: string; q: number; w: number; h: number }>,
  blob: null as Blob | null,
}));

beforeEach(() => {
  vi.clearAllMocks();
  m.toBlobArgs.length = 0;
  m.ops.length = 0;
  m.blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' });
  m.decode.mockResolvedValue(m.bitmap);
  vi.stubGlobal('createImageBitmap', m.decode);
  vi.stubGlobal('document', {
    createElement: (): FakeCanvas => {
      const c: FakeCanvas = {
        width: 0,
        height: 0,
        getContext: () => {
          const ctx = {
            fillStyle: '',
            fillRect: () => { m.ops.push(`fill:${ctx.fillStyle}`); },
            drawImage: (...a: unknown[]) => { m.ops.push('draw'); m.drawImage(...a); },
          };
          return ctx;
        },
        toBlob: (cb, type, q) => {
          m.toBlobArgs.push({ type, q, w: c.width, h: c.height });
          cb(m.blob);
        },
      };
      return c;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const heic = () => new File([new Uint8Array([1, 2, 3])], 'IMG_0001.HEIC', { type: 'image/heic', lastModified: 42 });

describe('normalizeConditionPhoto', () => {
  it('re-encodes HEIC to a JPEG File capped at 2560 px (EXIF orientation applied)', async () => {
    const out = await normalizeConditionPhoto(heic());
    expect(m.decode).toHaveBeenCalledWith(expect.any(File), { imageOrientation: 'from-image' });
    expect(out.type).toBe('image/jpeg');
    expect(out.name).toBe('IMG_0001.jpg');
    expect(out.lastModified).toBe(42);
    expect(m.toBlobArgs).toEqual([{ type: 'image/jpeg', q: 0.85, w: CONDITION_MAX_EDGE, h: 1920 }]);
    expect(m.bitmap.close).toHaveBeenCalled();
  });

  it('never enlarges a small photo', async () => {
    m.decode.mockResolvedValue({ width: 800, height: 600, close: vi.fn() });
    await normalizeConditionPhoto(new File([new Uint8Array([1])], 'a.png', { type: 'image/png' }));
    expect(m.toBlobArgs[0]).toMatchObject({ w: 800, h: 600 });
  });

  it('falls back to the original file when the browser cannot decode it (HEIC on Android)', async () => {
    m.decode.mockRejectedValue(new DOMException('decode failed', 'InvalidStateError'));
    const file = heic();
    expect(await normalizeConditionPhoto(file)).toBe(file);
  });

  it('falls back when toBlob yields nothing or createImageBitmap is missing', async () => {
    m.blob = null;
    const file = heic();
    expect(await normalizeConditionPhoto(file)).toBe(file);
    vi.stubGlobal('createImageBitmap', undefined);
    expect(await normalizeConditionPhoto(file)).toBe(file);
  });

  it('leaves videos alone', async () => {
    const video = new File([new Uint8Array([1])], 'v.mp4', { type: 'video/mp4' });
    expect(await normalizeConditionPhoto(video)).toBe(video);
    expect(m.decode).not.toHaveBeenCalled();
  });
});

const file = (name: string, type: string) => new File([new Uint8Array([1, 2, 3])], name, { type });

describe('downsampleImage', () => {
  it('converts a decodable HEIC to JPEG (1600 px, q 0.8)', async () => {
    const out = await downsampleImage(heic());
    expect(out).toBe(m.blob);
    expect(m.toBlobArgs[0]).toEqual({ type: 'image/jpeg', q: 0.8, w: 1600, h: 1200 });
  });

  it('re-encodes JPEG/WebP on a white-filled canvas (fill before draw)', async () => {
    for (const f of [file('a.jpg', 'image/jpeg'), file('a.webp', 'image/webp')]) {
      expect(await downsampleImage(f)).toBe(m.blob);
    }
    expect(m.ops).toEqual(['fill:#FFFFFF', 'draw', 'fill:#FFFFFF', 'draw']);
  });

  it.each([['a.png', 'image/png'], ['a.gif', 'image/gif'], ['v.mp4', 'video/mp4']])(
    'leaves %s untouched',
    async (name, type) => {
      const f = file(name, type);
      expect(await downsampleImage(f)).toBe(f);
      expect(m.decode).not.toHaveBeenCalled();
    },
  );
});

describe('normalizeConditionPhoto — per type', () => {
  it.each([['a.png', 'image/png'], ['a.gif', 'image/gif'], ['a.jpg', 'image/jpeg'], ['a.webp', 'image/webp'], ['a.heif', 'image/heif']])(
    'converts %s to a white-backed JPEG',
    async (name, type) => {
      const out = await normalizeConditionPhoto(file(name, type));
      expect(out.type).toBe('image/jpeg');
      expect(out.name).toBe('a.jpg');
      expect(m.ops).toEqual(['fill:#FFFFFF', 'draw']);
    },
  );
});
