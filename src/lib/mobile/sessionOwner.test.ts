import { describe, expect, it } from 'vitest';
import { ownerFromToken } from './sessionOwner';

describe('session owner partition', () => {
  it.each([null, '', 'no-payload', 'a..c', 'a.bad.c', `a.${btoa('{"type":"web","sub":"u"}')}.c`, `a.${btoa('{"type":"mobile"}')}.c`])('fails closed for %s', (token) => {
    expect(ownerFromToken(token)).toBeNull();
  });
  it('reads identity from the same token that authenticates replay', () => {
    expect(ownerFromToken(`a.${btoa('{"type":"mobile","sub":"user-A"}')}.c`)).toBe('user-A');
  });
});
