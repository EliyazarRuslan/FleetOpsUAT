import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../../next.config';
import { AGREEMENT_SIGN_PATH } from './routes';

// Next's own matcher for redirect sources (untyped compiled module).
const { pathToRegexp } = createRequire(import.meta.url)('next/dist/compiled/path-to-regexp') as {
  pathToRegexp: (source: string) => RegExp;
};

const APP_ROOT = path.join(process.cwd(), 'src/app/m/(app)');

type Redirect = { source: string; destination: string };

async function mobileRedirects(): Promise<Redirect[]> {
  const all = (await nextConfig.redirects?.()) ?? [];
  return all.filter((rule) => rule.source.startsWith('/m/'));
}

function matches(source: string, pathname: string): boolean {
  return pathToRegexp(source).test(pathname);
}

/** Static screens (folders with a page.tsx) one level under a redirected prefix. */
function staticScreensUnder(prefix: string): string[] {
  const dir = path.join(APP_ROOT, prefix.replace(/^\/m\//, ''));
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(dir, entry.name, 'page.tsx')))
    .map((entry) => `${prefix}/${entry.name}`);
}

describe('mobile legacy-id redirects', () => {
  it('never capture the agreement sign screen', async () => {
    const hits = (await mobileRedirects()).filter((rule) => matches(rule.source, AGREEMENT_SIGN_PATH));
    expect(hits).toEqual([]);
  });

  it('never capture any static screen under a redirected prefix', async () => {
    const rules = await mobileRedirects();
    const captured = rules.flatMap((rule) => {
      const prefix = rule.source.slice(0, rule.source.indexOf('/:'));
      return staticScreensUnder(prefix)
        .filter((screen) => matches(rule.source, screen))
        .map((screen) => `${rule.source} captures ${screen}`);
    });
    expect(captured).toEqual([]);
  });

  it('still send old detailing id links to the ?id= screen', async () => {
    const rules = await mobileRedirects();
    expect(rules.some((rule) => matches(rule.source, '/m/assignments/detailing/JOB-123'))).toBe(true);
  });
});
