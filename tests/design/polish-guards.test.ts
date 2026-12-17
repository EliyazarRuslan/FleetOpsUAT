import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import { compile } from 'tailwindcss';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { TD } from '../../src/components/ui/table/tableClasses';
import { allowed, cssRules, fadedDisabledRules, fadedUtility, scanScope, scopeLines } from './scan';

// Pay the filesystem cost once, outside the individual guard timeouts.
beforeAll(() => {
  scopeLines('dashboard');
  scopeLines('kit');
}, 30_000);

// Start at the disabled variant so preceding variants (e.g. hover:) are immaterial.
const disabledVariant = /(?:disabled(?:\/[\w-]+)?|(?:aria|data)-\[disabled(?:=true)?\]|\[&:disabled\]):(?:[^\s'"`{}:]+:)*!?/;
const disabledOpacity = new RegExp(disabledVariant.source + 'opacity-');
const paleInk = /text-(?:(?:neutral|slate|gray|stone|zinc)-[1-4]00\b|\[var\(--color-neutral-[1-4]00\)\]|(?:ink|(?:neutral|slate|gray|stone|zinc)-\d+|\[var\(--color-ink\)\])\/(?:\d{1,2}\b|\[0?\.\d+\]))/;
const disabledInk = new RegExp(disabledVariant.source + paleInk.source);

describe('disabled controls are never faded (dashboard)', () => {
  it('recognises stacked disabled variants without crossing class boundaries', () => {
    for (const prefix of ['disabled:hover:', 'hover:disabled:', 'aria-disabled:', 'group-disabled:', 'group-disabled/switch:', 'peer-disabled:', 'has-disabled:', 'data-[disabled]:focus:hover:', 'aria-[disabled=true]:', 'data-[disabled=true]:', '[&:disabled]:']) {
      expect(prefix + 'opacity-50').toMatch(disabledOpacity);
    }
    expect('disabled:bg-disabled-bg hover:opacity-80').not.toMatch(disabledOpacity);
  });
  it('no disabled:opacity utility', () => {
    expect(scanScope('dashboard', disabledOpacity, 'disabled-fade')).toEqual([]);
  });
  it('no pale disabled ink', () => {
    expect(scanScope('dashboard', disabledInk, 'disabled-fade')).toEqual([]);
  });
  it('recognises pale ink on disabled variants', () => {
    for (const token of ['disabled:text-neutral-200', 'disabled:text-slate-400', 'disabled:text-ink/40', 'aria-disabled:text-neutral-400']) {
      expect(token).toMatch(disabledInk);
    }
  });
});

it('keeps the earnings delta percentage at full contrast', () => {
  const source = readFileSync('src/components/incentives/time-record/EarningsPulse.tsx', 'utf8');
  expect(source).toContain('delta.pct');
  expect(source).not.toMatch(fadedUtility);
});

it('dashboard text uses accent ink instead of fill-only utilities', () => {
  const fill = /(?<![\w-])text-(?:primary(?:-(?:dark|hover|light|lighter|50|100))?(?![\w-])|\[var\(--(?:color-primary(?:-(?:dark|hover|light|lighter|50|100))?|ds-accent(?:-(?:hover|fill|wash|subtle|grad-[12]))?)\)\])/;
  for (const value of ['text-primary-dark', 'hover:text-primary', 'text-[var(--color-primary-dark)]', 'text-[var(--ds-accent-fill)]']) {
    expect(value).toMatch(fill);
  }
  expect('text-primary-accessible text-primary-on-dark text-[var(--ds-accent-text)]').not.toMatch(fill);
  const hits: string[] = [];
  for (const [file, lines] of scopeLines('dashboard')) {
    if (!/\.tsx?$/.test(file) || !lines.some(line => fill.test(line))) continue;
    const tree = ts.createSourceFile(file, lines.join('\n'), ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      if ((ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) && fill.test(node.text)) {
        // SVG currentColor, decorative arrows and checkbox ticks are not labels.
        const tag = ts.findAncestor(node, n => ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n));
        if (!node.text.includes('text-primary-dark') && tag && (ts.isJsxOpeningElement(tag) || ts.isJsxSelfClosingElement(tag))) {
          if (/^(?:svg|\w+Icon)$/.test(tag.tagName.getText())) return;
          if (tag.tagName.getText() === 'input' && /type="checkbox"/.test(tag.getText())) return;
          if (tag.tagName.getText() === 'span' && /<span aria-hidden\s/.test(tag.getText())) return;
        }
        hits.push(file + ':' + (tree.getLineAndCharacterOfPosition(node.getStart()).line + 1));
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  const cssFill = /(?:^|;\s*)color:\s*var\(\s*--(?:color-primary(?:-(?:dark|hover|light|lighter|50|100))?|ds-accent(?:-(?:hover|fill|wash|subtle|grad-[12]))?)\s*[,)]/;
  expect('color: var(--ds-accent);').toMatch(cssFill);
  expect('border-color: var(--color-primary); color: var(--ds-accent-text);').not.toMatch(cssFill);
  for (const { file, selector, body } of cssRules('dashboard', rule => {
    // Mobile help steps and legacy field controls never render in the dashboard.
    if (rule.selector === '.guide-num') return false;
    return rule.parent?.type !== 'rule' || rule.parent.selector !== 'body:not(:has(.dashboard-theme))';
  })) {
    if (cssFill.test(body) || fill.test(body)) hits.push(file + ': ' + selector);
  }
  expect(hits).toEqual([]);
});

const weakFocus = /(?<!not-)focus(?:-visible|-within)?:(?:[^\s'"`{}:]+:)*!?(?:ring|outline)-(?:offset-white|primary\b|(?:amber|yellow)-|\[[^\]]*--(?:color-primary|ds-accent)|[^\s'"`]+\/(?:\d{1,2}\b|\[0?\.\d+\]))/;

function missingRing(classes: string) {
  if (!/\bfocus(?:-visible)?:(?:[^\s:]+:)*!?outline-none\b/.test(classes)) return false;
  return !['ring', 'outline'].some(mark =>
    new RegExp('\\bfocus(?:-visible)?:' + mark + '-(?:[2-9]|[1-9]\\d+)(?:\\s|$)').test(classes) &&
    new RegExp('\\bfocus(?:-visible)?:' + mark + '-(?:ink|focus)(?:\\s|$)').test(classes));
}

describe('focus ring (dashboard)', () => {
  it('requires a visible replacement when suppressing outlines', () => {
    for (const cls of ['focus:outline-none', 'focus-visible:hover:outline-none',
      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400']) {
      expect(missingRing(cls)).toBe(true);
    }
    expect(missingRing('focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink')).toBe(false);
    const hits: string[] = [];
    for (const [file, lines] of scopeLines('dashboard')) {
      if (!/\.tsx?$/.test(file) || !lines.some(line => line.includes('outline-none'))) continue;
      const tree = ts.createSourceFile(file, lines.join('\n'), ts.ScriptTarget.Latest, true);
      function visit(node: ts.Node) {
        if ((ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) && missingRing(node.text)) {
          const composite = ts.findAncestor(node, parent => ts.isJsxElement(parent) &&
            /\bcontrol-composite\b/.test(parent.openingElement.getText()));
          if (!composite) hits.push(file + ':' + (tree.getLineAndCharacterOfPosition(node.getStart()).line + 1));
        }
        ts.forEachChild(node, visit);
      }
      visit(tree);
    }
    expect(hits).toEqual([]);
  });
  it('no accent, faded ring or white ring offset', () => {
    for (const token of ['focus-within:ring-[var(--color-primary)]', 'focus-visible:outline-primary', 'focus:ring-amber-400', 'focus:ring-ink/40', 'focus-visible:hover:ring-primary', 'focus-visible:outline-[var(--ds-accent)]']) {
      expect(token).toMatch(weakFocus);
    }
    expect('not-focus-visible:hover:ring-[var(--color-primary)]').not.toMatch(weakFocus);
    expect(scanScope('dashboard', weakFocus, 'focus-ring')).toEqual([]);
  });
});
describe('CSS never fades a disabled control', () => {
  it('no :disabled rule with opacity below 1', () => {
    expect(fadedDisabledRules('dashboard')).toEqual([]);
  });
});

describe('dashboard chrome', () => {
  // Match utility names and CSS variables, leaving theme IDs in the picker alone.
  const legacy = /(?:--color-|[\w-]+-)(?:charcoal|sidebar)\b|\bsidebar-/;

  it('keeps fixed dark surfaces and old sidebar utilities out of layout', () => {
    const layout = scopeLines('kit').filter(([file]) => file.startsWith('src/components/layout/'));
    expect(layout.length).toBeGreaterThan(0);
    expect(layout.flatMap(([file, lines]) =>
      lines.flatMap((line, i) => legacy.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : []),
    )).toEqual([]);
  });

  it('uses independent chrome and header colours in the global shell rules', () => {
    const css = postcss.parse(readFileSync('src/app/globals.css', 'utf8'));
    const rules = new Map<string, string>();
    css.walkRules(/\.dashboard-(?:shell|header)\b/, rule => {
      rules.set(rule.selector, rule.toString());
      expect.soft(rule.toString(), rule.selector).not.toMatch(legacy);
    });
    expect(rules.get('.dashboard-shell')).toContain('var(--ds-chrome-bg)');
    expect(rules.get('.dashboard-shell .nav-search')).toContain('var(--ds-chrome-border)');
    const active = rules.get('.dashboard-shell .nav-link[aria-current="page"]');
    expect(active).toContain('var(--ds-chrome-active-bg)');
    expect(active).toContain('var(--ds-chrome-active-text)');
    expect(rules.get('.dashboard-header')).toContain('var(--ds-header-bg)');
    expect(rules.get('.dashboard-header :focus-visible')).toContain('var(--ds-header-focus)');
    const surfaceFocus = [...rules.entries()].find(([selector]) =>
      selector.includes('.dashboard-header :is(.account-menu, [data-theme-panel], .page-search) :focus-visible'));
    expect(surfaceFocus?.[1])
      .toContain('var(--color-focus)');
    expect(readFileSync('src/components/layout/topbar/PageSearch.tsx', 'utf8')).toContain('page-search');
  });
});

describe('global CSS hygiene', () => {
  const css = postcss.parse(readFileSync('src/app/globals.css', 'utf8'));

  it('reduced motion stops animations and transitions everywhere', () => {
    const resets = css.nodes.flatMap(node =>
      node.type === 'atrule' && node.name === 'media' && node.params === '(prefers-reduced-motion: reduce)' && node.nodes
        ? node.nodes.filter(rule => rule.type === 'rule' && rule.selector === '*, *::before, *::after')
        : []);
    expect(resets).toHaveLength(1);
    const block = resets[0].toString();
    expect(block).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(block).toMatch(/animation-iteration-count:\s*1\s*!important/);
    expect(block).toMatch(/transition-duration:\s*0s\s*!important/);
    expect(block).toMatch(/scroll-behavior:\s*auto\s*!important/);
    expect(block).not.toMatch(/\.dashboard-theme/);
  });

  it('sets tap behavior in the base layer so gesture utilities take precedence', () => {
    const selector = ':where(a, button, input, select, textarea, [role="button"])';
    const layers: string[] = [];
    css.walkRules(selector, rule => {
      const parent = rule.parent;
      layers.push(parent?.type === 'atrule' && parent.name === 'layer' ? parent.params : 'unlayered');
      expect(rule.toString()).toMatch(/touch-action:\s*manipulation;/);
    });
    expect(layers).toEqual(['base']);
  });

  it('shows the guide card underline without motion for reduced-motion hover', () => {
    const guide = postcss.parse(readFileSync('src/app/guide/guide-pages.css', 'utf8'));
    const cues: string[] = [];
    guide.walkRules('.ug-card:hover::before', rule => {
      if (rule.parent?.type === 'atrule' && rule.parent.params === '(prefers-reduced-motion: reduce) and (hover: hover)') {
        rule.walkDecls('transform', decl => { cues.push(decl.value); });
      }
    });
    expect(cues).toEqual(['none']);
  });

  it('gates custom hover motion behind reduced-motion preferences', () => {
    const unsafe = (rule: postcss.Rule) => {
      let hover = false;
      for (let p: postcss.Node | undefined = rule; p; p = p.parent) {
        if (p.type === 'rule' && /:hover\b/.test((p as postcss.Rule).selector)) hover = true;
        if (p.type === 'atrule' && (p as postcss.AtRule).name === 'media'
          && /\(prefers-reduced-motion:\s*no-preference\)/.test((p as postcss.AtRule).params)) return false;
      }
      return hover;
    };
    const rules = [...cssRules('dashboard', unsafe), ...cssRules('guide', unsafe)];
    expect(rules.filter(r => /(?:^| )(?:transform|translate|scale|animation): (?!none\b)/.test(r.body))).toEqual([]);
  });

  it('hover motion only where hover exists', async () => {
    // Tailwind gates both hover and group-hover unless a stylesheet redefines the variant.
    for (const [file, lines] of scopeLines('dashboard')) {
      if (file.endsWith('.css')) expect(lines.join('\n'), file).not.toMatch(/@custom-variant\s+hover\b/);
    }
    const compiler = await compile('@tailwind utilities;');
    const utilities = postcss.parse(compiler.build(['hover:scale-110', 'group-hover:translate-x-[2px]']));
    const guarded: string[] = [];
    utilities.walkDecls(/^(scale|translate)$/, decl => {
      expect(decl.parent).toMatchObject({ type: 'atrule', name: 'media', params: '(hover: hover)' });
      guarded.push(decl.prop);
    });
    expect(guarded.sort()).toEqual(['scale', 'translate']);
  });
});

// These rules have no class in any component, so deleting one breaks nothing
// that a render test can see. Composite controls (search, multi-select) hide
// their inner rings and rely on the wrapper rule for their only focus
// indicator; the legacy block keeps /m, /q, /r, /j, /v and login on today's
// look (spec: "keep today's look") while the kit changes underneath them.
describe('global rules the kit depends on', () => {
  const css = readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8').replace(/\s+/g, ' ');
  it('locked native controls get the dashboard fill, ink and cursor without caller styling', () => {
    expect(css).toContain('body:has(.dashboard-theme) [data-locked="true"] > .kit-text-field { background-color: var(--color-muted-bg); color: var(--color-ink); cursor: default; }');
  });

  it('composite controls keep a wrapper focus outline', () => {
    expect(css).toMatch(/\.control-composite:focus-within:has\(:focus-visible\) \{ outline: 2px solid var\(--color-focus\); outline-offset: 2px; \}/);
    expect(css).toContain('.control-composite:focus-within :focus-visible { outline: none; box-shadow: none; }');
  });

  // Non-dashboard overrides are covered by src/app/legacyControls.test.ts.
});

it('keeps dashboard text and placeholders at a readable tier', () => {
  expect(scanScope('dashboard', paleInk, 'text-400')).toEqual([]);
  const rules = cssRules('dashboard', rule => rule.parent?.type !== 'rule' || rule.parent.selector !== 'body:not(:has(.dashboard-theme))');
  expect(rules.filter(r => /(?:^| )color: var\(--color-neutral-[1-4]00\)/.test(r.body))).toEqual([]);
});

// Check whole class tokens only. In particular, JSX boolean props and prose
// can have spaces on both sides of "uppercase" too.
const uppercaseToken = /(?:^|[\s"'`:!])uppercase(?=$|[\s"'`!;])/;
const cssOrTracking = /text-transform:\s*uppercase\b|@apply[^;}]*\buppercase\b|tracking-(?:eyebrow|label|section|wide|wider|widest)\b|tracking-\[|letter-spacing:\s*(?:\d*\.\d*[1-9]|\d*[1-9]\d*|var\()/;
const pageTitle = /(?:^|\s)page-title(?:\s|$)/;

function hasPageTitle(node: ts.Node): boolean {
  if (ts.isStringLiteralLike(node)) return pageTitle.test(node.text);
  if (ts.isJsxExpression(node)) return !!node.expression && hasPageTitle(node.expression);
  if (ts.isCallExpression(node) && /^(cn|clsx)$/.test(node.expression.getText())) {
    return node.arguments.some(hasPageTitle);
  }
  if (ts.isTemplateExpression(node)) {
    // A substitution alongside a token may change the class name.
    return pageTitle.test([node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join('#'));
  }
  return false;
}

function missingPageTitles(file: string, lines: readonly string[]) {
  const source = lines.join('\n');
  const missing: string[] = [];
  if (!/<h1\b/.test(source)) return missing;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node) {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText() === 'h1') {
      const line = tree.getLineAndCharacterOfPosition(node.getStart()).line;
      const value = node.attributes.properties.filter(ts.isJsxAttribute)
        .find((a) => a.name.getText() === 'className')?.initializer;
      if (!allowed(lines[line], 'page-title') && !allowed(lines[line - 1] ?? '', 'page-title') && !(value && hasPageTitle(value))) {
        missing.push(file + ':' + (line + 1));
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return missing;
}

function uppercaseClassLines(file: string, source: string) {
  const hits = new Set<number>();
  if (!uppercaseToken.test(source)) return hits;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node) {
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      const text = node.getText();
      if (!uppercaseToken.test(text)) return;
      const context = ts.findAncestor(node, (parent) =>
        ts.isJsxAttribute(parent) || ts.isCallExpression(parent) || ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent));
      const isClass = context && (ts.isCallExpression(context)
        ? /^(cn|clsx|cx|twMerge|cva)$/.test(context.expression.getText())
        : /class|cls|style/i.test(context.name.getText()));
      // Class constants can have arbitrary names, e.g. SECTION_HEADING.
      const classList = /\b(?:text|font|bg|tracking|p[xy]?|m[xy]?)-|:uppercase\b/.test(text) || node.text === 'uppercase';
      if (isClass || (classList && !ts.isJsxAttribute(context ?? node))) {
        const start = tree.getLineAndCharacterOfPosition(node.getStart()).line;
        text.split('\n').forEach((line, i) => {
          if (uppercaseToken.test(line)) hits.add(start + i + 1);
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return hits;
}

describe('casing and type', () => {
  it('distinguishes class tokens and CSS values from identifiers and prose', () => {
    for (const token of ['uppercase', 'md:uppercase', '[&_input]:uppercase', 'font-bold uppercase text-xs', '!uppercase', 'md:!uppercase', 'uppercase!']) {
      expect(token).toMatch(uppercaseToken);
      expect([...uppercaseClassLines('test.tsx', '<p className="' + token + '" />')]).toEqual([1]);
    }
    expect('tracking-[0.1em]').toMatch(cssOrTracking);
    expect('letter-spacing: 0.1em;').toMatch(cssOrTracking);
    expect('letter-spacing: normal;').not.toMatch(cssOrTracking);
    expect('text-transform: uppercase;').toMatch(cssOrTracking);
    expect('@apply font-bold uppercase;').toMatch(cssOrTracking);
    expect([...uppercaseClassLines('test.tsx', [
      "const header = cn('uppercase', extra);",
      '<p className={`uppercase ${extra}`} />;',
      "const SECTION_HEADING = 'font-bold uppercase';",
    ].join('\n'))]).toEqual([1, 2, 3]);
    expect([...uppercaseClassLines('test.tsx', [
      'interface Props { uppercase?: boolean }',
      'const { uppercase, label } = props;',
      'const options = { uppercase };',
      'const name = value.toUpperCase();',
      '<Field uppercase={enabled} />;',
      '<Field uppercase label="Names stored in uppercase only" />;',
      '<p>Names are stored in uppercase and renames cascade.</p>;',
      '<Field className={uppercase ? "bold" : ""} />;',
    ].join('\n'))]).toEqual([]);
  });

  it('no uppercase and no widened tracking on labels, headers, eyebrows or buttons', () => {
    const locationOf = (hit: string) => hit.split(':').slice(0, 2).join(':');
    const hits = new Set(scanScope('dashboard', cssOrTracking, 'uppercase').map(locationOf));
    const candidates = new Set(scanScope('dashboard', uppercaseToken, 'uppercase').map(locationOf));
    for (const [file, lines] of scopeLines('dashboard')) {
      if (!/\.tsx?$/.test(file)) continue;
      for (const line of uppercaseClassLines(file, lines.join('\n'))) {
        const location = file + ':' + line;
        if (candidates.has(location)) hits.add(location);
      }
    }
    expect([...hits]).toEqual([]);
  }, 30_000);

  it('requires a complete page-title token on the H1 itself, including multiline tags', () => {
    expect(missingPageTitles('sample.tsx', [
      '<>',
      '<h1>Missing class</h1>',
      '<h1',
      '  className="other-page-title"><span className="page-title" /></h1>',
      '<h1 className={cn("text-xl", extra)} />',
      '<h1 className={`page-title${suffix}`} />',
      '<h1 className="page-title m-0" />',
      '<h1 className={cn(extra, "page-title")} />',
      '<h1 className={clsx("page-title", extra)} />',
      '<h1',
      '  className={`${extra} page-title`} />',
      '{/* polish-allow:page-title Fullscreen kiosk title. */}',
      '<h1 />',
      '<h1 /> {/* polish-allow:page-title Fullscreen kiosk title. */}',
      '{/* polish-allow:uppercase Fullscreen kiosk title. */}',
      '<h1 />',
      '</>',
    ])).toEqual(['sample.tsx:2', 'sample.tsx:3', 'sample.tsx:5', 'sample.tsx:6', 'sample.tsx:16']);
  });

  it('page titles use the page-title rule', () => {
    const missing = scopeLines('dashboard').flatMap(([file, lines]) =>
      file.endsWith('.tsx') ? missingPageTitles(file, lines) : []);
    expect(missing).toEqual([]);
  }, 30_000);
});

describe('dashboard touch targets', () => {
  const source = readFileSync('src/app/globals.css', 'utf8');
  const css = postcss.parse(source);

  it('expands compact hit areas without overriding absolute positioning or visual sizes', () => {
    const hits: postcss.Rule[] = [];
    css.walkRules('body:has(.dashboard-theme) .touch-hit::after', rule => { hits.push(rule); });
    expect(hits).toHaveLength(1);
    expect(hits[0].parent).toMatchObject({ name: 'media', params: '(max-width: 767px), (pointer: coarse)' });
    expect(hits[0].nodes).toMatchObject([
      { prop: 'content', value: '""' },
      { prop: 'position', value: 'absolute' },
      { prop: 'inset', value: 'min(0px, 50% - 1.375rem)' },
    ]);
    expect(source).toMatch(/@layer base\s*\{\s*body:has\(\.dashboard-theme\) \.touch-hit\s*\{\s*position: relative;/);
  });

  it('gives only opted-in plain targets a phone floor', () => {
    css.walkDecls(/^min-(block-size|inline-size|width|height)$/, decl => {
      if (decl.parent?.type === 'rule') expect(decl.parent.selector).not.toMatch(/\.interactive\b|\.touch-hit\b/);
    });
    const selector = 'body:has(.dashboard-theme) .dashboard-touch';
    const matches: postcss.Rule[] = [];
    css.walkRules(selector, rule => { matches.push(rule); });
    expect(matches).toHaveLength(1);
    expect(matches[0].parent).toMatchObject({ type: 'atrule', name: 'media', params: '(max-width: 767px), (pointer: coarse)' });
    expect(matches[0].nodes).toMatchObject([
      { prop: 'min-block-size', value: '2.75rem' },
      { prop: 'min-inline-size', value: '2.75rem' },
    ]);
  });

  it('includes body portals in the dashboard variant and both phone floors', () => {
    expect(source).toContain('@custom-variant dashboard (body:has(.dashboard-theme) &);');
    expect(source).toMatch(/^\s*body:has\(\.dashboard-theme\) :is\(\.dashboard-control,/m);
    expect(source).toMatch(/^\s*body:has\(\.dashboard-theme\) :is\(\[role="combobox"\],/m);
  });

  it.each([
    ['(max-width: 767px), (pointer: coarse)', 'body:has(.dashboard-theme) :is(.dashboard-control, .dashboard-button, [role="option"], [data-toolbar] :is(button, a))', 'min-block-size', '2.75rem'],
    ['(max-width: 767px), (pointer: coarse)', 'body:has(.dashboard-theme) :is(.dashboard-button, button.dashboard-control, [data-toolbar] :is(button, a))', 'min-inline-size', '2.75rem'],
    ['(max-width: 767px)', 'body:has(.dashboard-theme) :is([role="combobox"], input.dashboard-control, select.dashboard-control, textarea.dashboard-control, input.kit-text-field, textarea.kit-text-field)', 'font-size', '16px'],
  ])('keeps %s above utilities with only the intended declaration', (media, selector, prop, value) => {
    const matches: string[] = [];
    css.walkRules(selector, rule => {
      expect(rule.parent).toMatchObject({ type: 'atrule', name: 'media', params: media });
      expect(rule.parent?.parent).toBe(css);
      expect(rule.nodes).toMatchObject([{ type: 'decl', prop, value }]);
      matches.push(rule.selector);
    });
    expect(matches).toEqual([selector]);
  });

  it('reserves scroll space for the floating assistant in dashboard main', () => {
    const values: string[] = [];
    css.walkRules('.dashboard-theme main', rule => {
      rule.walkDecls('scroll-padding-bottom', decl => { values.push(decl.value); });
    });
    expect(values).toContain('calc(var(--floating-bubble-gap) + 4rem)');
  });
});

describe('theme picker', () => {
  const picker = postcss.parse(readFileSync('src/app/theme/picker.css', 'utf8'));

  it('keeps native radios over the whole tile and honours hidden panels', () => {
    const radios: string[] = [];
    picker.walkRules(/\.tp-radio\b(?!:)/, rule => { radios.push(rule.toString()); });
    const input = radios.join(' ');
    expect(input).toMatch(/position:\s*absolute;/);
    expect(input).toMatch(/opacity:\s*0;/);
    expect(input).toMatch(/inset:\s*0;/);
    expect(input).not.toMatch(/display:\s*none|visibility:\s*hidden/);
    expect(picker.toString()).toMatch(/\[data-theme-panel\]\[hidden\]\s*\{\s*display:\s*none\s*!important;/);
  });

  it('keeps the selection ring separate from the focus outline', () => {
    const selected: string[] = [];
    picker.walkRules(/:checked/, rule => { selected.push(rule.toString()); });
    expect(selected.join(' ')).not.toContain('--ds-accent');
    const tile = picker.nodes.find(rule => rule.type === 'rule' && rule.selector === '.tp-radio:checked + .tp-tile');
    expect(tile?.toString()).toContain('box-shadow: 0 0 0 2px var(--ds-text-primary)');
  });

  it.each(['mode', 'tile'])('shows a dashed focus outline on each %s radio', kind => {
    const selector = '.tp-radio:focus-visible + .tp-' + kind;
    const rule = picker.nodes.find(node => node.type === 'rule' && node.selector === selector);
    expect(rule?.toString()).toContain('outline: 2px dashed var(--ds-focus)');
    if (kind === 'tile') expect(rule?.toString()).toContain('outline-offset: 4px');
  });

  it('uses system colours for selection and focus in forced-colour mode', () => {
    const forced: string[] = [];
    picker.walkAtRules('media', rule => {
      if (rule.params === '(forced-colors: active)') forced.push(rule.toString());
    });
    expect(forced.join(' ')).toMatch(/:checked[^{]*\{[^}]*Highlight/);
    expect(forced.join(' ')).toMatch(/:focus-visible[^{]*\{[^}]*CanvasText/);
  });
});

describe('dashboard look signatures', () => {
  const globals = postcss.parse(readFileSync('src/app/globals.css', 'utf8'));

  it('scopes every signature selector to a named look', () => {
    expect(globals.toString()).toContain('@import "./theme/signatures.css"');
    const css = postcss.parse(readFileSync('src/app/theme/signatures.css', 'utf8'));
    const looks = new Set<string>();
    css.walkRules(rule => {
      for (const selector of rule.selectors) {
        const match = /^html\[data-theme='([\w-]+)'\]/.exec(selector);
        expect(match, selector).toBeTruthy();
        if (match) looks.add(match[1]);
      }
    });
    expect(looks).toEqual(new Set(['materialist', 'vault', 'pink']));
  });

  it('keeps the subgrid hover visible above Pink’s important table header wash', () => {
    const css = postcss.parse(readFileSync('src/app/theme/signatures.css', 'utf8'));
    const selector = "html[data-theme='pink'] .dashboard-theme .subgrid-panel thead th:hover";
    const hover: postcss.Declaration[] = [];
    css.walkRules(selector, rule => {
      rule.walkDecls('background', decl => { hover.push(decl); });
    });
    expect(hover).toMatchObject([{ value: 'var(--ds-subgrid-head-hover)', important: true }]);
  });

  it('uses only tokens or mixes of tokens for signature colours', () => {
    const css = postcss.parse(readFileSync('src/app/theme/signatures.css', 'utf8'));
    css.walkDecls(decl => {
      const value = decl.value
        .replace(/var\(--ds-[\w-]+\)/g, 'TOKEN')
        .replace(/color-mix\(in srgb, TOKEN \d+%, TOKEN\)/g, 'TOKEN');
      expect(value, decl.toString()).toMatch(/^(?:none|0|\d+px|(?:1px solid )?TOKEN)$/);
    });
  });

  it('loads Fraunces from the local font file only through CSS', () => {
    expect(globals.toString()).toContain('@import "./theme/fonts.css"');
    const fonts = readFileSync('src/app/theme/fonts.css', 'utf8');
    expect(fonts).not.toMatch(/http/i);
    expect(fonts).toMatch(/@font-face\s*\{[^}]*font-family: 'Fraunces';[^}]*src: url\('\.\.\/fonts\/Fraunces-latin\.woff2'\) format\('woff2'\);/);
    expect(fonts).toContain('font-weight: 100 900');
    expect(fonts).toContain('font-display: swap');
    expect(fonts).toContain("--font-fraunces: 'Fraunces'");
    expect(readFileSync('src/app/layout.tsx', 'utf8')).not.toMatch(/fraunces/i);
  });

  it('uses the look display family for dashboard titles and signature values', () => {
    const families: string[] = [];
    globals.walkRules('.dashboard-theme', rule => {
      rule.walkDecls('--font-display', decl => { families.push(decl.value); });
    });
    expect(families).toEqual(['var(--ds-font-display)']);
    const titles = '.dashboard-theme :is(.page-title, .crm-page-title, .signature-value)';
    globals.walkRules(titles, rule => {
      rule.walkDecls('font-family', decl => { families.push(decl.value); });
    });
    expect(families).toEqual(['var(--ds-font-display)', 'var(--font-display)']);
    globals.walkRules(/\.signature-value\b/, rule => {
      rule.walkDecls('font-family', decl => { expect(decl.value).toBe('var(--font-display)'); });
    });
  });

  it('applies the row floor to default kit cells on selected looks and excludes cc-table density', () => {
    expect(TD.split(' ')).toContain('kit-table-cell');
    const selector = 'html[data-theme] .dashboard-theme table.text-sm:not(.cc-table) > tbody > tr > .kit-table-cell';
    const heights: string[] = [];
    const aliases = postcss.parse(readFileSync('src/app/theme/aliases.css', 'utf8'));
    aliases.walkRules(selector, rule => {
      rule.walkDecls(/^(min-)?height$/, decl => { heights.push(decl.toString()); });
    });
    expect(heights).toEqual(['min-height: var(--ds-row-height)', 'height: var(--ds-row-height)']);
  });
});

describe('colour literals live in the token files only', () => {
  const TOKEN_FILES = ['src/app/theme/themes.generated.css', 'src/lib/theme/pinned.ts', 'src/lib/theme/recipes.ts', 'src/lib/theme/resolve.ts', 'src/lib/theme/color.ts', 'src/lib/theme/previews.generated.ts'];
  const colour = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color)\(/i;
  it.each(['lab(30% 0 0)', 'lch(40% 5 10)', 'hwb(0 5% 10%)', 'color(display-p3 1 0 0)'])(
    'recognises %s in styles and SVG attributes', (value) => {
      expect(`fill="${value}"`).toMatch(colour);
      expect(`background: ${value};`).toMatch(colour);
    },
  );
  it('leaves named colours and token mixes out of scope', () => {
    expect('color: white; background: color-mix(in srgb, var(--ds-surface), transparent)').not.toMatch(colour);
  });

  it('no hex or functional colour literals elsewhere in dashboard CSS and TSX', () => {
    const hits = scanScope('dashboard', colour, 'colour-literal')
      .filter((hit) => !TOKEN_FILES.some((file) => hit.startsWith(file)));
    expect(hits).toEqual([]);
  });
});
