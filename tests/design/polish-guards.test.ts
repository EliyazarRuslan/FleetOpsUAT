import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import { compile } from 'tailwindcss';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';
import { fadedDisabledRules, scanScope, scopeLines } from './scan';

// Pay the filesystem cost once, outside the individual guard timeouts.
beforeAll(() => {
  scopeLines('dashboard');
  scopeLines('kit');
}, 30_000);

// Start at the disabled variant so preceding variants (e.g. hover:) are immaterial.
const disabledOpacity = /(?:disabled|data-\[disabled\]):(?:[^\s'"`{}:]+:)*!?opacity-/;
// Numeric utilities below 100, plus arbitrary fractions and percentages below full opacity.
const conditionalFade = /(?:disabled|busy|empty)\s*(?:\?|&&)[^\n]*opacity-(?:\d{1,2}(?:\.\d+)?(?![\d.])|\[(?:0|0?\.\d+|\d{1,2}(?:\.\d+)?%)\])/;

describe('disabled controls are never faded (dashboard)', () => {
  it('recognises stacked disabled variants without crossing class boundaries', () => {
    for (const prefix of ['disabled:hover:', 'hover:disabled:', 'aria-disabled:', 'group-disabled:', 'peer-disabled:', 'has-disabled:', 'data-[disabled]:focus:hover:']) {
      expect(prefix + 'opacity-50').toMatch(disabledOpacity);
    }
    expect('disabled:bg-disabled-bg hover:opacity-80').not.toMatch(disabledOpacity);
  });
  it('recognises conditional fades below full opacity', () => {
    for (const value of ['0', '5', '30', '70', '99', '[.5]', '[0.7]', '[95%]']) {
      expect("busy ? 'opacity-" + value + "' : ''").toMatch(conditionalFade);
    }
    for (const value of ['100', '[1]', '[100%]']) {
      expect("empty && 'opacity-" + value + "'").not.toMatch(conditionalFade);
    }
  });
  it('no disabled:opacity utility', () => {
    expect(scanScope('dashboard', disabledOpacity, 'disabled-fade')).toEqual([]);
  });
  it('no pale disabled ink', () => {
    expect(scanScope('dashboard', /disabled:text-neutral-[34]00/, 'disabled-fade')).toEqual([]);
  });
  it('no conditional fade on a disabled or busy control', () => {
    expect(scanScope('dashboard', conditionalFade, 'disabled-fade')).toEqual([]);
  });
});
// Parse only candidate TSX files so multiline attributes, handlers and JSX
// expressions cannot hide a native field. Composite kit controls own their slots.
it('wraps native read-only and disabled dashboard text fields in FieldShell', () => {
  const candidates = new Set(scanScope('dashboard', /<(?:input|textarea)\b/, 'locked-shell')
    .map((hit) => hit.split(':').slice(0, 2).join(':')));
  const missing: string[] = [];
  for (const [file, lines] of scopeLines('dashboard')) {
    if (!file.endsWith('.tsx')) continue;
    const source = lines.join('\n');
    if (!/<(?:input|textarea)\b/.test(source) || !/\b(?:readOnly|disabled)\b/.test(source)) continue;
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
        if (!['input', 'textarea'].includes(node.tagName.getText())) return;
        const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
        if (!attrs.some((a) => ['readOnly', 'disabled'].includes(a.name.getText()))) return;
        const type = attrs.find((a) => a.name.getText() === 'type')?.initializer;
        if (type && ts.isStringLiteral(type) && /^(checkbox|radio|file|hidden|button|submit|reset|range|color)$/.test(type.text)) return;
        const line = tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        const location = file + ':' + line;
        const parent = ts.findAncestor(ts.isJsxOpeningElement(node) ? node.parent.parent : node.parent, ts.isJsxElement);
        // A shell without `locked` draws nothing, so the wiring is part of the rule.
        const shell = parent?.openingElement;
        const wired = shell?.tagName.getText() === 'FieldShell'
          && shell.attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText() === 'locked');
        if (candidates.has(location) && !wired) missing.push(location);
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  expect(missing).toEqual([]);
}, 30_000); // parses every dashboard TSX file with a field; slow when the whole suite runs

describe('focus ring (dashboard)', () => {
  it('no accent ring and no white ring offset', () => {
    expect(scanScope('dashboard', /focus(?:-visible)?:ring-(?:\[var\(--color-primary(?:-dark)?\)|offset-white|primary\b|\[color-mix[^\]]*--color-primary)/, 'focus-ring')).toEqual([]);
  });
});
describe('CSS never fades a disabled control', () => {
  it('no :disabled rule with opacity below 1', () => {
    expect(fadedDisabledRules('dashboard')).toEqual([]);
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
  const legacyStart = css.indexOf('body:not(:has(.dashboard-theme)) {');
  const legacy = css.slice(legacyStart, css.indexOf('.interactive:focus-visible:not([class*="rounded"])', legacyStart));

  it('locked native controls get the dashboard fill, ink and cursor without caller styling', () => {
    expect(css).toContain('body:has(.dashboard-theme) [data-locked="true"] > .kit-text-field { background-color: var(--color-muted-bg); color: var(--color-ink); cursor: default; }');
  });

  it('composite controls keep a wrapper focus outline', () => {
    expect(css).toMatch(/\.control-composite:focus-within:has\(:focus-visible\) \{ outline: 2px solid var\(--color-focus\); outline-offset: 2px; \}/);
    expect(css).toContain('.control-composite:focus-within :focus-visible { outline: none; box-shadow: none; }');
  });

  it('routes outside the dashboard keep the earlier disabled and focus rules', () => {
    expect(legacyStart).toBeGreaterThan(-1);
    expect(css).toContain('body:not(:has(.dashboard-theme)) .interactive:focus-visible {');
    for (const selector of [
      '.dashboard-button:focus-visible {',
      '.dashboard-button:disabled {',
      '.dashboard-button[data-variant="primary"]:disabled {',
      '.kit-text-field:not(.kit-native-field)::placeholder, .kit-select-placeholder {',
      '.kit-text-field:not(.kit-native-field):focus-visible {',
      '[data-locked-adornment] { display: none; }',
      'input.kit-text-field:not(.kit-native-field)[readonly]:not(:disabled) {',
      'textarea.kit-text-field:not(.kit-native-field)[readonly]:not(:disabled) {',
      '.kit-text-field:not(.kit-native-field):disabled {',
      '.kit-search-field[readonly]:not(:disabled) {',
      '.kit-search-field:disabled, .kit-case-field:disabled, .kit-multi-locked, .kit-multi-locked > input {',
      '.kit-multi-locked > span {',
      '[data-legacy-chevron] { visibility: visible; }',
      '.dashboard-control[role="combobox"]:is(:focus-visible, [aria-expanded="true"]) {',
      '.dashboard-control[role="combobox"]:disabled {',
    ]) expect(legacy, selector).toContain(selector);
  });
});

describe('no text below its tier', () => {
  it('neutral-400 is not used for text or placeholders', () => {
    expect(scanScope('dashboard', /(?:^|[\s"'`:!])(?:placeholder:)?text-neutral-400\b/, 'text-400')).toEqual([]);
  });
});

// Check whole class tokens only. In particular, JSX boolean props and prose
// can have spaces on both sides of "uppercase" too.
const uppercaseToken = /(?:^|[\s"'`:!])uppercase(?=$|[\s"'`!;])/;
const cssOrTracking = /text-transform:\s*uppercase\b|@apply[^;}]*\buppercase\b|tracking-(?:eyebrow|label|section|wide|wider|widest)\b/;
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
  const allowed = /(?:\/\/|\/\*)\s*polish-allow:uppercase\s+[^\s*/}]/;
  function visit(node: ts.Node) {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText() === 'h1') {
      const line = tree.getLineAndCharacterOfPosition(node.getStart()).line;
      const value = node.attributes.properties.filter(ts.isJsxAttribute)
        .find((a) => a.name.getText() === 'className')?.initializer;
      if (!allowed.test(lines[line]) && !allowed.test(lines[line - 1] ?? '') && !(value && hasPageTitle(value))) {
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
      '{/* polish-allow:uppercase Kiosk title. */}',
      '<h1 />',
      '<h1 /> {/* polish-allow:uppercase Kiosk title. */}',
      '{/* polish-allow:uppercase */}',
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

describe('one money and date format', () => {
  it('no S$ and no hand-rolled dollar formatting', () => {
    expect(scanScope('dashboard', /S\$|`\$\$\{|['"]\$['"]\s*\+/, 'money')).toEqual([]);
  });
  it('dates go through lib/format/date', () => {
    expect(scanScope('dashboard', /\.toLocale(?:Date|Time)String\(/, 'date')).toEqual([]);
  });
});
