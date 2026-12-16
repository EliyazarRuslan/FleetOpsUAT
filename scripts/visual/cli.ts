import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { root, start, stop } from './service';

// Must precede loading the sidebar registry, matching the isolated server.
process.env.NEXT_PUBLIC_PREOPEN_QC_ENABLED = '1';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'start' && !args.length) return start();
  if (command === 'stop' && !args.length) return stop();
  if (!['compare', 'capture', 'drive'].includes(command)) throw Error('Expected start, stop, drive, capture or compare');
  // Keep the server's private state separate from shareable evidence.
  const output = path.resolve(process.env.VISUAL_OUTPUT || root);
  fs.mkdirSync(output, { recursive: true, mode: 0o700 });
  const dir = fs.mkdtempSync(path.join(output, command + '-'));
  console.log(dir);
  if (command === 'compare') {
    const { values, positionals } = parseArgs({ args, options: {
      threshold: { type: 'string' }, map: { type: 'string', multiple: true },
    }, allowPositionals: true });
    if (positionals.length !== 2) throw Error('Expected before and after directories');
    const { compare } = await import('./compare');
    return compare(positionals[0], positionals[1], dir, Number(values.threshold ?? 0), values.map);
  }
  const { values } = parseArgs({ args, options: {
    screen: { type: 'string' }, theme: { type: 'string' }, width: { type: 'string' },
    'legacy-palette': { type: 'string' }, mode: { type: 'string' }, 'report-only': { type: 'boolean' },
  } });
  const { capture } = await import('./capture');
  await capture(dir, values, command === 'drive');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
