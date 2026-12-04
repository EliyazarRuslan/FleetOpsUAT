// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import EmptyState from './EmptyState';

afterEach(cleanup);

describe('EmptyState', () => {
  it.each([
    ['default', {}],
    ['compact', { compact: true }],
  ])('%s variant carries the empty-state hook and the card surface', (_n, props) => {
    render(<EmptyState title="Nothing here" {...props} />);
    const root = screen.getByRole('status');
    expect(root.className).toContain('empty-state');
    expect(root.className).toContain('card');
  });

  it.each([
    ['default', {}],
    ['compact', { compact: true }],
  ])('bare %s variant still drops card but keeps the hook', (_n, props) => {
    render(<EmptyState title="Nothing here" bare {...props} />);
    const root = screen.getByRole('status');
    expect(root.className).toContain('empty-state');
    expect(root.className.split(/\s+/)).not.toContain('card');
  });
});
