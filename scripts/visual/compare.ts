import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

function inventory(dir: string): string[] {
  const { complete, files } = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  if (complete !== true || !Array.isArray(files) || !files.length || new Set(files).size !== files.length ||
      files.some(file => typeof file !== 'string' || !/^[a-z0-9_-]+$/i.test(file))) {
    throw Error('Incomplete or invalid capture: ' + dir);
  }
  return files.sort();
}

export async function difference(before: string, after: string, output: string) {
  const [a, b] = await Promise.all([before, after].map(file =>
    sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
  const { width, height } = a.info;
  if (width !== b.info.width || height !== b.info.height) throw Error('Dimensions changed: ' + before);
  const mask = Buffer.alloc(width * height * 3);
  let pixels = 0;
  for (let i = 0, j = 0; i < a.data.length; i += 4, j += 3) {
    if (a.data.readUInt32LE(i) !== b.data.readUInt32LE(i)) {
      pixels++;
      mask[j] = mask[j + 2] = 255;
    } else {
      const gray = (a.data[i] + a.data[i + 1] + a.data[i + 2]) / 6;
      mask[j] = mask[j + 1] = mask[j + 2] = gray;
    }
  }
  if (pixels) await sharp(mask, { raw: { width, height, channels: 3 } }).png().toFile(output);
  return { pixels, total: width * height };
}

export async function compare(before: string, after: string, out: string, threshold: number) {
  if (!Number.isSafeInteger(threshold) || threshold < 0) throw Error('Threshold must be a nonnegative pixel count');
  const files = inventory(before);
  if (JSON.stringify(files) !== JSON.stringify(inventory(after))) throw Error('Different capture sets');
  const rows = ['# Pixel comparison', '', 'Before ' + before, '', 'After ' + after, '',
    'Allowed changed pixels per image ' + threshold, '', '| Image | Changed | Total | Diff |', '|---|---:|---:|---|'];
  let changed = 0, failed = 0;
  for (const file of files) {
    const png = file + '.png';
    const { pixels, total } = await difference(path.join(before, png), path.join(after, png), path.join(out, png));
    if (pixels) changed++;
    if (pixels > threshold) failed++;
    const row = '| ' + file + ' | ' + pixels + ' | ' + total + ' | ' + (pixels ? '[diff](' + png + ')' : '—') + ' |';
    rows.push(row);
    console.log(row);
  }
  const summary = files.length + ' compared, ' + changed + ' changed, ' + failed + ' above threshold';
  fs.writeFileSync(path.join(out, 'index.md'), [...rows, '', summary, ''].join('\n'));
  console.log(summary, out);
  if (failed) process.exitCode = 1;
}
