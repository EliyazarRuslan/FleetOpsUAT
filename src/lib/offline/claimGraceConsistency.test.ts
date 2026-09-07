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

describe('CLAIM_GRACE_MS stays in lockstep with public/sw-replay.js', () => {
  it('the worker copy matches the queue.ts constant exactly', () => {
    const swReplaySource = fs.readFileSync(
      path.resolve(process.cwd(), 'public/sw-replay.js'),
      'utf8',
    );
    const match = /const CLAIM_GRACE_MS = (\d+)/.exec(swReplaySource);
    expect(match, 'public/sw-replay.js must declare a numeric CLAIM_GRACE_MS constant').not.toBeNull();
    const swReplayValue = Number(match![1]);
    expect(swReplayValue).toBe(CLAIM_GRACE_MS);
  });
});
