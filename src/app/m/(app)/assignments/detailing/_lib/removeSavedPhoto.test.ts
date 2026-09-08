import { describe, expect, it } from 'vitest';
import { checklistWithoutUrl, pairsWithoutUrl, withoutUrl } from './removeSavedPhoto';

describe('removeSavedPhoto helpers', () => {
  it('strips a url from a flat list without touching others', () => {
    expect(withoutUrl(['/uploads/a.jpg', '/uploads/b.jpg'], '/uploads/a.jpg')).toEqual(['/uploads/b.jpg']);
  });
  it('strips from every checklist slot', () => {
    const cl = { front: ['/uploads/x.jpg'], back: ['/uploads/x.jpg', '/uploads/y.jpg'], obu: [], replacement: ['/uploads/x.jpg'] };
    expect(checklistWithoutUrl(cl, '/uploads/x.jpg')).toEqual({ front: [], back: ['/uploads/y.jpg'], obu: [], replacement: [] });
  });
  it('only rebuilds pairs that held the url', () => {
    const a = { seq: 1, photos: ['/uploads/x.jpg'] };
    const b = { seq: 2, photos: ['/uploads/z.jpg'] };
    const out = pairsWithoutUrl([a, b], '/uploads/x.jpg');
    expect(out[0]).toEqual({ seq: 1, photos: [] });
    expect(out[1]).toBe(b);
  });
});
