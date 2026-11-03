import { describe, expect, it } from 'vitest';
import { incentivesHref, parseIncentivesLink } from './incentivesLink';

const parse = (q: string) => parseIncentivesLink(new URLSearchParams(q));

describe('incentives deep link', () => {
  it('reads month and crew', () => {
    expect(parse('tab=time-record&month=2026-10&crew=abc')).toEqual({ tab: 'time-record', month: '2026-10', crew: 'abc' });
  });

  it('accepts person as an alias for crew', () => {
    expect(parse('person=u1').crew).toBe('u1');
  });

  it('drops an invalid month and blank crew', () => {
    expect(parse('month=2026-13&crew=%20')).toEqual({ tab: 'time-record', month: null, crew: null });
  });

  it('builds the canonical URL', () => {
    expect(incentivesHref({ month: '2026-10', crew: 'a b' })).toBe('/incentives?tab=time-record&month=2026-10&crew=a+b');
    expect(incentivesHref({ month: 'bad' })).toBe('/incentives?tab=time-record');
  });
});
