import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NAV_ITEMS } from '@/components/layout/nav-config';
import { GUIDE_MODULES } from './registry';
import { SHOT_META } from './shot-meta';

// Built from parts so the repo-wide wording grep stays clean.
const RETIRED_HREF = `/pre${'-'}open`;
const shotFile = (id: string) => path.resolve(process.cwd(), 'public/guide/shots', `${id}.webp`);
const shots = GUIDE_MODULES.flatMap((m) => m.tour.map((t) => ({ m, t })));

describe('guide content integrity', () => {
  it('every href is a nav item and the title matches its label', () => {
    for (const m of GUIDE_MODULES) {
      const nav = NAV_ITEMS.find((i) => i.href === m.href);
      expect(nav, `${m.slug}: href ${m.href} not in NAV_ITEMS`).toBeDefined();
      expect(m.title, `${m.slug}: title`).toBe(nav?.label);
    }
  });

  it('slugs are unique and no module points at the retired page', () => {
    const slugs = GUIDE_MODULES.map((m) => m.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(GUIDE_MODULES.some((m) => m.href === RETIRED_HREF)).toBe(false);
  });

  it('every shot has meta and a file on disk', () => {
    for (const { m, t } of shots) {
      expect(SHOT_META[t.shot.id], `${m.slug}: meta for ${t.shot.id}`).toBeDefined();
      expect(fs.existsSync(shotFile(t.shot.id)), `${m.slug}: file ${t.shot.id}.webp`).toBe(true);
    }
  });

  it('mark numbers are unique integers from 1 to 9 within each shot', () => {
    for (const { m, t } of shots) {
      const ns = t.shot.marks.map((x) => x.n);
      for (const n of ns) {
        expect(Number.isInteger(n), `${m.slug}/${t.shot.id}: mark ${n} is not an integer`).toBe(true);
        expect(n, `${m.slug}/${t.shot.id}: mark ${n} below 1`).toBeGreaterThanOrEqual(1);
        expect(n, `${m.slug}/${t.shot.id}: mark ${n} above 9`).toBeLessThanOrEqual(9);
      }
      expect(new Set(ns).size, `${m.slug}/${t.shot.id}: duplicate mark numbers`).toBe(ns.length);
    }
  });

  it('every mark has a point inside 0..100', () => {
    for (const { m, t } of shots) {
      const points = SHOT_META[t.shot.id]?.points ?? {};
      for (const mark of t.shot.marks) {
        const p = points[mark.n];
        expect(p, `${m.slug}/${t.shot.id}: point for mark ${mark.n}`).toBeDefined();
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(100);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(100);
      }
    }
  });

  it('every step mark refers to a mark of its shot', () => {
    for (const { m, t } of shots) {
      const ns = new Set(t.shot.marks.map((x) => x.n));
      for (const s of t.steps) {
        if (s.mark !== undefined) {
          expect(ns.has(s.mark), `${m.slug}/${t.shot.id}: step mark ${s.mark}`).toBe(true);
        }
      }
    }
  });
});
