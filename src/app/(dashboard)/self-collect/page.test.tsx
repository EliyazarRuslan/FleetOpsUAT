// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import SelfCollectPage from './page';

const params = new URLSearchParams();
vi.mock('next/navigation', () => ({ useSearchParams: () => params }));
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({
    data: Array.from({ length: 51 }, (_, id) => ({
      id: String(id), title: 'Collection', status: 'COMPLETED', jobType: 'SELF_COLLECT_PREP',
    })),
  }),
}));

afterEach(() => { cleanup(); params.delete('tab'); });

it('keeps the card page through merged query refreshes and resets on a tab change', () => {
  const { rerender } = render(<SelfCollectPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  rerender(<SelfCollectPage />);
  expect(screen.getByText('Showing 51–51 of 51')).toBeTruthy();
  params.set('tab', 'ready');
  rerender(<SelfCollectPage />);
  expect(screen.getByText('Showing 1–50 of 51')).toBeTruthy();
});
