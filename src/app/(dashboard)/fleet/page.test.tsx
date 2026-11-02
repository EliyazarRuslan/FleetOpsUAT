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
vi.mock('@/components/fleet/tabs/VehicleMovementHistoryTab', () => ({ default: () => null }));
vi.mock('@/components/fleet/dashboard/FleetDashboard', () => ({ default: () => null }));
vi.mock('@/components/fleet/tabs/FleetTabBar', () => ({
  default: ({ onTabChange }: { onTabChange: (id: string) => void }) => (
    <div>
      <button type="button" onClick={() => onTabChange('fleet-listing')}>tab fleet-listing</button>
      <button type="button" onClick={() => onTabChange('idle-vehicle')}>tab idle-vehicle</button>
    </div>
  ),
}));
/** Listing stand-in that records its lifecycle, so a remount (= lost edits) is visible. */
function ListingStub({ customerFilter, initialSearch }: { customerFilter?: string; initialSearch?: string }) {
  const name = customerFilter === 'IDLE' ? 'idle-vehicle' : 'fleet-listing';
  // Unsaved view-layout changes (useTableViews registers this same guard).
  useUnsavedGuard(m.layoutDirty, 'You have unsaved column changes. Leave without saving?');
  useEffect(() => {
    m.mounts.push(name);
    return () => { m.unmounts.push(name); };
  }, [name]);
  return <div data-testid="listing">{name}|{initialSearch}</div>;
}
vi.mock('@/components/fleet/tabs/FleetListingTab', () => ({ default: ListingStub }));

import FleetPage from './page';

const MESSAGE = 'You have unsaved changes. Leave without saving?';
let view: ReturnType<typeof render>;

function navigate(query: string) {
  m.params = new URLSearchParams(query);
  act(() => { view.rerender(<FleetPage />); });
}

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
  vi.restoreAllMocks();
});

const listing = () => screen.getByTestId('listing').textContent;

describe('fleet ?tab= sync with unsaved edits', () => {
  it('cancel keeps the dirty tab mounted and restores its URL', () => {
    m.dirty = true;
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    navigate('tab=fleet-listing&q=SBA1234X');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith(MESSAGE);
    expect(listing()).toBe('idle-vehicle|SBA1234X');
    expect(m.unmounts).toEqual([]);
    expect(m.replace).toHaveBeenCalledWith('/fleet?tab=idle-vehicle', { scroll: false });

    // The restored URL settles without asking again.
    navigate('tab=idle-vehicle');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(listing()).toBe('idle-vehicle|');
  });

  it('confirm switches to the deep-linked tab', () => {
    m.dirty = true;
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    navigate('tab=fleet-listing&q=SBA1234X');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(listing()).toBe('fleet-listing|SBA1234X');
    expect(m.replace).not.toHaveBeenCalled();
  });

  it('no prompt when nothing is unsaved', () => {
    const confirm = vi.spyOn(window, 'confirm');
    navigate('tab=fleet-listing&q=SBA1');
    expect(confirm).not.toHaveBeenCalled();
    expect(listing()).toBe('fleet-listing|SBA1');
  });

  it('a search to the same tab reseeds in place without asking', () => {
    m.dirty = true;
    const confirm = vi.spyOn(window, 'confirm');
    navigate('tab=idle-vehicle&q=SBA9');
    expect(confirm).not.toHaveBeenCalled();
    expect(listing()).toBe('idle-vehicle|SBA9');
    expect(m.unmounts).toEqual([]);
  });

  it('the tab buttons prompt exactly once, including when the URL catches up', () => {
    m.dirty = true;
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'tab fleet-listing' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(m.replace).toHaveBeenCalledWith('/fleet?tab=fleet-listing', { scroll: false });
    navigate('tab=fleet-listing');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(listing()).toBe('fleet-listing|');
  });

  it('a declined tab button keeps the tab and does not prompt again', () => {
    m.dirty = true;
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'tab fleet-listing' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(listing()).toBe('idle-vehicle|');
    expect(m.replace).not.toHaveBeenCalled();
  });
});

describe('fleet tab switch with unsaved view-layout changes', () => {
  /** Mark the mounted listing's layout dirty (its guard re-registers on rerender). */
  function dirtyLayout() {
    m.layoutDirty = true;
    act(() => { view.rerender(<FleetPage />); });
  }

  it('layout-only dirty: a tab button prompts once; cancel keeps the tab', () => {
    dirtyLayout();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: 'tab fleet-listing' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(listing()).toBe('idle-vehicle|');
    expect(m.unmounts).toEqual([]);
    expect(m.replace).not.toHaveBeenCalled();
  });

  it('layout-only dirty: confirm switches the tab', () => {
    dirtyLayout();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'tab fleet-listing' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(listing()).toBe('fleet-listing|');
  });

  it('layout-only dirty: a ?tab= navigation prompts; cancel keeps the tab', () => {
    dirtyLayout();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    navigate('tab=fleet-listing');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(listing()).toBe('idle-vehicle|');
    expect(m.replace).toHaveBeenCalledWith('/fleet?tab=idle-vehicle', { scroll: false });
  });

  it('staged edits and layout both dirty: exactly one prompt', () => {
    m.dirty = true;
    dirtyLayout();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'tab fleet-listing' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    navigate('tab=fleet-listing');
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(listing()).toBe('fleet-listing|');
  });
});
