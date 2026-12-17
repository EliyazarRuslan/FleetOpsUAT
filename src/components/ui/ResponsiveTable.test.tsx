// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ResponsiveTable, { type ResponsiveColumn } from './ResponsiveTable';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('alert').className).toContain('flat-table-error');
  });
});

function rows(count: number) {
  return Array.from({ length: count }, (_, i) => ({ id: String(i), name: `Row ${i + 1}` }));
}

const cards = { ...base, mobileCard: (row: Row) => <article>{row.name}</article> };

it('the sticky header is not clipped by its wrapper', () => {
  render(<ResponsiveTable {...base} data={DATA} />);
  const table = screen.getByRole('table');
  const wrapper = table.closest('.flat-table-frame')!;
  expect(wrapper.classList.contains('overflow-x-clip')).toBe(true);
  expect(wrapper.classList.contains('overflow-y-visible')).toBe(true);
  expect(wrapper.classList.contains('overflow-hidden')).toBe(false);
  expect(table.querySelector('thead')?.classList.contains('sticky')).toBe(true);
});

it('keeps horizontal scrolling available only while the table is wider than its frame', () => {
  let resize!: () => void;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  render(<ResponsiveTable {...base} data={DATA} />);
  const table = screen.getByRole('table');
  const shell = table.parentElement!;
  let width = 800;
  Object.defineProperty(shell, 'clientWidth', { value: 700 });
  Object.defineProperty(table, 'offsetWidth', { get: () => width });
  resize();
  expect(shell.hasAttribute('data-scroll-x')).toBe(true);
  width = 700;
  resize();
  expect(shell.hasAttribute('data-scroll-x')).toBe(false);
});

it('a failed load shows ErrorState with Retry and no table', () => {
  const retry = vi.fn();
  render(<ResponsiveTable {...base} data={DATA} error="Failed to fetch" onRetry={retry} />);
  expect(screen.getByRole('alert').textContent).toContain("Can't reach FleetOps");
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(retry).toHaveBeenCalledOnce();
  expect(screen.queryByRole('table')).toBeNull();
});

it('nested phone cards page at 5', () => {
  render(<ResponsiveTable {...cards} data={rows(23)} variant="nested" />);
  expect(screen.getAllByRole('article')).toHaveLength(5);
  expect(screen.getByText('Showing 1–5 of 23')).toBeTruthy();
  const next = screen.getByRole('button', { name: 'Next' });
  expect(next.classList.contains('min-h-11')).toBe(true);
  expect(screen.getByRole('button', { name: 'Previous' }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(next);
  expect(screen.getByText('Showing 6–10 of 23')).toBeTruthy();
  expect(screen.getAllByRole('article')[0].textContent).toBe('Row 6');
  fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
  expect(screen.getByText('Showing 1–5 of 23')).toBeTruthy();
});

it('board phone cards cap at 50', () => {
  const { container } = render(<ResponsiveTable {...cards} data={rows(1001)} />);
  expect(container.querySelectorAll('article')).toHaveLength(50);
  expect(container.querySelectorAll('tbody tr')).toHaveLength(1001);
});

it('zero rows shows the empty state, one row shows no pager', () => {
  const { rerender } = render(<ResponsiveTable {...cards} data={[]} />);
  expect(screen.getByText('No records found')).toBeTruthy();
  rerender(<ResponsiveTable {...cards} data={DATA} />);
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.queryByRole('navigation')).toBeNull();
});

it('keeps page 2 across new row arrays, growth and shrinking while the page still exists', () => {
  const renderCards = (data: Row[]) => <ResponsiveTable {...cards} data={data} cardPageSize={2} />;
  const data = rows(5);
  const { rerender } = render(renderCards(data));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  rerender(renderCards([...data]));
  expect(screen.getByText('Showing 3–4 of 5')).toBeTruthy();
  rerender(renderCards(rows(9)));
  expect(screen.getByText('Showing 3–4 of 9')).toBeTruthy();
  rerender(renderCards(rows(4)));
  expect(screen.getByText('Showing 3–4 of 4')).toBeTruthy();
});

function nested(count: number) {
  return <ResponsiveTable {...cards} variant="nested" data={rows(count)} />;
}

it('clamps nested cards to the last remaining page and keeps it when rows grow back', () => {
  const { rerender } = render(nested(23));
  const next = screen.getByRole('button', { name: 'Next' });
  for (let i = 0; i < 3; i++) fireEvent.click(next);
  expect(screen.getByText('Showing 16–20 of 23')).toBeTruthy();
  rerender(nested(8));
  expect(screen.getByText('Showing 6–8 of 8')).toBeTruthy();
  expect(screen.getAllByRole('article').map(card => card.textContent)).toEqual(['Row 6', 'Row 7', 'Row 8']);
  rerender(nested(23));
  expect(screen.getByText('Showing 6–10 of 23')).toBeTruthy();
});

it.each([3, 0])('hides the pager at %i rows and stays on page 1 when rows return', (count) => {
  const { rerender } = render(nested(23));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  rerender(nested(count));
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.queryAllByRole('article')).toHaveLength(count);
  rerender(nested(23));
  expect(screen.getByText('Showing 1–5 of 23')).toBeTruthy();
});

it.each(['key', 'direction', 'clear', 'filter'])('resets card pagination on a changed sort or filter (%s)', (change) => {
  const sort = { key: 'name', direction: 'asc' } as const;
  const props = { ...cards, variant: 'nested' as const, sort, resetKey: 'ready' };
  const { rerender } = render(<ResponsiveTable {...props} data={rows(20)} />);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  rerender(<ResponsiveTable {...props} data={rows(20)} sort={{ ...sort }} />);
  expect(screen.getByText('Showing 6–10 of 20')).toBeTruthy();
  const next = change === 'clear' ? null : {
    key: change === 'key' ? 'id' : 'name',
    direction: change === 'direction' ? 'desc' as const : 'asc' as const,
  };
  rerender(<ResponsiveTable {...props} data={rows(21)} sort={next} resetKey={change === 'filter' ? 'done' : 'ready'} />);
  expect(screen.getAllByRole('article')[0].textContent).toBe('Row 1');
});
