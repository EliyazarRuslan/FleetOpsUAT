// @vitest-environment jsdom
import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import TrafficPage from './page';
vi.mock('next/dynamic', () => ({default: () => function Map(){return <div>Traffic map</div>;}}));
vi.mock('@tanstack/react-query', () => ({useQuery: () => ({data:undefined,isPending:false,isError:false,refetch:vi.fn()})}));
vi.mock('@/hooks/useJobMutation', () => ({useJobUpdate: () => ({mutate:vi.fn()})}));
vi.mock('./_components/DriverBoard', () => ({default: () => <div>Assignment queue</div>}));
it('puts the assignment queue before the map in reading order', () => {
  render(<TrafficPage />);
  expect(screen.getByText('Assignment queue').compareDocumentPosition(screen.getByText('Traffic map')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
