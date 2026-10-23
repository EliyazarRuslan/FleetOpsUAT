import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { privateUploadsRoot, resolveFromRoot, runtimeRoot, uploadsRoot } from './runtimeRoots';

// Absolute native paths exercise the same behavior on Windows, macOS and Linux.
const repo = path.resolve('runtime-fixtures', 'FleetOps');
const standalone = path.join(repo, '.next', 'standalone');
afterEach(() => vi.unstubAllEnvs());

describe('runtimeRoot', () => {
  it('walks up from Next standalone cwd to the repo', () => {
    expect(runtimeRoot(standalone)).toBe(repo);
  });

  it('leaves a normal project cwd alone', () => {
    const cwd = repo;
    expect(runtimeRoot(cwd)).toBe(cwd);
  });
});

describe('resolveFromRoot', () => {
  it('keeps an absolute path', () => {
    const abs = path.resolve('runtime-fixtures', 'external-storage');
    expect(resolveFromRoot(abs, standalone)).toBe(path.resolve(abs));
  });

  it('pins a relative storage path to the repo, not standalone', () => {
    expect(resolveFromRoot('./storage', standalone)).toBe(path.join(repo, 'storage'));
  });
});

describe('uploadsRoot', () => {
  it('defaults to repo public/uploads under standalone cwd', () => {
    vi.stubEnv('UPLOADS_ROOT', '');
    expect(uploadsRoot(standalone)).toBe(path.join(repo, 'public', 'uploads'));
  });
});

describe('privateUploadsRoot', () => {
  it('defaults to repo private-uploads (outside public/) under standalone cwd', () => {
    vi.stubEnv('PRIVATE_UPLOADS_ROOT', '');
    expect(privateUploadsRoot(standalone)).toBe(path.join(repo, 'private-uploads'));
  });

  it('honours PRIVATE_UPLOADS_ROOT relative to the repo', () => {
    vi.stubEnv('PRIVATE_UPLOADS_ROOT', './secure/uploads');
    expect(privateUploadsRoot(standalone)).toBe(path.join(repo, 'secure', 'uploads'));
  });
});
