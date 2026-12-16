import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildThemeCss } from '../src/lib/theme/build';

const output = 'src/app/theme/themes.generated.css';
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, buildThemeCss(), 'utf8');
process.stdout.write(`Wrote ${output}\n`);
