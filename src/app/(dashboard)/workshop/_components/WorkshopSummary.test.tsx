// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import WorkshopSummary from './WorkshopSummary';

afterEach(cleanup);
it('labels overdue and upcoming dates honestly', () => {
  const client = new QueryClient();
  client.setQueryData(['workshop-summary'], {success:true,data:{byStatus:[],byWorkshop:[],readySoon:[{id:'1',vehicleNumber:'TEST1',workshopName:'Workshop',estimatedReadyAt:'2020-01-01T00:00:00Z'}]}});
  render(<QueryClientProvider client={client}><WorkshopSummary /></QueryClientProvider>);
  expect(screen.getByRole('heading',{name:'Overdue & due soon'})).toBeTruthy();
});
it('shows only the five busiest workshop groups until expanded', () => {
  const client = new QueryClient();
  client.setQueryData(['workshop-summary'], { success: true, data: {
    byStatus: [], readySoon: [],
    byWorkshop: Array.from({ length: 8 }, (_, i) => ({ workshopName: `Workshop ${i}`, active: i + 1, avgDays: 2 })),
  } });
  render(<QueryClientProvider client={client}><WorkshopSummary /></QueryClientProvider>);
  expect(screen.queryByText('Workshop 0')).toBeNull();
  expect(screen.getByText('Workshop 7')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'View all 8 workshop groups' }));
  expect(screen.getByText('Workshop 0')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Show busiest five' }));
  expect(screen.queryByText('Workshop 0')).toBeNull();
});
