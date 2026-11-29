/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recoveryWorkflow } from '@/lib/mobile/workflows';
import FormSection from './FormSection';
import ModeBanner from './ModeBanner';
import MobileButton from './MobileButton';
import VisitHeader from './VisitHeader';
import { sectionMark } from './tone';
import { visitHeaderLines } from './visitHeaderLines';

afterEach(() => {
  cleanup();
});

describe('sectionMark', () => {
  it('maps each section status to a tone and a decorative glyph', () => {
    expect(sectionMark('complete')).toEqual({ tone: 'success', glyph: '✓' });
    expect(sectionMark('needs-input')).toEqual({ tone: 'warning', glyph: '!' });
    expect(sectionMark('error')).toEqual({ tone: 'danger', glyph: '!' });
    expect(sectionMark('optional')).toEqual({ tone: 'neutral', glyph: '·' });
    expect(sectionMark('locked')).toEqual({ tone: 'muted', glyph: '·' });
  });
});

describe('visitHeaderLines', () => {
  it('joins job type, time and ref; model and company', () => {
    expect(
      visitHeaderLines({ jobType: 'Detailing', time: '09:30', jobRef: 'JOB-000412', model: 'BMW 318i', company: 'Harbourline' }),
    ).toEqual({ meta: 'Detailing · 09:30 · JOB-000412', vehicle: 'BMW 318i · Harbourline' });
  });

  it('skips blanks and returns no vehicle line when both are empty', () => {
    expect(visitHeaderLines({ jobType: 'Recovery', time: null, jobRef: ' ', model: '', company: null })).toEqual({
      meta: 'Recovery',
      vehicle: null,
    });
  });
});

describe('FormSection (v2 header)', () => {
  it('keeps the title first in the toggle name; the mark is decorative', () => {
    render(
      <FormSection id="v" title="Vehicle" status="needs-input" summary="48,214 km">
        <p>fields</p>
      </FormSection>,
    );
    const toggle = screen.getByRole('button', { name: /^Vehicle/ });
    expect(toggle).toHaveTextContent('Needs input');
    expect(screen.getByText('!')).toHaveAttribute('aria-hidden');
  });
});

describe('VisitHeader (v2)', () => {
  it('shows the meta line, plate, model · company, pills and step labels', () => {
    render(
      <VisitHeader
        plate="SNL451C"
        model="BMW 318i"
        company="Harbourline"
        jobType="Detailing"
        time="09:30"
        jobRef="JOB-000412"
        location="Leng Kee Rd"
        signal={{ label: 'In progress', tone: 'info', detail: 'Started.' }}
        badges={<span>Early job</span>}
        workflow={recoveryWorkflow('ONSITE')}
      />,
    );
    expect(screen.getByText('Detailing · 09:30 · JOB-000412')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'SNL451C' })).toBeInTheDocument();
    expect(screen.getByText('BMW 318i · Harbourline')).toBeInTheDocument();
    expect(screen.getByText('Leng Kee Rd')).toBeInTheDocument();
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.getByText('Early job')).toBeInTheDocument();
    // The step labels under the bars say it — no "Step x of y" line here.
    expect(screen.queryByText('Step 2 of 3: On site')).toBeNull();
    expect(document.querySelector('[aria-current="step"]')).toHaveTextContent('On site (current step)');
  });
});

describe('ModeBanner (v2)', () => {
  it('renders a one-sentence notice without a title', () => {
    render(<ModeBanner tone="danger">Could not load the job.</ModeBanner>);
    expect(screen.getByRole('status')).toHaveTextContent('Could not load the job.');
  });
});

describe('MobileButton', () => {
  it('fires its handler and keeps its name while loading', () => {
    const onClick = vi.fn();
    const { rerender } = render(<MobileButton onClick={onClick}>Save</MobileButton>);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).toHaveBeenCalledOnce();
    rerender(
      <MobileButton onClick={onClick} loading>
        Save
      </MobileButton>,
    );
    const busy = screen.getByRole('button', { name: 'Save' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
  });
});
