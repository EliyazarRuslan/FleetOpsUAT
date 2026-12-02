import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BASICS } from './basics';
import { PHONE_TOUR } from './phone';
import { SHOT_META } from './shot-meta';

// Same checks as guideIntegrity.test.ts, for the tours that live outside GUIDE_MODULES.
const tours = [...BASICS.map((t) => ({ page: 'basics', t })), ...PHONE_TOUR.map((t) => ({ page: 'phone', t }))];
const shotFile = (id: string) => path.resolve(process.cwd(), 'public/guide/shots', `${id}.webp`);

describe('Basics and Phone page shots', () => {
  it.each(tours)('$page: $t.shot.id has meta, a file, and valid marks', ({ page, t }) => {
    const meta = SHOT_META[t.shot.id];
    expect(meta, `${page}: meta for ${t.shot.id}`).toBeDefined();
    expect(fs.existsSync(shotFile(t.shot.id)), `${page}: file ${t.shot.id}.webp`).toBe(true);
    const ns = t.shot.marks.map((m) => m.n);
    expect(new Set(ns).size).toBe(ns.length);
    for (const n of ns) {
      const p = meta?.points[n];
      expect(p, `${page}/${t.shot.id}: point for mark ${n}`).toBeDefined();
      expect(p?.x).toBeGreaterThanOrEqual(0);
      expect(p?.x).toBeLessThanOrEqual(100);
      expect(p?.y).toBeGreaterThanOrEqual(0);
      expect(p?.y).toBeLessThanOrEqual(100);
    }
    for (const s of t.steps) if (s.mark !== undefined) expect(ns, `${page}/${t.shot.id}: step mark ${s.mark}`).toContain(s.mark);
  });

  it('phone tours use phone shots', () => {
    for (const t of PHONE_TOUR) expect(t.shot.kind).toBe('phone');
  });
});
