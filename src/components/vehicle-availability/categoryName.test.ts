import { describe, expect, it } from 'vitest';
import { categoryNameError } from './categoryName';

describe('categoryNameError', () => {
  it('requires a name', () => {
    expect(categoryNameError('  ', [])).toBe('Enter a category name');
  });
  it('caps the length at 60', () => {
    expect(categoryNameError('x'.repeat(61), [])).toBe('Use 60 characters or fewer');
    expect(categoryNameError('x'.repeat(60), [])).toBeNull();
  });
  it('rejects an existing name in any case', () => {
    expect(categoryNameError('mpv', ['MPV', 'SUV'])).toBe('“MPV” already exists');
  });
  it('rejects the no-category term', () => {
    expect(categoryNameError('uncategorised', [])).toBe('“Uncategorised” is reserved for vehicles without a category');
  });
  it('rejects a name that reads like a status', () => {
    expect(categoryNameError('Available', [])).toBe('“Available” is a status — pick a name that can’t be mistaken for one');
    expect(categoryNameError('LT', [])).toBe('“Long term” is a status — pick a name that can’t be mistaken for one');
    expect(categoryNameError('reserved  for short term', [])).not.toBeNull();
  });
  it('accepts a fresh name', () => {
    expect(categoryNameError('Hilti standby', ['MPV'])).toBeNull();
  });
});
