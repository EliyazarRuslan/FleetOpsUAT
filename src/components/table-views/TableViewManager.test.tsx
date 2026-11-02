// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import TableViewManager from './TableViewManager';
import type { UseTableViewsResult } from '@/hooks/useTableViews';
import { TEST_CONFIG, UUID_A, UUID_B, namedView } from '@/lib/tableViews/testConfig';

function fakeViews(partial: Partial<UseTableViewsResult> = {}): UseTableViewsResult {
  return {
    enabled: true, status: 'ready', config: TEST_CONFIG, columns: [], sortableColumns: [{ key: 'model', label: 'Model' }],
    managerColumns: [
      { key: 'vehicle', label: 'Vehicle', visible: true, hideable: false, locked: true },
      { key: 'customer', label: 'Customer', visible: true, hideable: true, locked: false },
      { key: 'model', label: 'Model', visible: false, hideable: true, locked: false },
    ],
    tableClassName: 'fc-rt', views: [namedView(), namedView({ id: UUID_B, name: 'Other' })], activeView: null,
    isDirty: false, dirtyReasons: [], notices: [], dismissNotices: vi.fn(), saving: false, error: null,
    setColumnVisible: vi.fn(), setVisibility: vi.fn(), moveColumn: vi.fn(), setColumnWidth: vi.fn(), resetColumnWidth: vi.fn(),
    discardChanges: vi.fn(), resetToStandard: vi.fn(), selectView: vi.fn(),
    saveAsNew: vi.fn(async () => true), updateActiveView: vi.fn(async () => true),
    renameView: vi.fn(async () => true), deleteView: vi.fn(async () => true),
    ...partial,
  };
}

function open(views: UseTableViewsResult, props: Partial<React.ComponentProps<typeof TableViewManager>> = {}) {
  render(<TableViewManager views={views} label="Test table" {...props} />);
  fireEvent.click(screen.getByRole('button', { name: /^Views:/ }));
  return screen.getByRole('dialog');
}

