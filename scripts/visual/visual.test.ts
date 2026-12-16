import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { PALETTE_IDS } from '@/lib/theme/palettes';
import { matrix } from './capture';
import { compare, difference } from './compare';
import { names, sidebar } from './screens';

describe('dashboard matrix', () => {
  it('loads fixtures for each registered sidebar destination and the extra states', async () => {
    const shots = await matrix({}, false);
    expect(new Set(shots.map(s => s.file)).size).toBe(names.length * PALETTE_IDS.length * 2 * 6);
    expect(new Set(shots.map(s => s.scene.path.split('?')[0]))).toEqual(new Set(sidebar));
    expect(names).toEqual(expect.arrayContaining(['picker', 'job-form', 'empty', 'error']));
  });
  it('filters all axes and fails on unknown values', async () => {
    const filters = { screen: 'picker', width: '320,1440', theme: PALETTE_IDS[0], mode: 'dark' };
    const shots = await matrix(filters, false);
    expect(shots.map(s => s.width)).toEqual([320, 1440]);
    await expect(matrix({ ...filters, theme: 'missing' }, false)).rejects.toThrow('Unknown');
    await expect(matrix(filters, true)).rejects.toThrow('Drive');
  });
});

describe('lossless pixel comparison', () => {
  const dirs: string[] = [];
  function temp() {
    const dir = mkdtempSync(path.join(tmpdir(), 'visual-test-'));
    dirs.push(dir);
    return dir;
  }
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
  it('counts a single channel step, including alpha, once per pixel', async () => {
    const dir = temp();
    const raw = { width: 2, height: 1, channels: 4 as const };
    const a = path.join(dir, 'a.png'), b = path.join(dir, 'b.png'), diff = path.join(dir, 'diff.png');
    await sharp(Buffer.from([5,5,5,255, 5,5,5,255]), { raw }).png().toFile(a);
    await sharp(Buffer.from([6,6,5,255, 5,5,5,254]), { raw }).png().toFile(b);
    expect(await difference(a, a, diff)).toEqual({ pixels: 0, total: 2 });
    expect(await difference(a, b, diff)).toEqual({ pixels: 2, total: 2 });
    expect((await sharp(diff).metadata()).width).toBe(2);
  });
  it('rejects incomplete, mismatched and missing images even at high tolerance', async () => {
    const a = temp(), b = temp(), out = temp();
    const manifest = (dir: string, file: string, complete = true) =>
      writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ files: [file], complete }));
    manifest(a, 'a', false);
    manifest(b, 'b');
    await expect(compare(a, b, out, 100)).rejects.toThrow('Incomplete');
    manifest(a, 'a');
    await expect(compare(a, b, out, 100)).rejects.toThrow('Different');
    manifest(b, 'a');
    await expect(compare(a, b, out, 100)).rejects.toThrow();
    await expect(compare(a, b, out, NaN)).rejects.toThrow('Threshold');
  });
});
