// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { draftChanges, savedValue, recordSaved } from './caseEdit';
import { useCaseEdit } from './useCaseEdit';

afterEach(cleanup);

describe('draftChanges', () => {
  it('returns only the keys whose trimmed value changed', () => {
    expect(draftChanges({ a: 'x', b: 'y', c: '' }, { a: 'x ', b: 'z', c: '' })).toEqual({ b: 'z' });
  });

  it('trims the saved value', () => {
    expect(draftChanges({ a: '' }, { a: '  hi ' })).toEqual({ a: 'hi' });
  });
});

describe('saved overlay', () => {
  it('shows the saved value until the source catches up or moves on', () => {
    const saved = recordSaved({}, { a: 'old' }, { a: 'new' });
    expect(savedValue(saved, 'a', 'old')).toBe('new');
    expect(savedValue(saved, 'a', 'new')).toBe('new');
    expect(savedValue(saved, 'a', 'someone else')).toBe('someone else');
    expect(savedValue(saved, 'b', 'untouched')).toBe('untouched');
  });
});

describe('useCaseEdit', () => {
  const initial = { jobPic: 'Ann', remarks: '' };

  it('is read-only until started, then tracks dirty state', () => {
    const { result } = renderHook(() => useCaseEdit({ values: initial, onSave: vi.fn() }));
    expect(result.current.editing).toBe(false);
    act(() => result.current.start());
    expect(result.current.editing).toBe(true);
    expect(result.current.dirty).toBe(false);
    act(() => result.current.set('jobPic', 'Ben'));
    expect(result.current.dirty).toBe(true);
    expect(result.current.draft.jobPic).toBe('Ben');
  });

  it('cancel drops the draft and leaves edit mode', () => {
    const onSave = vi.fn();
    const { result } = renderHook(() => useCaseEdit({ values: initial, onSave }));
    act(() => result.current.start());
    act(() => result.current.set('jobPic', 'Ben'));
    act(() => result.current.cancel());
    expect(result.current.editing).toBe(false);
    expect(result.current.dirty).toBe(false);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('save sends only changed fields and shows them until the data refreshes', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useCaseEdit({ values: initial, onSave }));
    act(() => result.current.start());
    act(() => result.current.set('remarks', 'Tyre'));
    await act(async () => { await result.current.save(); });
    expect(onSave).toHaveBeenCalledWith({ remarks: 'Tyre' });
    expect(result.current.editing).toBe(false);
    expect(result.current.display('remarks', '')).toBe('Tyre');
  });

  it('save with no changes just leaves edit mode', async () => {
    const onSave = vi.fn();
    const { result } = renderHook(() => useCaseEdit({ values: initial, onSave }));
    act(() => result.current.start());
    await act(async () => { await result.current.save(); });
    expect(onSave).not.toHaveBeenCalled();
    expect(result.current.editing).toBe(false);
  });

  it('a failed save keeps the draft and reports the error', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('Server said no'));
    const { result } = renderHook(() => useCaseEdit({ values: initial, onSave }));
    act(() => result.current.start());
    act(() => result.current.set('jobPic', 'Ben'));
    await act(async () => { await result.current.save(); });
    expect(result.current.editing).toBe(true);
    expect(result.current.error).toBe('Server said no');
    expect(result.current.draft.jobPic).toBe('Ben');
  });
});
