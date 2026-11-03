// @vitest-environment jsdom
import React, { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';

/**
 * Fleet page ?tab= sync vs unsaved edits. The top-bar search navigates to
 * /fleet?tab=…&q=… — the same pathname — so it is this page's URL sync, not
 * PageSearch, that must ask before a tab switch unmounts dirty edits.
 */
const m = vi.hoisted(() => ({
  params: new URLSearchParams(),
  replace: vi.fn(),
  dirty: false,
  layoutDirty: false,
  mounts: [] as string[],
  unmounts: [] as string[],
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => m.params,
  useRouter: () => ({ replace: m.replace, push: vi.fn() }),
}));
vi.mock('@/hooks/useStagedEdits', () => ({ hasUnsavedStagedEdits: () => m.dirty }));
vi.mock('@/components/ui/PageHeader', () => ({ default: () => null }));
vi.mock('@/components/fleet/tabs/GenericFleetTab', () => ({ default: () => null }));
vi.mock('@/components/fleet/tabs/MovementTabPanel', () => ({ default: () => null }));
vi.mock('@/components/fleet/dashboard/FleetDashboard', () => ({ default: () => null }));
vi.mock('@/components/fleet/tabs/useMovementLogMoved', () => ({ useMovementLogMoved: () => ({ hiddenTabIds: [] }) }));
vi.mock('@/components/fleet/tabs/useFleetTabCounts', () => ({ useFleetTabCounts: () => undefined }));
vi.mock('@/components/ui/tabs', () => ({
  default: ({ onChange }: { onChange: (id: string) => void }) => (
    <div>
      <button type="button" onClick={() => onChange('cce-fleet-listing')}>tab cce</button>
      <button type="button" onClick={() => onChange('idle-vehicle')}>tab idle</button>
    </div>
  ),
}));
/** Listing stand-in that records its lifecycle, so a remount (= lost edits) is visible. */
function ListingStub({ variant = 'cce' }: { variant?: string }) {
  // Unsaved view-layout changes (useTableViews registers this same guard).
  useUnsavedGuard(m.layoutDirty, 'You have unsaved column changes. Leave without saving?');
  useEffect(() => {
    m.mounts.push(variant);
    return () => { m.unmounts.push(variant); };
  }, [variant]);
  return <div data-testid="listing">{variant}</div>;
}
vi.mock('@/components/fleet/tabs/FleetListingTab', () => ({ default: ListingStub }));

import FleetPage from './page';

let view: ReturnType<typeof render>;

function navigate(query: string) {
  m.params = new URLSearchParams(query);
  act(() => { view.rerender(<FleetPage />); });
}
const listing = () => screen.getByTestId('listing').textContent;
const discard = () => fireEvent.click(screen.getByRole('button', { name: 'Discard and switch' }));
const keep = () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
const prompt = () => screen.queryByText('Switch tab without saving?');

beforeEach(() => {
  m.params = new URLSearchParams('tab=idle-vehicle');
  m.dirty = false;
  m.layoutDirty = false;
  m.mounts = [];
  m.unmounts = [];
  sessionStorage.clear();
  view = render(<FleetPage />);
});
afterEach(() => {
  cleanup();
  m.replace.mockReset();
});

describe('fleet ?tab= sync with unsaved edits', () => {
  it('cancel keeps the dirty tab mounted and restores its URL', () => {
    m.dirty = true;
    navigate('tab=cce-fleet-listing&q=SBA1234X');
    expect(prompt()).not.toBeNull();
    keep();
    expect(listing()).toBe('idle');
    expect(m.unmounts).toEqual([]);
    expect(m.replace).toHaveBeenCalledWith('/fleet?tab=idle-vehicle', { scroll: false });
    // The restored URL settles without asking again.
    navigate('tab=idle-vehicle');
    expect(prompt()).toBeNull();
  });

  it('confirm switches to the deep-linked tab and keeps its URL (with ?q=)', () => {
    m.dirty = true;
    navigate('tab=cce-fleet-listing&q=SBA1234X');
    discard();
    expect(listing()).toBe('cce');
    expect(m.replace).not.toHaveBeenCalled();
  });

  it('no prompt when nothing is unsaved', () => {
    navigate('tab=cce-fleet-listing&q=SBA1');
    expect(prompt()).toBeNull();
    expect(listing()).toBe('cce');
  });

  it('a search to the same tab stays in place without asking', () => {
    m.dirty = true;
    navigate('tab=idle-vehicle&q=SBA9');
    expect(prompt()).toBeNull();
    expect(listing()).toBe('idle');
    expect(m.unmounts).toEqual([]);
  });

  it('the tab buttons prompt exactly once, including when the URL catches up', () => {
    m.dirty = true;
    fireEvent.click(screen.getByRole('button', { name: 'tab cce' }));
    discard();
    expect(m.replace).toHaveBeenCalledWith('/fleet?tab=cce-fleet-listing', { scroll: false });
    navigate('tab=cce-fleet-listing');
    expect(prompt()).toBeNull();
    expect(listing()).toBe('cce');
  });

  it('a declined tab button keeps the tab', () => {
    m.dirty = true;
    fireEvent.click(screen.getByRole('button', { name: 'tab cce' }));
    keep();
    expect(listing()).toBe('idle');
    expect(m.replace).not.toHaveBeenCalled();
  });
});

describe('fleet tab switch with unsaved view-layout changes', () => {
  /** Mark the mounted listing's layout dirty (its guard re-registers on rerender). */
  function dirtyLayout() {
    m.layoutDirty = true;
    act(() => { view.rerender(<FleetPage />); });
  }

  it('layout-only dirty: a tab button prompts; cancel keeps the tab', () => {
    dirtyLayout();
    fireEvent.click(screen.getByRole('button', { name: 'tab cce' }));
    expect(prompt()).not.toBeNull();
    keep();
    expect(listing()).toBe('idle');
    expect(m.unmounts).toEqual([]);
  });

  it('layout-only dirty: a ?tab= navigation prompts; cancel restores the URL', () => {
    dirtyLayout();
    navigate('tab=cce-fleet-listing');
    keep();
    expect(listing()).toBe('idle');
    expect(m.replace).toHaveBeenCalledWith('/fleet?tab=idle-vehicle', { scroll: false });
  });
});
