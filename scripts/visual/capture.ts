import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import axe from 'axe-core';
import { THEME_IDS } from '@/lib/theme/recipes';
import { PALETTE_TO_THEME } from '@/lib/theme/theme';
import { current } from './service';
import { names, screen } from './screens';
import { assertFirstPaint, runShot, type Shot } from './browser';

const widths = ['320', '375', '568x320', '768', '1024', '1280', '1440', '1920'];
const defaultWidths = widths.filter(value => !value.includes('x') && value !== '1280');
const modes = ['light', 'dark'] as const;
type Filters = { video?: boolean; keyboard?: boolean; screen?: string; theme?: string; 'legacy-palette'?: string; width?: string; mode?: string; 'report-only'?: boolean; delayMe?: number };

export function parseFilters(args: string[], drive: boolean): Filters {
  const { values } = parseArgs({ args, options: {
    screen: { type: 'string' }, theme: { type: 'string' }, width: { type: 'string' },
    'legacy-palette': { type: 'string' }, mode: { type: 'string' }, 'report-only': { type: 'boolean' },
    'delay-me': { type: 'string' }, keyboard: { type: 'boolean' }, video: { type: 'boolean' },
  } });
  const { 'delay-me': delay, ...filters } = values;
  if (filters.keyboard && !drive) throw Error('--keyboard requires drive');
  if (delay === undefined) return filters;
  if (!drive || !/^\d+$/.test(delay) || Number(delay) + 30_000 > 2_147_483_647) {
    throw Error('--delay-me requires drive and a non-negative integer delay in milliseconds');
  }
  return { ...filters, delayMe: Number(delay) };
}

function pick<T extends string>(choices: readonly T[], filter?: string): readonly T[] {
  if (filter === undefined) return choices;
  const selected = new Set(filter.split(','));
  const result = choices.filter(choice => selected.has(choice));
  if (result.length !== selected.size) throw Error('Unknown selection ' + filter + '. Choose from ' + choices.join(', '));
  return result;
}

export function parseWidths(filter?: string) {
  const selected = filter === undefined ? defaultWidths : pick(widths, filter);
  return selected.map(value => {
    const [width, height = width < 768 ? 844 : 900] = value.split('x').map(Number);
    return { width, height };
  });
}

type Findings = {
  runningAnimations?: number;
  overflow: Record<string, number>; violations: readonly unknown[]; errors: readonly string[];
  targets: readonly unknown[]; clipped: readonly string[]; shift: number; stickyHeader: boolean | null;
};

export function classifyFindings(result: Findings) {
  const kinds = [];
  if (Object.keys(result.overflow).length) kinds.push('overflow');
  if (result.violations.length) kinds.push('violations');
  if (result.errors.length) kinds.push('errors');
  if (result.targets.length) kinds.push('targets');
  if (result.clipped.length) kinds.push('clipped');
  if (result.shift > 24) kinds.push('shift');
  if (result.stickyHeader === false) kinds.push('stickyHeader');
  if ((result.runningAnimations ?? 0) > 0) kinds.push('runningAnimations');
  return kinds;
}

export async function matrix(filters: Filters, drive: boolean) {
  const shots: Shot[] = [];
  const legacyPalette = filters['legacy-palette'];
  if (legacyPalette !== undefined) {
    if (drive || !Object.hasOwn(PALETTE_TO_THEME, legacyPalette)) throw Error('Expected a known legacy palette for capture');
    if (filters.theme && filters.theme !== PALETTE_TO_THEME[legacyPalette]) throw Error('Theme does not match legacy palette');
  }
  const selection = legacyPalette === undefined ? filters.theme : PALETTE_TO_THEME[legacyPalette];
  const viewports = parseWidths(filters.width ?? (drive ? '1440' : undefined));
  for (const name of pick(names, drive ? 'command-center' : filters.screen)) {
    const scene = await screen(name);
    for (const theme of pick(THEME_IDS, selection ?? (drive ? THEME_IDS[1] : undefined))) {
      for (const mode of pick(modes, filters.mode ?? (drive ? 'dark' : undefined))) {
        for (const { width, height } of viewports) {
          const size = defaultWidths.includes(String(width)) ? width : width + 'x' + height;
          const file = [name, theme, mode, size].join('--');
          const videoFile = drive && filters.video ? file + '.webm' : undefined;
          shots.push({ scene, legacyPalette, keyboard: filters.keyboard, delayMe: filters.delayMe, theme: { theme, mode }, width, height, file, videoFile });
        }
      }
    }
  }
  if (!shots.length || (drive && (filters.screen || shots.length !== 1))) throw Error('Drive uses one theme, mode and width on Command Center');
  return shots;
}

