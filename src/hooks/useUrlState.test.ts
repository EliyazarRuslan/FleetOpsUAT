// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const replace = vi.fn();
let search = '';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/ai',
  useSearchParams: () => new URLSearchParams(search),
}));

import { usePageParam, useUrlEnum, useUrlState } from './useUrlState';

function setLocation(query: string) {
  search = query;
  window.history.replaceState(null, '', `/ai${query ? `?${query}` : ''}`);
}

beforeEach(() => {
  replace.mockReset();
  setLocation('');
});
afterEach(cleanup);

describe('useUrlState', () => {
  it('merges a patch into the current URL with router.replace', () => {
    setLocation('tab=forecast&q=snc');
    const { result } = renderHook(() => useUrlState());
    act(() => result.current.setParams({ q: null, page: 2 }));
    expect(replace).toHaveBeenCalledWith('/ai?tab=forecast&page=2', { scroll: false });
  });
  it('drops the query string entirely when nothing is left', () => {
    setLocation('q=snc');
    const { result } = renderHook(() => useUrlState());
    act(() => result.current.setParams({ q: '' }));
    expect(replace).toHaveBeenCalledWith('/ai', { scroll: false });
  });
});

describe('useUrlEnum', () => {
  const TABS = ['anomalies', 'forecast', 'maintenance'] as const;
  it('reads an allowed value and falls back otherwise', () => {
    setLocation('tab=forecast');
    expect(renderHook(() => useUrlEnum('tab', TABS, 'anomalies')).result.current[0]).toBe('forecast');
    setLocation('tab=bogus');
    expect(renderHook(() => useUrlEnum('tab', TABS, 'anomalies')).result.current[0]).toBe('anomalies');
  });
  it('omits the default from the URL and resets the page on change', () => {
    setLocation('tab=forecast&page=3');
    const { result } = renderHook(() => useUrlEnum('tab', TABS, 'anomalies', { resetPage: true }));
    act(() => result.current[1]('anomalies'));
    expect(replace).toHaveBeenCalledWith('/ai', { scroll: false });
  });
});

describe('usePageParam', () => {
  it('reads ?page= and writes page 1 as no param', () => {
    setLocation('page=4');
    const { result } = renderHook(() => usePageParam());
    expect(result.current[0]).toBe(4);
    act(() => result.current[1](1));
    expect(replace).toHaveBeenCalledWith('/ai', { scroll: false });
  });
});
