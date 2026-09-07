// src/lib/offline/queue.inflight.test.ts
import { beforeEach, describe, expect, it } from 'vitest';
import { clearInFlight, isInFlight, markInFlight } from './queue';

describe('in-flight registry (queue.ts)', () => {
  beforeEach(() => {
    // Best-effort reset in case a previous test left an id marked.
    clearInFlight('a');
    clearInFlight('a');
    clearInFlight('a');
  });

  it('is not in flight before anything marks it', () => {
    expect(isInFlight('a')).toBe(false);
  });

  it('is in flight after a single mark, and clears after a single clear', () => {
    markInFlight('a');
    expect(isInFlight('a')).toBe(true);
    clearInFlight('a');
    expect(isInFlight('a')).toBe(false);
  });

  it('stays in flight while a second concurrent sender still holds it', () => {
    // Two concurrent submits for the same id: both mark, only one has
    // finished (cleared) so far — the id must still read as in flight.
    markInFlight('a');
    markInFlight('a');
    clearInFlight('a');
    expect(isInFlight('a')).toBe(true);
    clearInFlight('a');
    expect(isInFlight('a')).toBe(false);
  });

  it('does not go negative when cleared more times than marked', () => {
    markInFlight('a');
    clearInFlight('a');
    clearInFlight('a');
    clearInFlight('a');
    expect(isInFlight('a')).toBe(false);
    // A subsequent single mark should still register normally.
    markInFlight('a');
    expect(isInFlight('a')).toBe(true);
    clearInFlight('a');
  });
});