async function runGroups(shots: Shot[], workers: number, index: string, run: (shot: Shot) => ReturnType<typeof runShot>) {
  const dir = path.dirname(index);
  let failures = 0, findings = 0;
  let i = 0;
  const measure = async (shot: Shot) => {
    const { file } = shot;
    try {
      // One retry: a loaded machine can miss the 30 s page-ready wait, and a
      // single miss would mark a 75-minute capture incomplete.
      const result = await run(shot).catch((error: unknown) => {
        if (shot.delayMe !== undefined) throw error; // Never retry away a first-paint failure.
        console.error('retry', file, String(error).slice(0, 120));
        return run(shot);
      });
      const issues = result.violations.map(v => v.id + ' (' + v.nodes.length + ')').join(', ');
      const overflow = Object.entries(result.overflow).map(([k, v]) => k + ' +' + v).join(', ');
      if (classifyFindings(result).length) findings++;
      fs.writeFileSync(path.join(dir, file + '.json'), JSON.stringify({ path: shot.scene.path, ...result }, null, 2));
      // Keep the evidence even when the early frame fails. A retry could hide a flash.
      if (shot.delayMe !== undefined) {
        try {
          assertFirstPaint(shot.theme, result);
        } catch (error) {
          fs.writeFileSync(path.join(dir, file + '-failed.log'), [String(error), ...result.errors].join('\n'));
          throw error;
        }
      }
      const video = shot.videoFile ? ' [video](' + shot.videoFile + ')' : '';
      const row = '| [' + file + '](' + file + '.png) [log](' + file + '.json)' + video + ' | ' + (overflow || '0') + ' | ' +
        (issues || 'none') + ' | ' + result.contrast + ' | ' + result.errors.length + ' | ' +
        [result.targets.length, result.clipped.length, result.shift, result.stickyHeader ?? '—', result.runningAnimations ?? '—'].join(' | ') + ' |';
      fs.appendFileSync(index, row + '\n');
      console.log(++i + '/' + shots.length, file, overflow, issues, 'errors', result.errors.length);
    } catch (error) {
      failures++;
      console.error(++i + '/' + shots.length, file, String(error).slice(0, 300));
      fs.appendFileSync(index, '| ' + file + ' | FAILED | [details](' + file + '-failed.log) | | | | | | | |\n');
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
  return { failures, findings };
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
  const files = shots.map(s => s.file);
  const earlyLink = filters.delayMe === undefined ? '' : '[Early reload](reload-early.png) → ';
  const manifest = {
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    chromium: browser.version(), axe: axe.version, files, complete: false,
  };
  const save = () => fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  try {
    save();
    fs.writeFileSync(index, '# Dashboard verification\n\n' + manifest.commit + ' · Chromium ' + manifest.chromium + ' · axe ' + axe.version +
      '\n\nFake API and socket. JSON links include axe nodes, incomplete checks, console errors and fallback routes.\n\n' +
      (drive ? '[Initial](before.png) → [Selected](selected.png) → ' + earlyLink + 'Reloaded below\n\n' : '') +
      '| Screen, theme, mode, width | Overflow (px) | Axe violations | Contrast | Console | Targets | Clipped | Shift (px) | Sticky header | Running animations |\n|---|---|---|---|---|---|---|---|---|---|\n');
    const { failures, findings } = await runGroups(shots, workers, index, shot => runShot(browser, service, shot, dir, drive));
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
