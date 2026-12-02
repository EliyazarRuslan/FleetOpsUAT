import { describe, expect, it } from 'vitest';
import { firstName } from './names';
import { listKeys } from './anchors';

describe('firstName', () => {
  it('takes the first word', () => expect(firstName('  Aisha  Rahman ')).toBe('Aisha'));
  it('is empty for blank, null or missing', () => {
    expect(firstName('  ')).toBe('');
    expect(firstName(null)).toBe('');
    expect(firstName(undefined)).toBe('');
  });
});

describe('listKeys', () => {
  it('keeps repeated text unique and stable', () => {
    const k = listKeys(['Tap Save', 'Tap Save', 'Done']);
    expect(new Set(k).size).toBe(3);
    expect(listKeys(['Tap Save', 'Tap Save', 'Done'])).toEqual(k);
  });
});
