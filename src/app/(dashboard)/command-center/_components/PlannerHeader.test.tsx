// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import PlannerHeader from './PlannerHeader';

afterEach(cleanup);

it('marks the planner view segments as a joined pill', () => {
  render(<PlannerHeader
    date="2026-12-17" setDate={() => {}} pics={[]} picFilter="" setPicFilter={() => {}}
    view="table" setView={() => {}} onAddJob={() => {}}
  />);
  const views = screen.getByRole('tablist', { name: 'Planner view' });
  expect(views.getAttribute('data-pill')).toBe('joined');
  for (const tab of within(views).getAllByRole('tab')) expect(tab.hasAttribute('data-pill')).toBe(true);
});
