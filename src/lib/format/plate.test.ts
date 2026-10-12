import { describe, expect, it } from 'vitest';
import { normalisePlateQuery } from './plate';

describe('normalisePlateQuery', () => {
  it('strips inner spaces and uppercases a plate', () => {
    expect(normalisePlateQuery('snc 1234 a')).toBe('SNC1234A');
    expect(normalisePlateQuery('  SLA 9 Z ')).toBe('SLA9Z');
  });
  it('leaves free text alone apart from trimming', () => {
    expect(normalisePlateQuery('  tan ah kow ')).toBe('tan ah kow');
    expect(normalisePlateQuery('toyota camry')).toBe('toyota camry');
  });
  it('treats a short prefix as a plate fragment', () => {
    expect(normalisePlateQuery('snc')).toBe('SNC');
    expect(normalisePlateQuery('sjb 12')).toBe('SJB12');
  });
  it('handles empty input', () => {
    expect(normalisePlateQuery('')).toBe('');
    expect(normalisePlateQuery('   ')).toBe('');
  });
});
