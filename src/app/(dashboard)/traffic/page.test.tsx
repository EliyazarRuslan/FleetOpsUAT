// @vitest-environment jsdom
import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import TrafficPage from './page';
vi.mock('next/dynamic', () => ({default: () => function Map(){return <div>Traffic map</div>;}}));
vi.mock('@tanstack/react-query', () => ({useQuery: () => ({data:undefined,isPending:false,isError:false,refetch:vi.fn()})}));
vi.mock('@/hooks/useJobMutation', () => ({useJobUpdate: () => ({mutate:vi.fn()})}));
vi.mock('./_components/DriverBoard', () => ({default: () => <div>Assignment queue</div>}));
it('puts the map before the driver assignments in reading order', () => {
  render(<TrafficPage />);
  expect(screen.getByRole('heading', { name: 'Traffic' })).toBeTruthy();
  expect(screen.getByText('Traffic map').compareDocumentPosition(screen.getByText('Assignment queue')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
