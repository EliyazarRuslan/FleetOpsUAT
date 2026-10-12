// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import NewJobForm from './NewJobForm';

vi.mock('../_lib/useCurrentUserName', () => ({ useCurrentUserName: () => 'Test User' }));

beforeEach(() => {
  // The plate / customer / job type lookups fetch their master lists.
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ success: true, data: [] }))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderRow() {
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <table>
        <tbody>
          <NewJobForm date="2026-10-12" timeSlot="0930" currentCount={0} onClose={onClose} onCreated={() => {}} />
        </tbody>
      </table>
    </QueryClientProvider>,
  );
  return onClose;
}

describe('NewJobForm inline row', () => {
  it('focuses the vehicle number on open', () => {
    renderRow();
    expect(document.activeElement).toBe(screen.getByLabelText('Vehicle'));
  });

  it('lists its fields in the table column order', () => {
    renderRow();
    const labels = Array.from(document.querySelectorAll('[role="group"][aria-label="Add a job"] .label-th')).map((el) => el.textContent?.replace('*', ''));
    expect(labels).toEqual(['Job PIC', 'Vehicle', 'Company', 'Job scope', 'Repl. vehicle']);
  });

  it('spans every table column', () => {
    renderRow();
    expect(document.querySelector('td')?.getAttribute('colspan')).toBe('13');
  });

  it('picks plate, company and job scope from the master lists', () => {
    renderRow();
    for (const label of ['Vehicle', 'Company', 'Job scope']) {
      expect(screen.getByLabelText(label).getAttribute('role')).toBe('combobox');
    }
  });

  it('Escape cancels the row', () => {
    const onClose = renderRow();
    fireEvent.keyDown(screen.getByLabelText('Company'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
