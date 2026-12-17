// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import QueryState, { type QueryLike } from './QueryState';
import SearchNoMatches from './SearchNoMatches';

afterEach(cleanup);

const base: QueryLike = { isPending: false, isError: false, error: null, refetch: () => undefined };

describe('QueryState', () => {
  it('shows a skeleton while pending, never the children or an empty state', () => {
    render(<QueryState query={{ ...base, isPending: true }} what="vehicles" isEmpty><p>rows</p></QueryState>);
    expect(screen.getByText('Loading vehicles')).toBeTruthy();
    expect(screen.queryByText('rows')).toBeNull();
    expect(screen.queryByText(/No vehicles/)).toBeNull();
  });

  it('shows a plain error with a Retry that refetches', async () => {
    const refetch = vi.fn().mockResolvedValue(undefined);
    render(<QueryState query={{ ...base, isError: true, error: new TypeError('Failed to fetch'), refetch }} what="jobs"><p>rows</p></QueryState>);
    expect(screen.getByRole('alert').textContent).toContain("Couldn't load jobs");
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText(/Check your connection/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy());
  });

  it('explains an empty result and offers the next step', () => {
    render(
      <QueryState query={base} what="vehicles" isEmpty empty={{ title: 'No vehicles are due', action: <button type="button">Clear filters</button> }}>
        <p>rows</p>
      </QueryState>,
    );
    expect(screen.getByRole('status').textContent).toContain('No vehicles are due');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeTruthy();
  });

  it('renders children once data is in', () => {
    render(<QueryState query={base} what="vehicles"><p>rows</p></QueryState>);
    expect(screen.getByText('rows')).toBeTruthy();
  });
});

describe('SearchNoMatches', () => {
  it('quotes the query and clears it', () => {
    const onClear = vi.fn();
    render(<SearchNoMatches noun="vehicles" query=" snc 1 " onClear={onClear} />);
    expect(screen.getByText('No vehicles match “snc 1”')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onClear).toHaveBeenCalled();
  });
});

it('keeps cached rows and offers a refresh retry when the next load fails', () => {
  const refetch = vi.fn();
  render(
    <QueryState query={{ ...base, isError: true, refetch }} what="jobs" hasData>
      <table><tbody><tr><td>Saved job</td></tr></tbody></table>
    </QueryState>,
  );
  expect(screen.getByRole('table').textContent).toContain('Saved job');
  expect(screen.getByRole('alert').textContent).toContain("Couldn't refresh jobs");
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(refetch).toHaveBeenCalledOnce();
});
