/**
 * Guards against the page and the worker's duplicated CLAIM_GRACE_MS
 * constants drifting apart — `public/sw-replay.js` cannot `import` from
 * `queue.ts` (it's loaded into the service worker via `importScripts`, a
 * classic script, not a module), so the value is copy-pasted there with a
 * "Must match src/lib/offline/queue.ts's CLAIM_GRACE_MS" comment. This test
 * is the enforcement for that comment.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLAIM_GRACE_MS } from './queue';

it('the value in queue.ts is a sane positive margin', () => {
  expect(CLAIM_GRACE_MS).toBeGreaterThan(0);
});

/**
 * Extracts a `const CLAIM_GRACE_MS = <number>` declaration. Tolerates the
 * TS/JS numeric-literal underscore separator (`10_000`) so a reformat of
 * either file's literal fails this test loudly (wrong number) rather than
 * the regex silently truncating at the first `_` and comparing a partial,
 * coincidentally-still-wrong value.
 */
function extractClaimGraceMs(source: string): number | null {
  const match = /const CLAIM_GRACE_MS\s*=\s*(\d[\d_]*)/.exec(source);
  if (!match) return null;
  return Number(match[1].replace(/_/g, ''));
}

describe('extractClaimGraceMs', () => {
  it('parses a plain numeric literal', () => {
    expect(extractClaimGraceMs('const CLAIM_GRACE_MS = 10000;')).toBe(10000);
  });

  it('parses an underscored numeric literal without truncating at the underscore', () => {
    expect(extractClaimGraceMs('const CLAIM_GRACE_MS = 10_000;')).toBe(10000);
  });

  it('returns null when the declaration is missing', () => {
    expect(extractClaimGraceMs('const SOMETHING_ELSE = 5;')).toBeNull();
  });
});

describe('CLAIM_GRACE_MS stays in lockstep with public/sw-replay.js', () => {
  it('the worker copy matches the queue.ts constant exactly', () => {
    const swReplaySource = fs.readFileSync(
      path.resolve(process.cwd(), 'public/sw-replay.js'),
      'utf8',
    );
    const swReplayValue = extractClaimGraceMs(swReplaySource);
    expect(swReplayValue, 'public/sw-replay.js must declare a numeric CLAIM_GRACE_MS constant').not.toBeNull();
    expect(swReplayValue).toBe(CLAIM_GRACE_MS);
  });
});
