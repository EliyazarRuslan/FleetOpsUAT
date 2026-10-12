// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { isModalOpen, useModalOpen } from './useModalOpen';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

function addModal(): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  document.body.appendChild(el);
  return el;
}

describe('isModalOpen', () => {
  it('is false with no modal in the document', () => {
    expect(isModalOpen(document)).toBe(false);
  });

  it('is true when an aria-modal dialog is present', () => {
    addModal();
    expect(isModalOpen(document)).toBe(true);
  });

  it('ignores non-modal dialogs such as the assistant panel itself', () => {
    const el = document.createElement('div');
    el.setAttribute('role', 'dialog');
    document.body.appendChild(el);
    expect(isModalOpen(document)).toBe(false);
  });
});

describe('useModalOpen', () => {
  it('flips true when a modal mounts and false when it unmounts', async () => {
    const { result } = renderHook(() => useModalOpen());
    expect(result.current).toBe(false);

    let modal: HTMLElement | undefined;
    await act(async () => { modal = addModal(); });
    expect(result.current).toBe(true);

    await act(async () => { modal?.remove(); });
    expect(result.current).toBe(false);
  });

  it('reacts to aria-modal being toggled on an existing node', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const { result } = renderHook(() => useModalOpen());
    await act(async () => { el.setAttribute('aria-modal', 'true'); });
    expect(result.current).toBe(true);
  });
});
