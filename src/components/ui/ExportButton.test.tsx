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
