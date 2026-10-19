import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({ getPool: vi.fn(), getReadPool: vi.fn(), getLockPool: vi.fn(), sql: {} }));
vi.mock('@/server/sharepoint/store', () => ({ putUpload: vi.fn() }));

import { declaredMatches, sniffType } from './uploads';

const b = (...parts: (number[] | string)[]) =>
  Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));

describe('sniffType', () => {
  it.each([
    [b('%PDF-1.4'), 'application/pdf'],
    [b([0xff, 0xd8, 0xff, 0xdb]), 'image/jpeg'],
    [b([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png'],
    [b('RIFF', [1, 2, 3, 4], 'WEBPVP8 '), 'image/webp'],
    [b([0, 0, 0, 24], 'ftypheic'), 'image/heic'],
    [b([0, 0, 0, 24], 'ftypheix'), 'image/heic'],
    [b([0, 0, 0, 24], 'ftypmif1'), 'image/heif'],
    [b([0, 0, 0, 24], 'ftypheif'), 'image/heif'],
  ])('recognises %#', (head, type) => {
    expect(sniffType(head)).toBe(type);
  });

  it.each([
    [b('%PDF')], [b([0x89, 0x50, 0x4e, 0x47])], [b('RIFF', [0, 0, 0, 0], 'WAVE')], [b([0, 0, 0, 24], 'ftypmp42')],
    [b('<svg xmlns=')], [b('GIF89a')], [b('')],
  ])('refuses %#', (head) => {
    expect(sniffType(head)).toBeNull();
  });
});

describe('declaredMatches', () => {
  it('requires the declared MIME to agree with the bytes', () => {
    expect(declaredMatches('application/pdf', 'application/pdf')).toBe(true);
    expect(declaredMatches('image/jpg', 'image/jpeg')).toBe(true);
    expect(declaredMatches('image/heif', 'image/heic')).toBe(true);
    expect(declaredMatches('application/pdf', 'image/png')).toBe(false);
    expect(declaredMatches('', 'image/png')).toBe(false);
    expect(declaredMatches('image/png', 'application/pdf')).toBe(false);
  });
});
