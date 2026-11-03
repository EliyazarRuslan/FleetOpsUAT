import path from 'node:path';

/**
 * Next standalone (`output: 'standalone'`) starts with cwd =
 * `.next/standalone`. Relative FILE_STORAGE_ROOT / public/uploads then land
 * inside the build output, which `npm run build` and the IIS launcher's
 * `copyDir(public)` wipe. Always resolve those paths from the repo root.
 */
export function runtimeRoot(cwd = process.cwd()): string {
  const norm = cwd.replace(/\\/g, '/');
  if (norm.endsWith('.next/standalone')) {
    return path.resolve(cwd, '..', '..');
  }
  return cwd;
}

export function resolveFromRoot(relativeOrAbsolute: string, cwd = process.cwd()): string {
  if (path.isAbsolute(relativeOrAbsolute)) return path.resolve(relativeOrAbsolute);
  return path.resolve(runtimeRoot(cwd), relativeOrAbsolute);
}

export function fileStorageRoot(cwd = process.cwd()): string {
  return resolveFromRoot(process.env.FILE_STORAGE_ROOT || 'storage', cwd);
}

export function uploadsRoot(cwd = process.cwd()): string {
  if (process.env.UPLOADS_ROOT) return resolveFromRoot(process.env.UPLOADS_ROOT, cwd);
  return path.join(runtimeRoot(cwd), 'public', 'uploads');
}

/**
 * Upload buckets that must never be statically servable (accident statements:
 * NRIC, IC copies, the signed PDF) live here, OUTSIDE public/. Only
 * access-checked routes read them back (spec 2026-10-23 §3.6).
 */
export function privateUploadsRoot(cwd = process.cwd()): string {
  if (process.env.PRIVATE_UPLOADS_ROOT) return resolveFromRoot(process.env.PRIVATE_UPLOADS_ROOT, cwd);
  return path.join(runtimeRoot(cwd), 'private-uploads');
}
