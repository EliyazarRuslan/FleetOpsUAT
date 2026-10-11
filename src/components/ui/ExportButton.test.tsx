// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ExportButton from './ExportButton';
afterEach(cleanup);
it('makes unfiltered scope explicit and uses an ordinary link disclosure', () => {
  render(<ExportButton items={[{type:'workshop',label:'Workshop jobs'}]} />);
  fireEvent.click(screen.getByRole('button',{name:'Export all'}));
  expect(screen.queryByRole('menu')).toBeNull();
  expect(screen.getByRole('link',{name:'Workshop jobs'}).getAttribute('href')).toBe('/api/export/workshop');
});
it('appends item params to the download link', () => {
  render(<ExportButton items={[{type:'recovery-completed',label:'Completed recoveries',params:{from:'2026-10-01',to:'',q:'SNC 1'}}]} />);
  fireEvent.click(screen.getByRole('button',{name:'Export all'}));
  expect(screen.getByRole('link',{name:'Completed recoveries'}).getAttribute('href'))
    .toBe('/api/export/recovery-completed?from=2026-10-01&q=SNC+1');
});
