/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACTION_EFFECT } from '@/lib/mobile/statusLanguage';
import { gateReason, type GateResult } from '@/lib/jobMarking/signGates';
import { SIGN_UNKNOWN_NOTICE, SUBMIT_LOCKED_REASON, deriveNextAction, type NextActionInput } from '../_lib/nextAction';

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push }), usePathname: () => '/m/assignments/detailing' }));
import VisitActionArea, { type ActionBusy, type ActionHandlers, type StageLink } from './DetailingActionBar';

afterEach(cleanup);

const input: NextActionInput = {
  isCompleted: false, reopenStatus: null, scopeLocked: false, notStarted: false, submitError: '',
  startBlockedReason: null, manualStart: false, isReadyReturn: false, openRental: false, closeRental: false,
  submitLocked: false, showCollected: false, collected: false, showDelivered: false, delivered: false,
  showReturn: false, returned: false, showScopeCompleted: false, scopeCompleted: false, openClose: false,
  readingRequired: false, submitToWorkshop: false,
};
const idle: ActionBusy = {
  saving: false, submitting: false, scopeCompleting: false, starting: false, departing: false, collecting: false,
  returning: false, delivering: false, failing: false, reopening: false,
};
const handlers = (): ActionHandlers => ({
  onReopen: vi.fn(), onDepart: vi.fn(), onStart: vi.fn(), onCollected: vi.fn(), onDelivered: vi.fn(), onReturn: vi.fn(),
  onScopeCompleted: vi.fn(), onSubmit: vi.fn(), onSave: vi.fn(), onFailed: vi.fn(),
});
const feedback = { submitError: '', offlineFlash: false, savedFlash: false, requiredHint: null };

interface RenderExtra {
  reviewMode?: boolean;
  requiredHint?: string | null;
  h?: ActionHandlers;
  preOpenBlock?: string | null;
  preOpenWarning?: string | null;
  stageLink?: StageLink | null;
  submitError?: string;
  errorStage?: string | null;
}

function renderBar(over: Partial<NextActionInput>, extra: RenderExtra = {}) {
  const h = extra.h ?? handlers();
  const preOpen = {
    ...(extra.preOpenBlock !== undefined ? { preOpenBlock: extra.preOpenBlock } : {}),
    ...(extra.preOpenWarning !== undefined ? { preOpenWarning: extra.preOpenWarning } : {}),
  };
  render(
    <VisitActionArea
      reviewMode={extra.reviewMode ?? false}
      plan={deriveNextAction({ ...input, ...over })}
      busy={idle}
      handlers={h}
      feedback={{
        ...feedback,
        requiredHint: extra.requiredHint ?? null,
        ...preOpen,
        submitError: extra.submitError ?? '',
        errorStage: extra.errorStage ?? null,
      }}
      openRental={over.openRental ?? false}
      stageLink={extra.stageLink ?? null}
    />,
  );
  return h;
}

