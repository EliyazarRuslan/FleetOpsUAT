import { describe, expect, it } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import { buildInitialFormData, sectionProgress, visibleSignatureSlots } from './formHelpers';

const card = {
  vehicleNumber: 'SNB4821K',
  vehicleModel: 'Toyota Hiace',
  replacementVehicle: 'GBL1234A',
  replacementVehicleModel: 'Nissan NV200',
  company: 'Acme Pte Ltd',
  detailNo: 'D-1',
} as unknown as DetailingCard;

describe('buildInitialFormData', () => {
  it('exchange: the replacement section prefills the replacement vehicle, not the customer one', () => {
    const data = buildInitialFormData(getVoucherTemplate('exchange-commercial'), card, 'Ahmad');
    expect(data['cust-in.regNo']).toBe('SNB4821K');
    expect(data['cust-in.model']).toBe('Toyota Hiace');
    expect(data['repl-out.regNo']).toBe('GBL1234A');
    expect(data['repl-out.model']).toBe('Nissan NV200');
  });

  it('exchange: no replacement on the card leaves the replacement plate blank', () => {
    const data = buildInitialFormData(
      getVoucherTemplate('exchange-passenger'),
      { ...card, replacementVehicle: null, replacementVehicleModel: null },
      'Ahmad',
    );
    expect(data['repl-out.regNo']).toBeUndefined();
    expect(data['repl-out.model']).toBeUndefined();
  });

  it('rental sections prefill the job vehicle', () => {
    const data = buildInitialFormData(getVoucherTemplate('rental-st-commercial'), card, 'Ahmad');
    const plates = Object.entries(data).filter(([, v]) => v === 'SNB4821K').map(([k]) => k);
    expect(plates.length).toBeGreaterThan(0);
    expect(Object.values(data)).not.toContain('GBL1234A');
  });

  it('manual voucher (no card) still fills CCR name', () => {
    const data = buildInitialFormData(getVoucherTemplate('exchange-commercial'), null, 'Ahmad');
    expect(data['cust-in.staff']).toBe('Ahmad');
    expect(data['repl-out.regNo']).toBeUndefined();
  });
});

describe('visibleSignatureSlots', () => {
  const sig = (slotKey: string) => ({ slotKey, name: 'x', url: '/uploads/x.png', signedAt: '2026-11-16T09:00:00' });

  it('exchange shows the slot of every stage', () => {
    const t = getVoucherTemplate('exchange-passenger');
    expect(visibleSignatureSlots(t, [sig('cust-in-customer')]).map((e) => e.slot.key))
      .toEqual(['cust-in-customer', 'cust-out-customer', 'repl-out-customer', 'repl-in-customer']);
  });

  it('rental shows only the active stage slot until it is signed', () => {
    const t = getVoucherTemplate('rental-st-passenger');
    expect(visibleSignatureSlots(t, []).map((e) => e.slot.key)).toEqual(['open-hirer']);
    expect(visibleSignatureSlots(t, [sig('open-hirer')]).map((e) => e.slot.key)).toEqual(['open-hirer', 'close-hirer']);
  });
});

describe('sectionProgress', () => {
  it('counts required fields only', () => {
    const open = getVoucherTemplate('rental-lt-passenger').sections[1];
    expect(sectionProgress(open, { 'open.date': '2026-11-16', 'open.exteriorRemarks': 'x' })).toEqual({ filled: 1, total: 38, complete: false });
  });
  it('does not count a whitespace-only answer as filled', () => {
    const open = getVoucherTemplate('rental-lt-passenger').sections[1];
    expect(sectionProgress(open, { 'open.staff': '   ' }).filled).toBe(0);
  });
});
