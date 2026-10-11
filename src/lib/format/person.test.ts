import { describe, expect, it } from 'vitest';
import { displayPerson } from './person';

describe('displayPerson', () => {
  it('prefers the first non-empty candidate', () => {
    expect(displayPerson('Shirleen Chiu', 'SHIRLEENCHIUXY')).toBe('Shirleen Chiu');
    expect(displayPerson(null, '  ', 'SHIRLEENCHIUXY')).toBe('SHIRLEENCHIUXY');
  });
  it('falls back to a dash', () => {
    expect(displayPerson(undefined, null)).toBe('—');
  });
});
