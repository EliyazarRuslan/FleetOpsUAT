// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ExportButton from './ExportButton';
afterEach(cleanup);
it('renders one item as a single download link that states the scope', () => {
  render(<ExportButton items={[{type:'workshop',label:'Workshop jobs'}]} />);
  const link = screen.getByRole('link', { name: /Export \(\.xlsx\)/ });
  expect(link.getAttribute('href')).toBe('/api/export/workshop');
  expect(link.textContent).toContain('All workshop jobs');
  expect(screen.queryByRole('button')).toBeNull();
});
it('says "current filters" when the export carries filter params', () => {
  render(<ExportButton items={[{type:'recovery-completed',label:'Completed recoveries',params:{from:'2026-10-01',to:'',q:'SNC 1'}}]} />);
  const link = screen.getByRole('link', { name: /Export \(\.xlsx\)/ });
  expect(link.getAttribute('href')).toBe('/api/export/recovery-completed?from=2026-10-01&q=SNC+1');
  expect(link.textContent).toContain('Current filters');
});
it('is disabled with nothing to export', () => {
  render(<ExportButton items={[{type:'workshop',label:'Workshop jobs'}]} rowCount={0} />);
  expect(screen.queryByRole('link')).toBeNull();
  const button = screen.getByRole('button', { name: /Export \(\.xlsx\)/ }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(button.title).toBe('Nothing to export');
});
it('is disabled when the role cannot export', () => {
  render(<ExportButton items={[{type:'workshop',label:'Workshop jobs'}]} disabled title="Not permitted for your role" />);
  const button = screen.getByRole('button', { name: /Export \(\.xlsx\)/ }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(button.title).toBe('Not permitted for your role');
});
it('keeps a menu for several reports', () => {
  render(<ExportButton items={[{type:'a',label:'Jobs'},{type:'b',label:'Vehicles'}]} />);
  fireEvent.click(screen.getByRole('button', { name: 'Export (.xlsx)' }));
  expect(screen.getByRole('link', { name: 'Vehicles' }).getAttribute('href')).toBe('/api/export/b');
});
it('keeps proper nouns in the scope text', () => {
  render(<ExportButton items={[{type:'command-center',label:'Command Center jobs'}]} />);
  expect(screen.getByRole('link').textContent).toContain('All Command Center jobs');
});

it('downloads from a custom path when one is given', () => {
  render(<ExportButton items={[{ type: 'fleet-obu', label: 'OBU records', path: '/api/fleet/export/obu', params: { q: 'SBA' } }]} />);
  expect(screen.getByRole('link').getAttribute('href')).toBe('/api/fleet/export/obu?q=SBA');
});

it('states an explicit scope (e.g. the board date) when one is given', () => {
  render(<ExportButton items={[{ type: 'command-center', label: 'Command Center jobs', params: { date: '2026-10-09' }, scope: '9 Oct 2026' }]} rowCount={4} />);
  const link = screen.getByRole('link', { name: /Export \(\.xlsx\)/ });
  expect(link.textContent).toContain('· 9 Oct 2026');
  expect(link.textContent).not.toContain('Current filters');
});

const workshop = { type: 'workshop', label: 'Workshop jobs' };

it('names a partial export with formatted counts without changing the download', () => {
  render(<ExportButton items={[{ ...workshop, params: { q: 'SBA' } }]} loadedCount={1000} totalCount={4210} />);
  const link = screen.getByRole('link', { name: 'Export loaded 1,000 of 4,210' });
  expect(link.textContent).toContain('· Current filters');
  expect(link.getAttribute('href')).toBe('/api/export/workshop?q=SBA');
  expect(link.hasAttribute('download')).toBe(true);
});

it.each([{}, { loadedCount: 1000 }, { totalCount: 4210 }, { loadedCount: 1000, totalCount: 1000 }])(
  'keeps the original scope when no partial count is known (%j)', (counts) => {
    render(<ExportButton items={[workshop]} {...counts} />);
    expect(screen.getByRole('link', { name: 'Export (.xlsx)· All workshop jobs' })).toBeTruthy();
  },
);

it('labels disabled downloads and menu triggers without changing the menu items', () => {
  const counts = { loadedCount: 1000, totalCount: 4210 };
  const name = 'Export loaded 1,000 of 4,210';
  const { rerender } = render(<ExportButton items={[workshop]} disabled {...counts} />);
  expect(screen.getByRole('button', { name }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('button', { name }).textContent).toContain('· All workshop jobs');
  rerender(<ExportButton items={[workshop, { type: 'jobs', label: 'Jobs' }]} {...counts} />);
  fireEvent.click(screen.getByRole('button', { name }));
  expect(screen.getByRole('link', { name: 'Jobs' }).getAttribute('href')).toBe('/api/export/jobs');
});
