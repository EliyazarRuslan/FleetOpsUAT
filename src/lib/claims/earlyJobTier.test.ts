import { describe, it, expect } from 'vitest';
import { allowedTierWithEarlyJob, tierAfterEarlyChange } from './earlyJobTier';

describe('tierAfterEarlyChange', () => {
  it('adds the $25 when it starts paying, keeping the SRT $32 token', () => {
    expect(tierAfterEarlyChange(null, true, null)).toBe('25');
    expect(tierAfterEarlyChange('32', true, null)).toBe('32,25');
  });

  it('never adds a second governed tier (R8)', () => {
    expect(tierAfterEarlyChange('25', true, 'claim25')).toBe('25');
    expect(tierAfterEarlyChange('40', true, 'claim40')).toBe('40');
    expect(tierAfterEarlyChange('32,40', true, 'claim40')).toBe('32,40');
  });

  it('lifts a $12 tier to the $25 (higher amount wins)', () => {
    expect(tierAfterEarlyChange('12', true, 'claim12')).toBe('25');
    expect(tierAfterEarlyChange('32,12', true, 'claim12')).toBe('32,25');
  });

  it('removes the $25 when it stops paying', () => {
    expect(tierAfterEarlyChange('25', false, null)).toBeNull();
    expect(tierAfterEarlyChange('32,25', false, null)).toBe('32');
  });

  it('hands back the tier the rule still owes when the $25 stops paying', () => {
    expect(tierAfterEarlyChange('25', false, 'claim12')).toBe('12');
    expect(tierAfterEarlyChange('25', false, 'claim40')).toBe('40');
    expect(tierAfterEarlyChange('32,25', false, 'claim12')).toBe('32,12');
    expect(tierAfterEarlyChange('12', false, 'claim12')).toBe('12');
  });

  it('keeps a tier the 5th-visit rule pays on its own (R8)', () => {
    expect(tierAfterEarlyChange('25', false, 'claim25')).toBe('25');
  });
});

describe('allowedTierWithEarlyJob', () => {
  it('keeps the higher amount: a $40 rule tier is not lowered by an Early Job', () => {
    expect(allowedTierWithEarlyJob('claim40', true)).toBe('claim40');
  });

  it('allows the $25 while the Early Job pays, else the rule decides', () => {
    expect(allowedTierWithEarlyJob(null, true)).toBe('claim25');
    expect(allowedTierWithEarlyJob('claim12', true)).toBe('claim25');
    expect(allowedTierWithEarlyJob('claim25', true)).toBe('claim25');
    expect(allowedTierWithEarlyJob('claim40', false)).toBe('claim40');
    expect(allowedTierWithEarlyJob(null, false)).toBeNull();
  });
});
