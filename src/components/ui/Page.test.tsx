// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Page from './Page';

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
