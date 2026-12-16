import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import axe from 'axe-core';
import { PALETTE_IDS } from '@/lib/theme/palettes';
import { current } from './service';
import { names, screen } from './screens';
import { runShot, type Shot } from './browser';

const widths = ['320', '375', '768', '1024', '1440', '1920'];
const modes = ['light', 'dark'] as const;
type Filters = { screen?: string; theme?: string; width?: string; mode?: string; 'report-only'?: boolean };

function pick<T extends string>(choices: readonly T[], filter?: string): readonly T[] {
  if (filter === undefined) return choices;
  const selected = new Set(filter.split(','));
  const result = choices.filter(choice => selected.has(choice));
  if (result.length !== selected.size) throw Error('Unknown selection ' + filter + '. Choose from ' + choices.join(', '));
  return result;
}

export async function matrix(filters: Filters, drive: boolean) {
  const shots: Shot[] = [];
  for (const name of pick(names, drive ? 'command-center' : filters.screen)) {
    const scene = await screen(name);
    for (const palette of pick(PALETTE_IDS, filters.theme ?? (drive ? PALETTE_IDS[1] : undefined))) {
      for (const mode of pick(modes, filters.mode ?? (drive ? 'dark' : undefined))) {
        for (const width of pick(widths, filters.width ?? (drive ? '1440' : undefined))) {
          shots.push({ scene, theme: { palette, mode }, width: Number(width), file: [name, palette, mode, width].join('--') });
        }
      }
    }
  }
  if (!shots.length || (drive && (filters.screen || shots.length !== 1))) throw Error('Drive uses one theme, mode and width on Command Center');
  return shots;
}

export async function capture(dir: string, filters: Filters, drive: boolean) {
  const service = await current();
  const shots = await matrix(filters, drive);
  const workers = Number(process.env.VISUAL_WORKERS ?? 4);
  if (!Number.isInteger(workers) || workers < 1 || workers > 8) throw Error('VISUAL_WORKERS must be 1–8');
  const started = Date.now();
  // Use the same software rasterizer for all captures, including composited layers.
  const browser = await chromium.launch({ args: [
    '--disable-gpu', '--disable-partial-raster', '--num-raster-threads=1', '--force-color-profile=srgb',
  ] });
  const index = path.join(dir, 'index.md');
  let failures = 0, findings = 0;
  const files = shots.map(s => s.file);
  const manifest = {
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    chromium: browser.version(), axe: axe.version, files, complete: false,
  };
  const save = () => fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  try {
    save();
    fs.writeFileSync(index, '# Dashboard verification\n\n' + manifest.commit + ' · Chromium ' + manifest.chromium + ' · axe ' + axe.version +
      '\n\nFake API and socket. JSON links include axe nodes, incomplete checks, console errors and fallback routes.\n\n' +
      (drive ? '[Initial](before.png) → [Selected](selected.png) → Reloaded below\n\n' : '') +
      '| Screen, theme, mode, width | Overflow (px) | Axe violations | Contrast | Console |\n|---|---|---|---|---|\n');
    let i = 0;
    const measure = async (shot: Shot) => {
      const { file } = shot;
      try {
        // One retry: a loaded machine can miss the 30 s page-ready wait, and a
        // single miss would mark a 75-minute capture incomplete.
        const result = await runShot(browser, service, shot, dir, drive).catch((error: unknown) => {
          console.error('retry', file, String(error).slice(0, 120));
          return runShot(browser, service, shot, dir, drive);
        });
        const issues = result.violations.map(v => v.id + ' (' + v.nodes.length + ')').join(', ');
        const overflow = Object.entries(result.overflow).map(([k, v]) => k + ' +' + v).join(', ');
        if (issues || overflow || result.errors.length) findings++;
        fs.writeFileSync(path.join(dir, file + '.json'), JSON.stringify({ path: shot.scene.path, ...result }, null, 2));
        const row = '| [' + file + '](' + file + '.png) [log](' + file + '.json) | ' + (overflow || '0') + ' | ' +
          (issues || 'none') + ' | ' + result.contrast + ' | ' + result.errors.length + ' |';
        fs.appendFileSync(index, row + '\n');
        console.log(++i + '/' + files.length, file, overflow, issues, 'errors', result.errors.length);
      } catch (error) {
        failures++;
        console.error(++i + '/' + files.length, file, String(error).slice(0, 300));
        fs.appendFileSync(index, '| ' + file + ' | FAILED | [details](' + file + '-failed.log) | | |\n');
      }
    };
    // Parallelize isolated browser contexts within a route. Do not compile a
    // different Next entrypoint while another page is being measured.
    for (const name of names) {
      const group = shots.filter(shot => shot.scene.id === name);
      let cursor = 0;
      await Promise.all(Array.from({ length: Math.min(workers, group.length) }, async () => {
        while (cursor < group.length) await measure(group[cursor++]);
      }));
    }
    manifest.complete = failures === 0;
    save();
    const summary = (files.length - failures) + ' captured, ' + failures + ' failed, ' + findings + ' with findings in ' + ((Date.now() - started) / 1000).toFixed(1) + 's';
    fs.appendFileSync(index, '\n' + summary + '\n');
    console.log(summary, dir);
    if (failures || (findings && !filters['report-only'])) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}