function confirmBox(title: RegExp): HTMLElement {
  return screen.getByText(title).closest('[role="dialog"]') as HTMLElement;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('TableViewManager', () => {
  it('shows the active view and an accessible unsaved-changes marker', () => {
    render(<TableViewManager views={fakeViews({ activeView: namedView(), isDirty: true, dirtyReasons: ['columns', 'widths'] })} label="Test table" />);
    expect(screen.getByRole('button', { name: 'Views: Mine, unsaved changes' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Views:/ }));
    expect(within(screen.getByRole('dialog')).getByRole('status').textContent).toBe('Unsaved changes: columns, widths');
  });

  it('Update targets the active view by name and is enabled only when dirty', () => {
    const clean = fakeViews({ activeView: namedView() });
    let dialog = open(clean);
    expect((within(dialog).getByRole('button', { name: 'Update "Mine"' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    const dirty = fakeViews({ activeView: namedView(), isDirty: true, dirtyReasons: ['sort'] });
    dialog = open(dirty);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update "Mine"' }));
    expect(dirty.updateActiveView).toHaveBeenCalled();
  });

  it('has no Update action on Standard', () => {
    const dialog = open(fakeViews({ isDirty: true, dirtyReasons: ['columns'] }));
    expect(within(dialog).queryByRole('button', { name: /^Update/ })).toBeNull();
    expect(within(dialog).getByRole('status').textContent).toBe('Unsaved changes: columns');
  });

  it('Save as requires a unique name and then saves', async () => {
    const views = fakeViews();
    const dialog = open(views);
    const input = within(dialog).getByLabelText('Save as new view');
    const submit = within(dialog).getByRole('button', { name: 'Save as new view' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'other' } });
    expect(within(dialog).getByText('A view with this name already exists.')).toBeTruthy();
    expect(submit.disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'Night shift' } });
    fireEvent.click(submit);
    await waitFor(() => expect(views.saveAsNew).toHaveBeenCalledWith('Night shift'));
  });

  it('blocks Save as at the 12-view cap', () => {
    const many = Array.from({ length: 12 }, (_, i) => namedView({ id: `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`, name: `V${i}` }));
    const dialog = open(fakeViews({ views: many }));
    expect((within(dialog).getByLabelText('Save as new view') as HTMLInputElement).disabled).toBe(true);
    expect(within(dialog).getByText('You can keep up to 12 saved views. Delete one first.')).toBeTruthy();
  });

  it('switching while dirty asks first; cancel keeps the working state', () => {
    const views = fakeViews({ activeView: namedView(), isDirty: true, dirtyReasons: ['widths'] });
    const dialog = open(views);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Other' }));
    expect(views.selectView).not.toHaveBeenCalled();
    const confirm = confirmBox(/Discard unsaved changes to Mine/);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(views.selectView).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getAllByRole('dialog')[0]).getByRole('radio', { name: 'Other' }));
    fireEvent.click(within(confirmBox(/Discard unsaved/)).getByRole('button', { name: 'Discard and switch' }));
    expect(views.selectView).toHaveBeenCalledWith(UUID_B);
  });

  it('switching while clean applies immediately', () => {
    const views = fakeViews();
    const dialog = open(views);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Mine' }));
    expect(views.selectView).toHaveBeenCalledWith(UUID_A);
  });

  it('delete requires confirmation', async () => {
    const views = fakeViews({ activeView: namedView() });
    const dialog = open(views);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(views.deleteView).not.toHaveBeenCalled();
    fireEvent.click(within(confirmBox(/Delete "Mine"/)).getByRole('button', { name: 'Delete view' }));
    await waitFor(() => expect(views.deleteView).toHaveBeenCalledWith(UUID_A));
    // Focus lands on the Standard radio, not on the removed Delete button.
    await waitFor(() => expect(document.activeElement).toBe(within(screen.getAllByRole('dialog')[0]).getByRole('radio', { name: 'Standard' })));
  });

  it('gives each manager\'s column checkboxes unique ids', () => {
    render(<>
      <TableViewManager views={fakeViews()} label="One" />
      <TableViewManager views={fakeViews()} label="Two" />
    </>);
    for (const trigger of screen.getAllByRole('button', { name: /^Views:/ })) fireEvent.click(trigger);
    const ids = [...document.querySelectorAll('input[type="checkbox"]')].map((el) => el.id);
    expect(ids.length).toBeGreaterThan(3);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('rename validates and saves', async () => {
    const views = fakeViews({ activeView: namedView() });
    const dialog = open(views);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }));
    const input = within(dialog).getByLabelText('New name');
    fireEvent.change(input, { target: { value: 'Other' } });
    expect((within(dialog).getByRole('button', { name: 'Save name' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'Day shift' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save name' }));
    await waitFor(() => expect(views.renameView).toHaveBeenCalledWith(UUID_A, 'Day shift'));
  });

  it('Discard calls through; Reset to Standard while dirty asks first', () => {
    const views = fakeViews({ activeView: namedView(), isDirty: true, dirtyReasons: ['order'] });
    const dialog = open(views);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
    expect(views.discardChanges).toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset to Standard' }));
    expect(views.resetToStandard).not.toHaveBeenCalled();
    fireEvent.click(within(confirmBox(/Discard unsaved changes to Mine/)).getByRole('button', { name: 'Cancel' }));
    expect(views.resetToStandard).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getAllByRole('dialog')[0]).getByRole('button', { name: 'Reset to Standard' }));
    fireEvent.click(within(confirmBox(/Discard unsaved changes to Mine/)).getByRole('button', { name: 'Discard and switch' }));
    expect(views.resetToStandard).toHaveBeenCalledTimes(1);
  });

  it('Reset to Standard from a clean named view applies immediately', () => {
    const views = fakeViews({ activeView: namedView() });
    const dialog = open(views);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset to Standard' }));
    expect(views.resetToStandard).toHaveBeenCalledTimes(1);
  });

  it('columns panel toggles and reorders; locked columns are fixed', () => {
    const views = fakeViews();
    const dialog = open(views);
    const vehicle = within(dialog).getByRole('checkbox', { name: /Vehicle/ }) as HTMLInputElement;
    expect(vehicle.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Model' }));
    expect(views.setColumnVisible).toHaveBeenCalledWith('model', true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Move Model up' }));
    expect(views.moveColumn).toHaveBeenCalledWith('model', 1);
    expect((within(dialog).getByRole('button', { name: 'Move Customer up' }) as HTMLButtonElement).disabled).toBe(true);
    // The last visible data column cannot be hidden.
    expect((within(dialog).getByRole('checkbox', { name: 'Customer' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('compact mode is a picker without the columns section', () => {
    const dialog = open(fakeViews(), { compact: true });
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(within(dialog).getAllByRole('radio')).toHaveLength(3);
  });

  it('shows read-only and error states and disables saving', () => {
    const dialog = open(fakeViews({ status: 'readonly' }));
    expect(within(dialog).getByRole('status').textContent).toMatch(/newer version/);
    expect((within(dialog).getByLabelText('Save as new view') as HTMLInputElement).disabled).toBe(true);
  });

  it('renders notices with a dismiss action', () => {
    const views = fakeViews({ notices: ['Filter "Alice" is no longer available and was removed.'] });
    const dialog = open(views);
    expect(within(dialog).getByText('Filter "Alice" is no longer available and was removed.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dismiss' }));
    expect(views.dismissNotices).toHaveBeenCalled();
  });

  it('offers a default-sort control when the table sorts per panel', () => {
    const onChange = vi.fn();
    const dialog = open(fakeViews(), { defaultSort: { value: null, onChange } });
    fireEvent.change(within(dialog).getByLabelText('Default sort column'), { target: { value: 'model' } });
    expect(onChange).toHaveBeenCalledWith({ key: 'model', dir: 'asc' });
    expect(within(dialog).getByText('Column header sorts are temporary; set the default sort here.')).toBeTruthy();
  });
});
