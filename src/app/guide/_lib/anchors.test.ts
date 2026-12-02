import { describe, expect, it } from 'vitest';
import { guideAnchor, uniqueAnchors } from './anchors';

describe('anchors', () => {
  it('slugs text into a prefixed id', () => {
    expect(guideAnchor('how', 'How do I sign in?')).toBe('how-how-do-i-sign-in');
    expect(guideAnchor('term', '***')).toBe('term-section');
  });

  it('dedupes repeats with a numeric suffix', () => {
    expect(uniqueAnchors('tour', ['Find a job', 'Other', 'Find a job', 'find a job!'])).toEqual([
      'tour-find-a-job', 'tour-other', 'tour-find-a-job-2', 'tour-find-a-job-3',
    ]);
  });
});
