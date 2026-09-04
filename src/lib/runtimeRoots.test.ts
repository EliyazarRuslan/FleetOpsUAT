import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveFromRoot, runtimeRoot, uploadsRoot } from './runtimeRoots';

describe('runtimeRoot', () => {
  it('walks up from Next standalone cwd to the repo', () => {
    const standalone = path.join('C:', 'app', 'FleetOps', '.next', 'standalone');
    expect(runtimeRoot(standalone)).toBe(path.join('C:', 'app', 'FleetOps'));
  });

  it('leaves a normal project cwd alone', () => {
    const cwd = path.join('C:', 'app', 'FleetOps');
    expect(runtimeRoot(cwd)).toBe(cwd);
  });
});

describe('resolveFromRoot', () => {
  it('keeps an absolute path', () => {
    const abs = path.join('D:', 'data', 'storage');
    expect(resolveFromRoot(abs, path.join('C:', 'app', '.next', 'standalone'))).toBe(path.resolve(abs));
  });

  it('pins a relative storage path to the repo, not standalone', () => {
    const standalone = path.join('C:', 'app', 'FleetOps', '.next', 'standalone');
    expect(resolveFromRoot('./storage', standalone)).toBe(path.join('C:', 'app', 'FleetOps', 'storage'));
  });
});

describe('uploadsRoot', () => {
  it('defaults to repo public/uploads under standalone cwd', () => {
    const standalone = path.join('C:', 'app', 'FleetOps', '.next', 'standalone');
    expect(uploadsRoot(standalone)).toBe(path.join('C:', 'app', 'FleetOps', 'public', 'uploads'));
  });
});
