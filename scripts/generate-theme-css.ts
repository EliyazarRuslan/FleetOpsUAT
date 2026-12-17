import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildThemeCss, buildThemePreviewsSource } from '../src/lib/theme/build';

function writeGenerated(output: string, source: string) {
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, source, 'utf8');
  process.stdout.write(`Wrote ${output}\n`);
}

writeGenerated('src/app/theme/themes.generated.css', buildThemeCss());
writeGenerated('src/lib/theme/previews.generated.ts', buildThemePreviewsSource());
