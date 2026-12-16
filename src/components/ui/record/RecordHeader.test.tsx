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

  it('keeps hyphenated record IDs whole and reserves the title column', () => {
    render(<RecordHeader title="JOB-2026-100" />);
    const id = screen.getByText('JOB-2026-100');
    expect(id.tagName).toBe('SPAN');
    expect(id.classList).toContain('whitespace-nowrap');
    expect(id.closest('[class*="min-w-[min(30rem,100%)]"]')).toBeTruthy();
  });

  it('wraps long names without clipping the full title', () => {
    const title = 'North Coast Engineering and Transport Services International Operations and Logistics Division';
    render(<RecordHeader title={title} />);
    const heading = screen.getByRole('heading', { name: title });
    expect(heading.classList).toContain('break-words');
    expect(heading.className).not.toMatch(/line-clamp|truncate|overflow-hidden|whitespace-nowrap/);
    expect(heading.querySelector('.whitespace-nowrap')).toBeNull();
  });

  it('keeps one status region mounted and updates its text throughout loading', () => {
    const { rerender } = render(<RecordHeader title="JOB-100" />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');

    rerender(<RecordHeader title="JOB-100" loading />);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('Loading');

    rerender(<RecordHeader title="JOB-100" />);
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('');
  });

  it.each(['inline', 'page', 'dialog'] as const)('reserves the %s header slots while loading', (density) => {
    const props = {
      density, title: 'JOB-2026-100', eyebrow: 'Job', context: ['Vehicle'],
      statuses: [{ label: 'Pending', tone: 'neutral' as const }],
      metrics: [{ label: 'Days', value: '3' }], actions: <button>Reopen</button>,
    };
    const { container, rerender } = render(<RecordHeader {...props} loading />);
    const header = container.querySelector('header')!;
    expect(header.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('status').textContent).toBe('Loading');
    expect(header.textContent).not.toContain(props.title);
    expect(screen.getByText('Reopen').closest('[inert][aria-hidden="true"]')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    const blocks = header.querySelectorAll('[data-skeleton]');
    expect(blocks).toHaveLength(6);
    for (const block of blocks) expect(block.getAttribute('aria-hidden')).toBe('true');
    expect(header.querySelector('[style]')).toBeNull();
    rerender(<RecordHeader {...props} />);
    expect(header.hasAttribute('aria-busy')).toBe(false);
    expect(header.querySelector('[data-skeleton]')).toBeNull();
    expect(screen.getByRole('heading').textContent).toBe(props.title);
    expect(screen.getByRole('button').closest('[inert]')).toBeNull();
  });

  it('omits absent slots even while loading', () => {
    const { container } = render(<RecordHeader title="" loading />);
    expect(container.querySelectorAll('[data-skeleton]')).toHaveLength(1);
  });

  it('supports h2 with an id for aria-labelledby (dialogs)', () => {
    render(<RecordHeader title="SGB1234A" titleAs="h2" titleId="job-expand-title" density="dialog" />);
    expect(screen.getByRole('heading', { level: 2 }).id).toBe('job-expand-title');
  });

  it('passes the status tone through to StatusBadge and keeps the label text', () => {
    render(<RecordHeader title="SGB1234A" statuses={[{ label: 'Overdue', tone: 'danger', title: 'Servicing status' }]} />);
    const badge = screen.getByText('Overdue');
    expect(badge.hasAttribute('data-pill')).toBe(true);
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