describe('VisitActionArea', () => {
  it('review mode shows no primary action and no Save', () => {
    renderBar({ notStarted: true, manualStart: true }, { reviewMode: true });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/Review only — nothing starts/)).toBeInTheDocument();
  });

  it('Completed Job says it completes YOUR visit only; Collected stays reachable as a chip', () => {
    const h = renderBar({ submitLocked: true, showCollected: true, collected: true, showScopeCompleted: true });
    expect(screen.getByRole('button', { name: 'Completed Job' })).toBeEnabled();
    expect(screen.getByText(ACTION_EFFECT['visit-done'])).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Collected ✓' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Completed Job' }));
    expect(h.onScopeCompleted).toHaveBeenCalledOnce();
  });

  it('a locked Submit explains itself inline', () => {
    renderBar({ submitLocked: true });
    expect(screen.getByRole('button', { name: 'Submit Job' })).toBeDisabled();
    expect(screen.getByText(SUBMIT_LOCKED_REASON)).toBeInTheDocument();
  });

  it('a blocked Start shows the CCE decision reason; Save still works', () => {
    const h = renderBar({ notStarted: true, startBlockedReason: 'Waiting for the CCE to decide Replacement Yes/No' });
    expect(screen.getByRole('button', { name: 'Start Job' })).toBeDisabled();
    expect(screen.getByText('Waiting for the CCE to decide Replacement Yes/No')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.onSave).toHaveBeenCalledOnce();
  });

  it('Submit names the job-level effect and shows missing required fields without blocking', () => {
    const h = renderBar({}, { requiredHint: 'Fill the 1 required field in Notes.' });
    expect(screen.getByText(ACTION_EFFECT['submit-report'])).toBeInTheDocument();
    expect(screen.getByText('Fill the 1 required field in Notes.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Submit Job' }));
    expect(h.onSubmit).toHaveBeenCalledOnce();
  });

  it('a finished visit shows the read-only notice, no primary', () => {
    renderBar({ scopeLocked: true });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/Your visit is done — this form is read-only/)).toBeInTheDocument();
  });

  it('open rental offers Failed Job until delivered', () => {
    renderBar({ openRental: true });
    expect(screen.getByRole('button', { name: 'Delivered' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Failed Job' })).toBeInTheDocument();
  });

  it('an undeparted Early Job leads with Depart; Start stays reachable as a chip', () => {
    const h = renderBar({
      notStarted: true, manualStart: true, readingRequired: true,
      depart: { available: true, leads: true, open: true, opensAt: '07:00' },
    });
    expect(screen.getByRole('button', { name: 'Depart' })).toBeEnabled();
    expect(screen.getByText(ACTION_EFFECT.depart)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Depart' }));
    expect(h.onDepart).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Start Job' }));
    expect(h.onStart).toHaveBeenCalledOnce();
  });

  it('a pre-open block on Delivered shows the blocked card (no override on the phone)', () => {
    renderBar({ openRental: true, showDelivered: true }, {
      preOpenBlock: 'SBA1234A pre-open POC-2026-00012 is In prep — not QC-passed. Ask the office.',
    });
    const card = screen.getByRole('alert');
    expect(card).toHaveTextContent('Pre-open QC not signed off');
    expect(card).toHaveTextContent('POC-2026-00012');
    expect(card).toHaveTextContent('Do not hand this vehicle out. Call the office before you continue.');
  });

  it('a warn-mode Delivered shows the inline notice', () => {
    renderBar({ openRental: true, showDelivered: true, delivered: true }, {
      preOpenWarning: 'SBA1234A has no pre-open check. Handed over without QC sign-off — the office has been told.',
    });
    expect(screen.getByText(/SBA1234A has no pre-open check/)).toBeInTheDocument();
    expect(screen.queryByText('Pre-open QC not signed off')).toBeNull();
  });

  it('without pre-open feedback nothing pre-open renders', () => {
    renderBar({ openRental: true }, { preOpenBlock: null, preOpenWarning: null });
    expect(screen.queryByText('Pre-open QC not signed off')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  describe('sign gates', () => {
    const custIn = { sectionKey: 'cust-in', label: 'Customer car · In' };
    const blockedGate: GateResult = { missing: [custIn], unknown: false, reason: gateReason([custIn]) };
    const pairVisit = { submitLocked: true, showCollected: true, showDelivered: true, showScopeCompleted: true };

    it('a gated primary is disabled with the reason and links to the stage on the voucher (saving the job first)', async () => {
      const onBeforeLeave = vi.fn(async () => true);
      renderBar({ ...pairVisit, signGates: { collected: blockedGate } }, { stageLink: { target: { kind: 'voucher', voucherId: 9 }, onBeforeLeave } });
      expect(screen.getByRole('button', { name: 'Collected' })).toBeDisabled();
      expect(screen.getByText('Customer car · In not signed')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Open voucher' }));
      await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/m/voucher-forms/detail?id=9&from=job#voucher-section-cust-in'));
      expect(onBeforeLeave).toHaveBeenCalled();
    });

    it('a gated chip is disabled and says why', () => {
      const h = renderBar({ ...pairVisit, collected: true, signGates: { delivered: blockedGate } });
      expect(screen.getByRole('button', { name: 'Delivered' })).toBeDisabled();
      expect(screen.getByText('Customer car · In not signed')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Delivered' }));
      expect(h.onDelivered).not.toHaveBeenCalled();
    });

    it('unknown signatures: the action stays enabled with the soft notice', () => {
      renderBar({ ...pairVisit, signGates: { collected: { missing: [], unknown: true, reason: null } } });
      expect(screen.getByRole('button', { name: 'Collected' })).toBeEnabled();
      expect(screen.getByText(SIGN_UNKNOWN_NOTICE)).toBeInTheDocument();
    });

    it('no Open voucher link without a gate', () => {
      renderBar(pairVisit, { stageLink: { target: { kind: 'voucher', voucherId: 9 } } });
      expect(screen.queryByRole('button', { name: 'Open voucher' })).toBeNull();
    });

    it('no voucher yet: the link goes to the marking on this page', () => {
      renderBar({ ...pairVisit, signGates: { collected: blockedGate } }, { stageLink: { target: { kind: 'marking' } } });
      expect(screen.queryByRole('button', { name: 'Open voucher' })).toBeNull();
      expect(screen.getByRole('link', { name: 'Mark vehicle condition' })).toHaveAttribute('href', '#sec-vehicle');
    });

    it('a refusal at the press (or from the server) shows its alert with the link to the stage', async () => {
      renderBar(pairVisit, {
        stageLink: { target: { kind: 'voucher', voucherId: 9 } },
        submitError: 'Replacement · In not signed',
        errorStage: 'repl-in',
      });
      expect(screen.getByRole('alert')).toHaveTextContent('Replacement · In not signed');
      fireEvent.click(screen.getByRole('button', { name: 'Open voucher' }));
      await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/m/voucher-forms/detail?id=9&from=job#voucher-section-repl-in'));
    });

    it('V1: a chip and the primary blocked by the same gate show the reason once (beside the primary)', () => {
      renderBar({ ...pairVisit, signGates: { collected: blockedGate, delivered: blockedGate } });
      expect(screen.getByRole('button', { name: 'Collected' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Delivered' })).toBeDisabled();
      expect(screen.getAllByText('Customer car · In not signed')).toHaveLength(1);
      // The one line left is the primary's own reason, wired to it.
      const describedBy = screen.getByRole('button', { name: 'Collected' }).getAttribute('aria-describedby') ?? '';
      expect(document.getElementById(describedBy)).toHaveTextContent('Customer car · In not signed');
    });

    it('V1: a chip with a different reason keeps its own line', () => {
      const repl = { sectionKey: 'repl-out', label: 'Replacement · Out' };
      renderBar({ ...pairVisit, signGates: { collected: blockedGate, delivered: { missing: [repl], unknown: false, reason: gateReason([repl]) } } });
      expect(screen.getByText('Customer car · In not signed')).toBeInTheDocument();
      expect(screen.getByText('Replacement · Out not signed')).toBeInTheDocument();
    });

    it('V2: the Open voucher link sits right under the reason, below the chips and above the buttons', () => {
      renderBar({ ...pairVisit, signGates: { collected: blockedGate } }, { stageLink: { target: { kind: 'voucher', voucherId: 9 } } });
      const reason = screen.getByText('Customer car · In not signed');
      const link = screen.getByRole('button', { name: 'Open voucher' });
      const chip = screen.getByRole('button', { name: 'Completed Job' });
      const primary = screen.getByRole('button', { name: 'Collected' });
      const after = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      expect(after(chip, link)).toBe(true);
      expect(after(reason, link)).toBe(true);
      expect(after(link, primary)).toBe(true);
    });

    it('an ordinary error shows no link', () => {
      renderBar(pairVisit, { stageLink: { target: { kind: 'voucher', voucherId: 9 } }, submitError: 'Save failed.' });
      expect(screen.queryByRole('button', { name: 'Open voucher' })).toBeNull();
    });
  });
});
