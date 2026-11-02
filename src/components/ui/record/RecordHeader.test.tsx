// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import RecordHeader from './RecordHeader';

afterEach(cleanup);

describe('RecordHeader', () => {
  it('renders the identifier as an h3 by default with the eyebrow above it', () => {
    render(<RecordHeader eyebrow="Vehicle" title="SGB1234A" />);
    const heading = screen.getByRole('heading', { level: 3, name: 'SGB1234A' });
    expect(heading.className).toContain('break-words');
    expect(screen.getByText('Vehicle')).toBeTruthy();
  });

  it('supports h2 with an id for aria-labelledby (dialogs)', () => {
    render(<RecordHeader title="SGB1234A" titleAs="h2" titleId="job-expand-title" density="dialog" />);
    expect(screen.getByRole('heading', { level: 2 }).id).toBe('job-expand-title');
  });

  it('passes the status tone through to StatusBadge and keeps the label text', () => {
    render(<RecordHeader title="SGB1234A" statuses={[{ label: 'Overdue', tone: 'danger', title: 'Servicing status' }]} />);
    const badge = screen.getByText('Overdue');
    expect(badge.className).toContain('--status-danger-bg');
    expect(badge.parentElement!.getAttribute('title')).toBe('Servicing status');
  });

  it('renders extra badges after the statuses', () => {
    render(<RecordHeader title="X" statuses={[{ label: 'Pending', tone: 'neutral' }]} badges={<span>Open Rental</span>} />);
    expect(screen.getByText('Open Rental')).toBeTruthy();
  });

  it('drops empty context items rather than dashing them', () => {
    render(<RecordHeader title="SGB1234A" context={['Toyota Hiace', '', null, '  ', 'Acme Pte Ltd']} />);
    const ctx = screen.getByTestId('record-header-context');
    expect(ctx.textContent).toBe('Toyota Hiace·Acme Pte Ltd');
    expect(ctx.textContent).not.toContain('—');
  });

  it('labels metrics in text and marks overdue values with words, not colour alone', () => {
    render(
      <RecordHeader
        title="SGB1234A"
        metrics={[
          { label: 'SVC', value: '3d', overdue: true },
          { label: 'LTA', value: '40d' },
        ]}
      />,
    );
    const svc = screen.getByText(/SVC/);
    expect(svc.textContent).toBe('SVC 3d overdue');
    expect(svc.className).toContain('--status-danger-fg');
    expect(screen.getByText(/LTA/).textContent).toBe('LTA 40d');
  });

  it('renders related-record links and the actions slot', () => {
    render(
      <RecordHeader
        title="SGB1234A"
        related={[{ label: 'Vehicle history', href: '/vehicle-history?vehicle=SGB1234A' }]}
        actions={<button type="button">Reopen Job</button>}
      />,
    );
    expect(screen.getByRole('link', { name: 'Vehicle history' }).getAttribute('href')).toBe('/vehicle-history?vehicle=SGB1234A');
    expect(screen.getByRole('button', { name: 'Reopen Job' })).toBeTruthy();
  });

  it('is not sticky and emits no inline styles', () => {
    const { container } = render(<RecordHeader title="X" statuses={[{ label: 'OK', tone: 'success' }]} metrics={[{ label: 'SVC', value: '1d' }]} />);
    expect(container.innerHTML).not.toMatch(/\bsticky\b/);
    expect(container.querySelector('[style]')).toBeNull();
  });

  it('wraps on narrow widths', () => {
    const { container } = render(<RecordHeader title="X" actions={<span>a</span>} />);
    expect(container.innerHTML).toContain('flex-wrap');
    expect(container.innerHTML).toContain('min-w-0');
  });
});
