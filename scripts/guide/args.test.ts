import { describe, expect, it } from 'vitest';
import { checkSceneId, parseArgs, toPercent } from './args';

describe('parseArgs', () => {
  it('accepts --fixture, with optional --only and --base', () => {
    expect(parseArgs(['--fixture', 'basics', '--only', 'basics-a', '--base', 'http://x:1'])).toMatchObject({
      fixture: 'basics', only: 'basics-a', base: 'http://x:1', all: false,
    });
  });
  it('accepts --all and --index-only alone', () => {
    expect(parseArgs(['--all']).all).toBe(true);
    expect(parseArgs(['--index-only']).indexOnly).toBe(true);
  });
  it('requires --fixture or --all', () => {
    expect(() => parseArgs([])).toThrow(/required/);
    expect(() => parseArgs(['--only', 'x'])).toThrow();
  });
  it('rejects missing values and swallowed flags', () => {
    expect(() => parseArgs(['--fixture'])).toThrow(/needs a value/);
    expect(() => parseArgs(['--fixture', '--all'])).toThrow(/needs a value/);
    expect(() => parseArgs(['--fixture', 'a', '--only'])).toThrow(/needs a value/);
    expect(() => parseArgs(['--fixture', 'a', '--base', '--only', 'x'])).toThrow(/needs a value/);
  });
  it('rejects bad combinations, unknown flags and bad names', () => {
    expect(() => parseArgs(['--fixture', 'a', '--all'])).toThrow();
    expect(() => parseArgs(['--all', '--only', 'x'])).toThrow();
    expect(() => parseArgs(['--index-only', '--all'])).toThrow();
    expect(() => parseArgs(['--nope'])).toThrow(/unknown/);
    expect(() => parseArgs(['--fixture', '../evil'])).toThrow(/bad fixture/);
  });
});

describe('checkSceneId', () => {
  it('requires kebab case with the fixture prefix', () => {
    expect(checkSceneId('basics-landing', 'basics')).toBeNull();
    expect(checkSceneId('landing', 'basics')).toMatch(/must start/);
    expect(checkSceneId('Basics-X', 'basics')).toMatch(/must match/);
    expect(checkSceneId('basics-a/b', 'basics')).toMatch(/must match/);
  });
});

describe('toPercent', () => {
  it('returns the centre as percent of the viewport', () => {
    expect(toPercent({ x: 100, y: 50, width: 200, height: 100 }, 1000, 500)).toEqual({ x: 20, y: 20 });
  });
  it('clamps to 0..100 and rounds to 2 dp', () => {
    expect(toPercent({ x: -500, y: 2000, width: 10, height: 10 }, 1000, 500)).toEqual({ x: 0, y: 100 });
    expect(toPercent({ x: 0, y: 0, width: 1, height: 1 }, 3, 3)).toEqual({ x: 16.67, y: 16.67 });
  });
});
