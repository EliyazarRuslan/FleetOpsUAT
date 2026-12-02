/** Pure helpers for shoot.ts (kept apart so unit tests never launch a browser). */

export const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;

export const USAGE = `usage:
  npx tsx scripts/guide/shoot.ts --fixture <name> [--only <idPrefix>] [--base <url>]
  npx tsx scripts/guide/shoot.ts --all [--base <url>]      (final serial re-shoot of every fixture)
  npx tsx scripts/guide/shoot.ts --index-only`;

export interface Args {
  fixture?: string;
  all: boolean;
  only?: string;
  base: string;
  indexOnly: boolean;
}

const VALUE_FLAGS = ['--fixture', '--only', '--base'];
const BOOL_FLAGS = ['--all', '--index-only'];

/** Throws Error (message ends with the usage text) on any bad or missing argument. */
export function parseArgs(argv: string[]): Args {
  const fail = (msg: string): never => {
    throw new Error(`${msg}\n${USAGE}`);
  };
  const vals: Record<string, string> = {};
  const bools = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (BOOL_FLAGS.includes(a)) {
      bools.add(a);
    } else if (VALUE_FLAGS.includes(a)) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) fail(`${a} needs a value`);
      vals[a] = v;
      i++;
    } else {
      fail(`unknown argument: ${a}`);
    }
  }
  const args: Args = {
    fixture: vals['--fixture'],
    all: bools.has('--all'),
    only: vals['--only'],
    base: vals['--base'] ?? 'http://localhost:4031',
    indexOnly: bools.has('--index-only'),
  };
  if (args.fixture !== undefined && !NAME_RE.test(args.fixture)) fail(`bad fixture name: ${args.fixture}`);
  if (args.indexOnly) {
    if (args.fixture || args.all || args.only) fail('--index-only cannot be combined with other flags');
    return args;
  }
  if (args.fixture && args.all) fail('use --fixture or --all, not both');
  if (!args.fixture && !args.all) fail('--fixture <name> or --all is required');
  if (args.all && args.only) fail('--only needs --fixture');
  return args;
}

/** Scene ids are file names and meta keys: lowercase kebab, prefixed with the fixture name. */
export function checkSceneId(id: string, fixture: string): string | null {
  if (!NAME_RE.test(id)) return `scene id "${id}" must match ${NAME_RE}`;
  if (!id.startsWith(`${fixture}-`)) return `scene id "${id}" must start with "${fixture}-"`;
  return null;
}

/** Box centre as a percent of the viewport, rounded to 2 dp and clamped to 0..100. */
export function toPercent(box: { x: number; y: number; width: number; height: number }, w: number, h: number): { x: number; y: number } {
  const pct = (v: number, total: number) => Math.round(Math.min(100, Math.max(0, (v / total) * 100)) * 100) / 100;
  return { x: pct(box.x + box.width / 2, w), y: pct(box.y + box.height / 2, h) };
}
