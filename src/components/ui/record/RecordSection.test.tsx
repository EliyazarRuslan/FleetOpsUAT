// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import RecordSection from './RecordSection';
import { sectionAnchorId } from './sectionAnchorId';
import RecordSectionNav from './RecordSectionNav';

afterEach(cleanup);

describe('sectionAnchorId', () => {
  it('derives a deterministic kebab id', () => {
    expect(sectionAnchorId('Inspections & Compliance')).toBe('section-inspections-compliance');
    expect(sectionAnchorId('  Vehicle & Notes ')).toBe('section-vehicle-notes');
  });
});

describe('RecordSection', () => {
  it('is a section labelled by its heading', () => {
    render(<RecordSection title="Operations"><p>body</p></RecordSection>);
    const region = screen.getByRole('region', { name: 'Operations' });
    expect(region.tagName).toBe('SECTION');
    expect(screen.getByRole('heading', { name: 'Operations' }).tagName).toBe('H4');
  });

  it('keeps the classic card by default and drops the card for flat', () => {
    const { container } = render(<RecordSection title="Keys">x</RecordSection>);
    expect(container.querySelector('section')!.className).toContain('rounded-lg');
    expect(container.querySelector('section')!.className).toContain('shadow-[var(--shadow-card)]');
    cleanup();
    const { container: flat } = render(<RecordSection title="Keys" flat>x</RecordSection>);
    const cls = flat.querySelector('section')!.className;
    expect(cls).not.toContain('rounded');
    expect(cls).not.toContain('shadow');
    expect(cls).toContain('border-b');
  });

  it('only sets the anchor id when asked (inline expansions render twice)', () => {
    const { container } = render(<RecordSection title="Keys">x</RecordSection>);
    expect(container.querySelector('section')!.id).toBe('');
    cleanup();
    const { container: c2 } = render(<RecordSection title="Keys" anchor>x</RecordSection>);
    expect(c2.querySelector('section')!.id).toBe('section-keys');
    expect(c2.querySelector('section')!.className).toContain('scroll-mt');
  });

  it('two sections with the same title still get unique heading ids', () => {
    const { container } = render(<><RecordSection title="Remarks">a</RecordSection><RecordSection title="Remarks">b</RecordSection></>);
    const ids = [...container.querySelectorAll('h4')].map((h) => h.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('renders the header action and merges className', () => {
    const { container } = render(
      <RecordSection title="Job Details" headerAction={<button type="button">History</button>} className="lg:col-span-3">x</RecordSection>,
    );
    expect(screen.getByRole('button', { name: 'History' })).toBeTruthy();
    expect(container.querySelector('section')!.className).toContain('lg:col-span-3');
    expect(container.querySelector('[style]')).toBeNull();
  });
});

describe('RecordSectionNav', () => {
  const six = ['Operations', 'Servicing', 'Inspections', 'Registration', 'Keys', 'Remarks'].map((label) => ({ id: sectionAnchorId(label), label }));

  it('renders nothing below the six-section threshold', () => {
    const { container } = render(<RecordSectionNav sections={six.slice(0, 5)} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders anchor links matching sectionAnchorId at the threshold', () => {
    render(<RecordSectionNav sections={six} />);
    const nav = screen.getByRole('navigation', { name: 'Sections' });
    const links = [...nav.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(six.map((sct) => `#${sct.id}`));
    expect(links[1].getAttribute('href')).toBe('#section-servicing');
    expect(nav.className).not.toMatch(/\bsticky\b/);
  });

  it('honours a custom threshold', () => {
    render(<RecordSectionNav sections={six.slice(0, 2)} minSections={2} />);
    expect(screen.getByRole('navigation', { name: 'Sections' })).toBeTruthy();
  });
});
