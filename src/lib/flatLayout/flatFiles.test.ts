import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { listFlatFiles } from './flatFiles';

const root = mkdtempSync(join(tmpdir(), 'flat-files-'));
mkdirSync(join(root, 'dir/sub'), { recursive: true });
for (const f of ['a.tsx', 'b.test.tsx', 'sub/c.tsx', 'x.ts']) writeFileSync(join(root, 'dir', f), '');
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('listFlatFiles', () => {
  it('lists non-test .tsx files recursively, sorted, relative to the base', () => {
    expect(listFlatFiles(['dir'], [], root)).toEqual(['dir/a.tsx', 'dir/sub/c.tsx']);
  });
  it('drops excluded paths', () => {
    expect(listFlatFiles(['dir'], ['dir/sub/c.tsx'], root)).toEqual(['dir/a.tsx']);
  });
});
