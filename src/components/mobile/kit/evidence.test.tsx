/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { deriveReceiptView, type CompletionReceipt as Receipt } from '@/lib/mobile/receipt';
import CaptureChecklist from './CaptureChecklist';
import { captureRows } from '@/lib/mobile/capture';
import CompletionReceipt from './CompletionReceipt';
import EvidenceWord from './EvidenceWord';
import { EVIDENCE_STATUS } from '@/lib/mobile/statusLanguage';

afterEach(() => cleanup());

const receipt: Receipt = {
  title: 'Detailing Form',
  plate: 'SGP1234A',
  jobRef: null,
  visit: null,
  submittedAt: 1_800_000_000_000,
  work: 'submitted',
  evidence: { received: 2, onPhone: 0, needsRetry: 0, lost: 0 },
  evidenceMatch: [],
  job: { completed: false },
  claim: null,
  showOn: '/m/assignments',
};
const view = deriveReceiptView(receipt, { items: [], seen: new Set(), now: 1_800_000_000_000 });

describe('CompletionReceipt — motion', () => {
  it('animates in only when motion is allowed', () => {
    render(<CompletionReceipt title="Detailing Form" view={view} reducedMotion={false} onDismiss={() => undefined} />);
    expect(screen.getByTestId('completion-receipt')).toHaveClass('animate-scale-in');
  });

  it('has no animation class when reduced motion is preferred', () => {
    render(<CompletionReceipt title="Detailing Form" view={view} reducedMotion onDismiss={() => undefined} />);
    expect(screen.getByTestId('completion-receipt')).not.toHaveClass('animate-scale-in');
  });

  it('reads as text: headline, plate, evidence and Done', () => {
    render(<CompletionReceipt title="Detailing Form" view={view} reducedMotion onDismiss={() => undefined} />);
    expect(screen.getByRole('heading', { name: /Submitted/ })).toBeInTheDocument();
    expect(screen.getByText('SGP1234A')).toBeInTheDocument();
    expect(screen.getByText('2 received')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });
});

describe('CaptureChecklist', () => {
  const categories = [
    { anchorId: 'c-front', label: 'Front', required: true, received: 0, onPhone: 0 },
    { anchorId: 'c-back', label: 'Back', required: true, received: 0, onPhone: 2 },
    { anchorId: 'c-dash', label: 'Dashboard', required: false, received: 3, onPhone: 0 },
    { anchorId: 'c-obu', label: 'OBU', required: false, received: 0, onPhone: 0 },
  ];

  it('derives required-missing distinctly from captured-on-phone and all-received', () => {
    expect(captureRows(categories).map((r) => r.state)).toEqual(['required-missing', 'on-phone', 'all-received', 'not-taken']);
  });

  it('renders each category in order with a jump link and its state in text', () => {
    render(<CaptureChecklist categories={categories} />);
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['#c-front', '#c-back', '#c-dash', '#c-obu']);
    expect(links[0]).toHaveTextContent('Required — missing');
    expect(links[1]).toHaveTextContent('2On this phone');
    expect(links[2]).toHaveTextContent('3All received');
    expect(links[3]).toHaveTextContent('Not taken');
  });
});

describe('EvidenceWord', () => {
  it('carries an icon plus the label and the detail for screen readers', () => {
    const { container } = render(<EvidenceWord word={EVIDENCE_STATUS['needs-retry']} count={1} />);
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container).toHaveTextContent('1Needs retry. Upload stopped. Open Sync to retry.');
  });
});
