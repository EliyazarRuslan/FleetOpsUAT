// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import ResponsiveTable, { type ResponsiveColumn } from './ResponsiveTable';

afterEach(cleanup);

interface Row { id: string; name: string }
const COLUMNS: ResponsiveColumn<Row>[] = [{ key: 'name', header: 'Name', cell: (r) => r.name }];
const DATA: Row[] = [{ id: '1', name: 'Alpha' }];
const base = { columns: COLUMNS, rowKey: (r: Row) => r.id, mobileCard: (r: Row) => <span>{r.name}</span> };

function frames(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('.flat-table-frame'));
}

describe('ResponsiveTable flat hooks', () => {
  it('frames the mobile stack and the desktop table', () => {
    const { container } = render(<ResponsiveTable {...base} data={DATA} />);
    const found = frames(container);
    expect(found).toHaveLength(2);
    expect(found.some((el) => el.className.includes('md:hidden'))).toBe(true);
    expect(found.some((el) => el.className.includes('md:block'))).toBe(true);
    for (const el of found) expect(el.className).toContain('rounded-xl');
  });

  it('frames the loading skeleton table', () => {
    const { container } = render(<ResponsiveTable {...base} data={[]} loading />);
    expect(frames(container)).toHaveLength(1);
  });

  it('marks the error block', () => {
    render(<ResponsiveTable {...base} data={[]} error="Boom" />);
    expect(screen.getByRole('alert').className).toContain('flat-table-error');
  });
});
