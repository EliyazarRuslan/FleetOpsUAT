import { describe, expect, it, vi } from 'vitest';
import { cssRules, fadedDisabledRules, scanScope } from './scan';

// Exercise the real directory walker without writing fixtures into src/.
const files: Record<string, string> = {
  'src/components/ui/control.tsx': [
    '  hit /*polish-allow:sample this is inline */',
    '// polish-allow:sample see reason above',
    'hit',
    '  hit  ',
    'hit // polish-allow:sample-other unrelated',
  ].join('\n'),
  'src/components/ui/control.test.tsx': 'hit',
  'src/components/layout/styles.css': '@media screen { .hit { /* gone */ opacity: .5; } }',
  'src/components/layout/helpers.ts': 'hit',
  'src/components/mobile/page.tsx': 'hit',
  'src/components/runner/page.tsx': 'hit',
  'src/components/other/page.tsx': 'hit',
  'src/app/(dashboard)/page.tsx': 'hit',
  'src/app/m/page.tsx': 'hit',
  'src/app/other/page.css': 'hit',
  'src/app/root.css': '.hit {}',
  'src/app/disabled.css': '.faded:disabled { opacity: .5 !important; } .solid:disabled { opacity: 1 !important; }',
  'src/app/fade.css': '.pct:disabled {opacity: 50%} .apply[aria-disabled=true] {@apply opacity-50;} .full:disabled {opacity: 100%}',
  'src/components/reasons.ts': '// polish-allow:sample two words\noops\noops /* polish-allow:sample */',
  'src/app/root.ts': 'hit',
  'src/app/root.test.css': '.hit {}',
  'src/app/flat/page.css': '.hit {}',
  'src/app/theme/page.ts': 'hit',
};

vi.mock('node:fs', async (importOriginal) => ({
  ...await importOriginal<typeof import('node:fs')>(),
  readFileSync: (file: string) => files[file],
  readdirSync: (dir: string) => {
    const paths = Object.keys(files).filter((file) => file.startsWith(dir + '/'));
    const names = new Set(paths.map((path) => path.slice(dir.length + 1).split('/')[0]));
    return [...names].map((name) => ({
      name,
      isFile: () => dir + '/' + name in files,
      isDirectory: () => !(dir + '/' + name in files),
    }));
  },
}));

describe('scanScope', () => {
  it('honours only the matching inline or preceding marker, skips tests, and includes layout', () => {
    expect(scanScope('kit', /hit/g, 'sample')).toEqual([
      'src/components/layout/helpers.ts:1: hit',
      'src/components/layout/styles.css:1: ' + files['src/components/layout/styles.css'],
      'src/components/ui/control.tsx:4: hit',
      'src/components/ui/control.tsx:5: hit // polish-allow:sample-other unrelated',
    ]);
  });

  it('rejects missing and short reasons', () => {
    expect(scanScope('dashboard', /oops/, 'sample')).toHaveLength(2);
  });

  it('includes only dashboard roots, top-level app CSS and non-mobile, non-runner components', () => {
    expect(scanScope('dashboard', /hit/, 'sample').map((line) => line.split(':')[0])).toEqual([
      'src/app/(dashboard)/page.tsx', 'src/app/flat/page.css', 'src/app/root.css', 'src/app/theme/page.ts',
      'src/components/layout/helpers.ts', 'src/components/layout/styles.css', 'src/components/other/page.tsx',
      'src/components/ui/control.tsx', 'src/components/ui/control.tsx',
    ]);
  });
});

it('flattens media rules and removes CSS comments', () => {
  expect(cssRules('kit')).toEqual([
    { file: 'src/components/layout/styles.css', selector: '.hit', body: 'opacity: .5;' },
  ]);
});

it('reports a disabled fade with !important but allows full opacity', () => {
  expect(fadedDisabledRules('dashboard')).toEqual([
    'src/app/disabled.css: .faded:disabled', 'src/app/fade.css: .pct:disabled', 'src/app/fade.css: .apply[aria-disabled=true]',
  ]);
});
