// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import Page from './Page';
import PageHeader from './PageHeader';

afterEach(cleanup);

describe('Page', () => {
  it('keeps the exact default class string and no data-layout', () => {
    const { container } = render(<Page>x</Page>);
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toBe('page-container-fluid animate-fade-in space-y-5');
    expect(root.hasAttribute('data-layout')).toBe(false);
  });

  it('layout="flat" renders the flat root', () => {
    const { container } = render(<Page layout="flat">x</Page>);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('data-layout')).toBe('flat');
    expect(root.className).toContain('page-flat');
    expect(root.className).not.toContain('space-y-5');
    expect(root.className).not.toContain('page-container-fluid');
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
