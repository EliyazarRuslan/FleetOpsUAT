import { describe, expect, it } from 'vitest';
import { fromSgtInput, newPersonId, nowSgtIso, toSgtInput } from './format';

describe('SGT datetime inputs', () => {
  it('round-trips through the input in Singapore time', () => {
    expect(toSgtInput('2026-10-22T00:15:00Z')).toBe('2026-10-22T08:15');
    expect(toSgtInput('2026-10-22T08:15:00+08:00')).toBe('2026-10-22T08:15');
    expect(fromSgtInput('2026-10-22T08:15')).toBe('2026-10-22T08:15:00+08:00');
    expect(fromSgtInput('2026-10-22')).toBe('');
    expect(toSgtInput('nope')).toBe('');
  });
  it('now is stamped with the +08:00 offset', () => {
    expect(nowSgtIso(new Date('2026-10-23T01:02:03Z'))).toBe('2026-10-23T09:02:00+08:00');
  });
});

describe('newPersonId', () => {
  it('never reuses an id after a removal', () => {
    expect(newPersonId('t', [])).toBe('t1');
    expect(newPersonId('t', [{ id: 't2' }])).toBe('t3');
    expect(newPersonId('t', [{ id: 't1' }, { id: 't3' }])).toBe('t4');
  });
});
