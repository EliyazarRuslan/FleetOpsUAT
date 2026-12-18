import { describe, expect, it } from 'vitest';
import { gateReason, type GateResult } from '@/lib/jobMarking/signGates';
import { AGREEMENT_SIGN_REASON, deriveNextAction, type NextActionInput } from './nextAction';

const base: NextActionInput = {
  isCompleted: false, reopenStatus: null, scopeLocked: false, notStarted: false, submitError: '',
  startBlockedReason: null, manualStart: false, isReadyReturn: false, openRental: true, closeRental: false,
  submitLocked: false, showCollected: false, collected: false, showDelivered: true, delivered: false,
  showReturn: false, returned: false, showScopeCompleted: true, scopeCompleted: false, openClose: false,
  readingRequired: false, submitToWorkshop: false,
};
const at = (over: Partial<NextActionInput>) => deriveNextAction({ ...base, ...over });

describe('Delivered and the rental agreement', () => {
  it('Open Rental: Delivered locked with the reason and the sign-screen link', () => {
    const plan = at({ agreementToSign: true });
    expect(plan.mode).toBe('open-rental');
    expect(plan.primary).toMatchObject({ kind: 'delivered', disabledReason: AGREEMENT_SIGN_REASON, openAgreement: true });
    expect(AGREEMENT_SIGN_REASON).toBe('Customer must sign the rental agreement.');
  });

  it('Open-Close leg: Delivered/Collected locked the same way', () => {
    const plan = at({ agreementToSign: true, openClose: true });
    expect(plan.primary).toMatchObject({ label: 'Delivered/Collected', disabledReason: AGREEMENT_SIGN_REASON, openAgreement: true });
  });

  it('a queued sign or can\'t-sign leaves Delivered enabled', () => {
    expect(at({ agreementToSign: true, agreementPending: 'sign' }).primary).toMatchObject({ disabledReason: null });
    expect(at({ agreementToSign: true, agreementPending: 'unable' }).primary?.openAgreement).toBeUndefined();
  });

  it('no agreement, or already delivered: no gate', () => {
    expect(at({ agreementToSign: false }).primary).toMatchObject({ kind: 'delivered', disabledReason: null });
    const done = at({ agreementToSign: true, delivered: true });
    expect(done.primary?.kind).toBe('scope-completed');
    expect(done.primary?.disabledReason).toBeNull();
  });

  it('wins over a voucher sign gate on the same press', () => {
    const gate: GateResult = { reason: gateReason([{ sectionKey: 'out', label: 'Out' }] as never), missing: [{ sectionKey: 'out' }], unknown: false } as unknown as GateResult;
    const plan = at({ agreementToSign: true, signGates: { delivered: gate } });
    expect(plan.primary).toMatchObject({ disabledReason: AGREEMENT_SIGN_REASON, openAgreement: true });
    expect(plan.primary?.openVoucherStage).toBeUndefined();
  });

  it('another (non-handover) visit of the same job is not held', () => {
    const plan = at({ openRental: false, openClose: false, showScopeCompleted: false, agreementToSign: true });
    const chip = plan.others.find((o) => o.kind === 'delivered');
    expect(chip).toMatchObject({ blocked: false });
    expect(chip?.openAgreement).toBeUndefined();
  });
});
