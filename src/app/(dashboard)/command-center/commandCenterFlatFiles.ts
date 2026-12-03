/**
 * Files swept for box classes on the flat Command Center (paths relative to
 * the repo root). Globbed, so a new Command Center file is checked the day it
 * lands: every non-test .tsx under the Command Center route and under
 * src/components/command-center, plus the shared files the page renders inline.
 *
 * A legitimate box (input, button, pill, thumbnail, popover/dialog shell,
 * draggable tile) carries a `flat-allow:` comment on its line or the line
 * directly above (see src/lib/flatLayout/boxGuard.ts). A whole file that must
 * stay boxed goes in CC_FLAT_EXCLUDED with the reason.
 */
import { readdirSync } from 'node:fs';
import { join, sep } from 'node:path';

const ROOT = join(__dirname, '../../../..');

const SWEPT_DIRS = ['src/app/(dashboard)/command-center', 'src/components/command-center'];

/** Shared components outside the swept folders that the flat page renders inline. */
const SWEPT_EXTRA = ['src/components/dashboard/SlaBreachBanner.tsx'];

/** Files under the swept folders that stay boxed on purpose (none today). */
export const CC_FLAT_EXCLUDED: readonly string[] = [];

function tsxFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.tsx') && !/\.test\.tsx$/.test(f))
    .map((f) => `${dir}/${f.split(sep).join('/')}`);
}

export const CC_FLAT_FILES: string[] = [...SWEPT_DIRS.flatMap(tsxFiles), ...SWEPT_EXTRA]
  .filter((f) => !CC_FLAT_EXCLUDED.includes(f))
  .sort();
