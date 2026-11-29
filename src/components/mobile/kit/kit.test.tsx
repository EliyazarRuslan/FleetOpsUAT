/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recoveryWorkflow } from '@/lib/mobile/workflows';
import FormSection from './FormSection';
import StickyActionBar from './StickyActionBar';
import SummaryCard from './SummaryCard';
import VehicleIdentity from './VehicleIdentity';
import VehicleRefs from './VehicleRefs';
import VisitProgress from './VisitProgress';
import { isSectionOpen } from './sectionState';
import SectionJumpList from './SectionJumpList';
import { requestSectionOpen } from './sectionNav';
import { act } from '@testing-library/react';

afterEach(() => {
  // No global auto-cleanup in this repo — keep each test's DOM isolated.
  cleanup();
});

describe('VisitProgress', () => {
  it('marks the current step with aria-current and states it in text', () => {
    render(<VisitProgress workflow={recoveryWorkflow('ONSITE')!} />);
    expect(screen.getByText('Step 2 of 3: On site')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Recovery progress' });
    const current = list.querySelector('[aria-current="step"]');
    expect(current).toHaveTextContent('On site (current step)');
    expect(list).toHaveTextContent('Dispatched (done)');
  });

  it('summary={false} leaves the step labels to say it', () => {
    render(<VisitProgress workflow={recoveryWorkflow('ONSITE')!} summary={false} />);
    expect(screen.queryByText('Step 2 of 3: On site')).toBeNull();
    expect(screen.getByRole('list', { name: 'Recovery progress' })).toHaveTextContent('On site (current step)');
  });

  it('has no current step once complete', () => {
    render(<VisitProgress workflow={recoveryWorkflow('RECOVERED')!} compact />);
    expect(document.querySelector('[aria-current="step"]')).toBeNull();
    expect(screen.getByText('All 3 steps done')).toBeInTheDocument();
  });
});

describe('StickyActionBar', () => {
  it('shows the disabled reason inline and links it to the button', () => {
    const onClick = vi.fn();
    render(
      <StickyActionBar
        primary={{ label: 'Submit report', onClick, disabledReason: 'Add the dashboard reading first' }}
        secondary={{ label: 'Save', onClick: vi.fn() }}
      />,
    );
    const button = screen.getByRole('button', { name: 'Submit report' });
    expect(button).toBeDisabled();
    const reason = screen.getByText('Add the dashboard reading first');
    expect(button).toHaveAttribute('aria-describedby', reason.id);
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('enables the primary when there is no reason', () => {
    const onClick = vi.fn();
    render(<StickyActionBar primary={{ label: 'Continue', onClick }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe('SummaryCard', () => {
  it('shows facts read-only, flags missing ones, and offers Edit only when permitted', () => {
    const { rerender } = render(
      <SummaryCard title="Vehicle" facts={[{ label: 'Plate', value: 'SGL1' }, { label: 'Model', value: '' }]} />,
    );
    expect(screen.getByText('SGL1')).toBeInTheDocument();
    expect(screen.getByText('Not provided')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    const onEdit = vi.fn();
    rerender(<SummaryCard title="Vehicle" facts={[]} onEdit={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Vehicle' }));
    expect(onEdit).toHaveBeenCalledOnce();
  });
});

describe('FormSection', () => {
  it('opens itself on error, keeps fields mounted when closed, and shows the summary', () => {
    const { rerender } = render(
      <FormSection id="veh" title="Vehicle" status="complete" summary="SGL1 · Hilux">
        <input aria-label="Plate" />
      </FormSection>,
    );
    const toggle = screen.getByRole('button', { name: /Vehicle/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('SGL1 · Hilux')).toBeInTheDocument();
    expect(screen.getByText('Done')).toBeInTheDocument();
    // Hidden, not unmounted — typed input survives collapsing.
    expect(screen.getByLabelText('Plate', { selector: 'input' })).not.toBeVisible();

    rerender(
      <FormSection id="veh" title="Vehicle" status="error" summary="SGL1 · Hilux">
        <input aria-label="Plate" />
      </FormSection>,
    );
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Fix this')).toBeInTheDocument();
  });

  it('shows the peek (outside the toggle) only while closed', () => {
    render(
      <FormSection id="cust" title="Customer" status="complete" summary="ACME" peek={<a href="tel:+6590000000">Call</a>}>
        <p>fields</p>
      </FormSection>,
    );
    const toggle = screen.getByRole('button', { name: /Customer/ });
    expect(screen.getByRole('link', { name: 'Call' })).toBeInTheDocument();
    expect(toggle).not.toContainElement(screen.getByRole('link', { name: 'Call' }));
    fireEvent.click(toggle);
    expect(screen.queryByRole('link', { name: 'Call' })).toBeNull();
  });

  it('lets the user close a section that needs input', () => {
    render(
      <FormSection id="c" title="Customer" status="needs-input">
        <p>fields</p>
      </FormSection>,
    );
    const toggle = screen.getByRole('button', { name: /Customer/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('sectionState', () => {
  it('a user choice holds only while the status is unchanged', () => {
    expect(isSectionOpen('error', null)).toBe(true);
    expect(isSectionOpen('complete', null)).toBe(false);
    expect(isSectionOpen('complete', null, true)).toBe(true);
    expect(isSectionOpen('error', { open: false, status: 'error' })).toBe(false);
    expect(isSectionOpen('error', { open: false, status: 'complete' })).toBe(true);
  });
});

describe('VehicleIdentity + VehicleRefs', () => {
  it('leads with the plate, keeps one signal, and hides refs behind a disclosure', () => {
    const onOpen = vi.fn();
    render(
      <>
        <VehicleIdentity
          plate="SGL1234A"
          model="Hilux"
          jobType="Breakdown"
          task="Flat tyre"
          location="10 Tuas Avenue 2, Singapore 639449"
          ownership={{ kind: 'pool', label: 'Open pool' }}
          signal={{ label: 'Urgent', tone: 'danger', detail: 'Urgency: URGENT · Severity: HIGH' }}
          onOpen={onOpen}
          openHint="open recovery"
        />
        <VehicleRefs refs={[{ label: 'Job no.', value: 'CRSR001', code: true }, { label: 'Empty', value: ' ' }]} />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'SGL1234A, open recovery' }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(screen.getByText('10 Tuas Avenue 2, Singapore 639449')).toBeInTheDocument();
    expect(screen.getAllByText(/Urgent/)).toHaveLength(1);
    expect(screen.getByText('Job details')).toBeInTheDocument();
    expect(screen.queryByText('Empty')).toBeNull();
  });
});

describe('jumping to a collapsed section', () => {
  const sections = (
    <>
      <SectionJumpList
        sections={[
          { id: 'sec-a', title: 'Alpha', status: 'complete' },
          { id: 'sec-b', title: 'Bravo', status: 'complete' },
        ]}
      />
      <FormSection id="sec-a" title="Alpha" status="complete">
        <p>alpha fields</p>
      </FormSection>
      <FormSection id="sec-b" title="Bravo" status="complete">
        <p>bravo fields</p>
      </FormSection>
    </>
  );

  it('a jump link opens the collapsed target section (and only it)', () => {
    render(sections);
    const bravo = screen.getByRole('button', { name: /^Bravo/ });
    expect(bravo).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('link', { name: /Bravo/ }));
    expect(bravo).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /^Alpha/ })).toHaveAttribute('aria-expanded', 'false');
  });

  it('requestSectionOpen (Edit buttons) and a #hash both open it', () => {
    render(sections);
    act(() => requestSectionOpen('sec-a'));
    expect(screen.getByRole('button', { name: /^Alpha/ })).toHaveAttribute('aria-expanded', 'true');
    act(() => {
      window.location.hash = '#sec-b';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByRole('button', { name: /^Bravo/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('a locked section reads "Read only" and stays closed', () => {
    render(
      <FormSection id="l" title="Locked" status="locked">
        <p>x</p>
      </FormSection>,
    );
    expect(screen.getByRole('button', { name: /Locked/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Read only')).toBeInTheDocument();
  });
});

describe('StickyActionBar — read-only and effect', () => {
  it('renders no buttons without a primary or secondary (review mode)', () => {
    render(<StickyActionBar status={<p>Review only</p>} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Review only')).toBeInTheDocument();
  });

  it('says what the primary changes and links it to the button', () => {
    render(<StickyActionBar primary={{ label: 'Completed Job', onClick: vi.fn(), effect: 'Marks only your visit as done — the job stays open.' }} />);
    const effect = screen.getByText('Marks only your visit as done — the job stays open.');
    expect(screen.getByRole('button', { name: 'Completed Job' })).toHaveAttribute('aria-describedby', effect.id);
  });
});
