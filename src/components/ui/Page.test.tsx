// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import Page from './Page';
import PageHeader from './PageHeader';

afterEach(cleanup);

describe('Page', () => {
  it('makes the default page a list container without a data-layout', () => {
    const { container } = render(<Page>x</Page>);
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toBe('page-container-fluid animate-fade-in space-y-5 [container:list-page/inline-size]');
    expect(root.hasAttribute('data-layout')).toBe(false);
  });

  it('layout="flat" renders the flat root', () => {
    const { container } = render(<Page layout="flat">x</Page>);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('data-layout')).toBe('flat');
    expect(root.className).toContain('page-flat');
    expect(root.classList).toContain('[container:list-page/inline-size]');
    expect(root.className).not.toContain('space-y-5');
    expect(root.className).not.toContain('page-container-fluid');
  });
});

describe('dashboard toolbars', () => {
  const css = postcss.parse(readFileSync('src/app/globals.css', 'utf8'));

  const toolbar = '.dashboard-theme [data-toolbar]';
  const narrow = '@container list-page (max-width: 40rem) ';

  it('keeps toolbar defaults in the components layer at zero specificity', () => {
    css.walkRules(rule => {
      if (!rule.selector.includes(toolbar)) return;
      const parent = rule.parent;
      const inContainer = parent?.type === 'atrule' && parent.name === 'container';
      const layer = inContainer ? parent.parent : parent;
      expect(layer).toMatchObject({ type: 'atrule', name: 'layer', params: 'components' });
      for (const selector of rule.selectors) {
        expect(selector).toMatch(/^:where\(.*\)$/);
      }
    });
  });

  it('wraps controls and puts direct or grouped search first when the page is narrow', () => {
    const rules: Record<string, Record<string, string>> = {};
    css.walkRules(rule => {
      if (!rule.selector.includes(toolbar)) return;
      const parent = rule.parent;
      const scope = parent?.type === 'atrule' && parent.name === 'container' ? `@container ${parent.params} ` : '';
      for (const selector of rule.selectors) {
        rules[scope + selector] = Object.fromEntries(rule.nodes.flatMap(node =>
          node.type === 'decl' ? [[node.prop, node.value]] : []));
      }
    });
    expect(rules[`:where(${toolbar})`]).toMatchObject({
      display: 'flex', 'flex-wrap': 'wrap', gap: '0.5rem', 'align-items': 'center',
    });
    expect(rules[`${narrow}:where(${toolbar} > *)`]).toMatchObject({ flex: '1 1 100%' });
    expect(rules[`${narrow}:where(${toolbar} > [data-toolbar-search])`]).toMatchObject({ order: '-1' });
    expect(rules[`${narrow}:where(${toolbar} > :has(> [data-toolbar-search]))`]).toMatchObject({ order: '-1' });
  });
});

describe('PageHeader', () => {
  it('wraps both title and description and omits an absent count', () => {
    const { getByRole, getByText } = render(<PageHeader title="Vehicle checks" description="Pending inspections" />);
    const heading = getByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('Vehicle checks');
    expect(heading.classList).toContain('page-title');
    expect(heading.classList).toContain('break-words');
    expect(heading.classList).not.toContain('truncate');
    const description = getByText('Pending inspections');
    expect(description.classList).toContain('text-sm');
    expect(description.classList).not.toContain('truncate');
  });

  it.each([[1500, '1,500'], [0, '0']] as const)('shows %i as a muted inline count', (count, formatted) => {
    const { getByRole } = render(<PageHeader title="Quotes" count={count} />);
    const heading = getByRole('heading', { level: 1 });
    expect(heading.textContent).toBe(`Quotes · ${formatted}`);
    const classes = heading.querySelector('span')!.className.split(' ');
    expect(classes).toEqual(expect.arrayContaining(['text-base', 'font-medium', 'text-neutral-500', 'tabular-nums']));
    expect(classes.join(' ')).not.toMatch(/rounded|bg-/);
  });
});
