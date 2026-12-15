import { describe, it, expect } from 'vitest';
import {
  CLOSE_ACK, FOOTNOTE_FAIR_WEAR, OPEN_ACK, RENTAL_FOOTNOTES, SWOP_ACK,
  VOUCHER_TEMPLATES, findVoucherTemplate, getVoucherTemplate, isRetiredVoucherType,
  voucherFieldValueKey, withDamageBillingFields,
} from './registry';
import { RETIRED_VOUCHER_TYPES, VOUCHER_TYPE_IDS } from './types';
import { RENTAL_LEG_TYPE_IDS, rentalLegOf, rentalTermOf } from './rentalLegs';

const keys = (id: string, section: string) =>
  getVoucherTemplate(id).sections.find((s) => s.key === section)!.fields.map((f) => f.key);

describe('registry', () => {
  it('legal paragraphs are unchanged', () => {
    expect({ OPEN_ACK, CLOSE_ACK, SWOP_ACK, RENTAL_FOOTNOTES, FOOTNOTE_FAIR_WEAR }).toMatchSnapshot();
  });

  it('holds exactly the six forms plus the job-only service breakdown form', () => {
    expect(VOUCHER_TEMPLATES.map((t) => t.id)).toEqual([
      'rental-st-passenger', 'rental-st-commercial', 'rental-lt-passenger',
      'rental-lt-commercial', 'exchange-passenger', 'exchange-commercial',
      'rental-st-open-passenger', 'rental-st-open-commercial', 'rental-st-close-passenger',
      'rental-st-close-commercial', 'rental-lt-open-passenger', 'rental-lt-open-commercial',
      'rental-lt-close-passenger', 'rental-lt-close-commercial',
      'service-breakdown',
    ]);
    expect([...VOUCHER_TYPE_IDS].sort()).toEqual(VOUCHER_TEMPLATES.map((t) => t.id).sort());
  });

  it('knows the nine removed ids as old forms and never resolves them', () => {
    expect(RETIRED_VOUCHER_TYPES).toHaveLength(9);
    for (const id of RETIRED_VOUCHER_TYPES) {
      expect(isRetiredVoucherType(id)).toBe(true);
      expect(findVoucherTemplate(id)).toBeNull();
    }
    expect(isRetiredVoucherType('rental-st-passenger')).toBe(false);
    expect(findVoucherTemplate('nonsense')).toBeNull();
    expect(() => getVoucherTemplate('swop-passenger')).toThrow();
  });

  it('rental: details, open, close with the condition specs and one hirer signature per stage', () => {
    const t = getVoucherTemplate('rental-st-passenger');
    expect(t).toMatchObject({ legs: 'sequential', category: 'RENTAL', vehicleClass: 'PASSENGER',
      title: 'Short-Term Rental Voucher — Passenger Vehicle', shortTitle: 'ST Rental · Passenger' });
    expect(t.sections.map((s) => s.key)).toEqual(['details', 'open', 'close']);
    expect(t.sections[1].condition).toEqual({ role: 'CHECK_OUT', vehicle: 'PRIMARY' });
    expect(t.sections[2].condition).toEqual({ role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' });
    expect(t.sections.map((s) => s.signatures.map((x) => [x.key, x.signer, x.required]))).toEqual([
      [], [['open-hirer', 'CUSTOMER', true]], [['close-hirer', 'CUSTOMER', true]],
    ]);
    expect([t.sections[1].subtitle, t.sections[2].subtitle]).toEqual(['Car handed to hirer', 'Car returned by hirer']);
  });

  it.each(VOUCHER_TEMPLATES.filter(t => t.category === 'RENTAL' || t.category === 'BREAKDOWN'))(
    '$id has an optional agreement after the customer vehicle facts', template => {
      const breakdown = template.category === 'BREAKDOWN';
      const section = template.sections.find(s => s.key === (breakdown ? 'vehicle' : 'details'))!;
      const close = rentalLegOf(template.id) === 'close';
      expect(section.fields.map(f => f.key)).toEqual(breakdown
        ? ['vehicleNo', 'model', 'mileage', 'customerName', 'contact', 'agreementNo']
        : ['hirer', 'makeModel', 'vehicleRegNo', 'agreementNo', ...(close ? ['openVoucherNo'] : [])]);
      const agreement = section.fields.find(f => f.key === 'agreementNo')!;
      expect(agreement).toMatchObject({ kind: 'text', label: 'Agreement no.', prefill: 'agreementNo' });
      expect(agreement.required).toBeFalsy();
      if (breakdown) expect(agreement.half).toBe(true);
      if (close) expect(section.fields.at(-1)?.readOnly).toBe(true);
    },
  );

  it('short-term stage fields, in order; commercial has the same rows', () => {
    expect(keys('rental-st-passenger', 'open')).toEqual([
      'date', 'time',
      'remoteKeySet', 'digitalCard', 'spareTyre', 'carJackTools', 'breakdownSign', 'mirror',
      'floorMats', 'cleanliness', 'cam', 'sd', 'aircon', 'seat',
      'remarks', 'ack', 'staff',
    ]);
    expect(keys('rental-st-commercial', 'close')).toEqual(keys('rental-st-passenger', 'open'));
  });

  it('long-term commercial stage has 16 exterior and 18 interior rows, then one Remarks box', () => {
    const k = keys('rental-lt-commercial', 'open');
    expect(k.slice(2, 18)).toEqual([
      'remoteKeySet', 'lamps', 'wiper', 'spareTyre', 'carJackTools', 'breakdownSign', 'door', 'smell',
      'cleanliness', 'media', 'cam', 'mirror', 'wcap', 'mud', 'fsens', 'rsens',
    ]);
    expect(k.slice(18, 36)).toEqual([
      'floorMats', 'dash', 'gear', 'trim', 'visor', 'rvm', 'belt', 'rcam', 'board', 'aircon', 'lever',
      'glove', 'sd', 'seat', 'steer', 'corr', 'lpanel', 'rpanel',
    ]);
    expect(k.slice(36)).toEqual(['remarks', 'ack', 'staff']);
    expect(keys('rental-lt-commercial', 'close')).toEqual(k);
  });

  it('long-term passenger hides the three cargo rows on both stages', () => {
    const commercial = keys('rental-lt-commercial', 'open');
    const cargo = ['board', 'lpanel', 'rpanel'];
    for (const stage of ['open', 'close']) {
      const k = keys('rental-lt-passenger', stage);
      expect(k).toEqual(commercial.filter((key) => !cargo.includes(key)));
      expect(k.length - 5).toBe(31); // date, time, remarks, ack, staff
    }
  });

  it('rental stages carry one optional Remarks box and neither old remarks key', () => {
    for (const t of VOUCHER_TEMPLATES.filter((x) => x.category === 'RENTAL')) {
      for (const stage of t.sections.filter((s) => s.key !== 'details')) {
        const remarks = stage.fields.filter((f) => /remarks/i.test(f.key));
        expect(remarks, `${t.id}/${stage.key}`).toEqual([{ key: 'remarks', label: 'Remarks', kind: 'textarea' }]);
      }
    }
  });

  it('rows carry their choices, flagged choices, detail prompt and All-OK answer', () => {
    const open = getVoucherTemplate('rental-lt-passenger').sections[1];
    const f = (key: string) => open.fields.find((x) => x.key === key)!;
    expect(f('remoteKeySet')).toMatchObject({ label: 'Remote / key set', kind: 'select', options: ['Qty 1', 'Qty 2', 'Missing'], flagged: ['Missing'], ok: null, required: true });
    expect(f('carJackTools')).toMatchObject({ label: 'Jack, wrench & tools', kind: 'selectDetail', options: ['Yes', 'No'], flagged: ['No'], detailLabel: 'Missing pieces', detailOn: 'flagged', ok: 'Yes' });
    expect(f('smell')).toMatchObject({ options: ['None', 'Yes'], flagged: ['Yes'], ok: 'None' });
    expect(f('fsens')).toMatchObject({ label: 'Forward sensor', options: ['OK', 'Faulty', 'Not fitted'], flagged: ['Faulty'], ok: null, required: true });
    expect(f('rsens')).toMatchObject({ label: 'Reverse sensor', options: ['OK', 'Faulty', 'Not fitted'], flagged: ['Faulty'], ok: null, required: true });
    expect(f('rcam')).toMatchObject({ options: ['OK', 'Broken', 'Missing', 'N/A'], flagged: ['Broken', 'Missing'], ok: 'OK' });
    expect(f('cam')).toMatchObject({ options: ['Front', 'Front & rear', 'None'], flagged: ['None'], ok: null });
    expect(f('cleanliness')).toMatchObject({ label: 'Clean', options: ['Yes', 'No'], flagged: ['No'] });
    expect(f('date')).toMatchObject({ label: 'Date out', kind: 'date', required: true });
    expect(f('date').prefill).toBeUndefined();
    expect(f('remarks').required).toBeFalsy();
    expect(f('ack')).toMatchObject({ kind: 'checkbox', required: true, label: 'Vehicle examined and in good condition' });
    expect(f('staff')).toMatchObject({ label: 'Checked out by', prefill: 'ccrName', required: true });
    expect(getVoucherTemplate('rental-st-passenger').sections[1].fields.find((x) => x.key === 'mirror')!.label).toBe('Side mirror folding');
    expect(f('mirror').label).toBe('Side mirror condition');
  });

  // Readings come from the condition engine's dashboard checks; a form that
  // has one must not ask for them again. The Service Breakdown Form has no
  // condition engine, so its paper-form mileage is a field filled from the job.
  it('no template with a condition section carries a reading field', () => {
    for (const t of VOUCHER_TEMPLATES.filter((x) => x.sections.some((s) => s.condition))) for (const s of t.sections) {
      expect(s.fields.filter((x) => x.kind === 'fuel' || x.kind === 'ev' || /mileage/i.test(x.key))).toEqual([]);
    }
    const breakdownReadings = getVoucherTemplate('service-breakdown').sections
      .flatMap((s) => s.fields)
      .filter((x) => x.kind === 'fuel' || x.kind === 'ev' || /mileage/i.test(x.key));
    expect(breakdownReadings.map((x) => [x.key, x.prefill])).toEqual([['mileage', 'currentMileage']]);
  });

  it('exchange: four independent signed stages in two groups', () => {
    const t = getVoucherTemplate('exchange-commercial');
    expect(t).toMatchObject({ legs: 'independent', category: 'EXCHANGE', vehicleClass: 'COMMERCIAL',
      title: 'Vehicle Exchange Form — Commercial Vehicle', shortTitle: 'Exchange · Commercial' });
    expect(t.sections.map((s) => [s.key, s.group ?? null, s.condition ?? null])).toEqual([
      ['details', null, null],
      ['cust-in', 'Form 1 · Customer vehicle', { role: 'CHECK_IN', vehicle: 'PRIMARY' }],
      ['cust-out', null, { role: 'CHECK_OUT', vehicle: 'PRIMARY', carryFrom: 'cust-in' }],
      ['repl-out', 'Form 2 · Replacement vehicle', { role: 'CHECK_OUT', vehicle: 'REPLACEMENT' }],
      ['repl-in', null, { role: 'CHECK_IN', vehicle: 'REPLACEMENT', baselineFrom: 'repl-out' }],
    ]);
    expect(keys('exchange-commercial', 'details')).toEqual(['companyName', 'userName', 'agreementNo', 'jobCard', 'driverContact', 'address']);
    expect(keys('exchange-commercial', 'cust-in')).toEqual(['model', 'regNo', 'date', 'time', 'cashcard', 'items', 'remarks', 'ack', 'staff']);
    expect(keys('exchange-commercial', 'cust-out')).toEqual(['date', 'time', 'items', 'remarks', 'ack', 'staff']);
    expect(keys('exchange-commercial', 'repl-out')).toEqual(keys('exchange-commercial', 'cust-in'));
    expect(keys('exchange-commercial', 'repl-in')).toEqual(keys('exchange-commercial', 'cust-out'));
    for (const stage of t.sections.slice(1)) {
      expect(stage.fields.find((x) => x.key === 'items'), stage.key).toEqual({ key: 'items', label: 'Belongings', kind: 'textarea' });
    }
    for (const key of ['cust-in', 'repl-out']) {
      expect(t.sections.find((s) => s.key === key)!.fields.find((x) => x.key === 'cashcard')).toEqual({
        key: 'cashcard', label: 'Cashcard', kind: 'select', options: ['Yes', 'No'], required: true, ok: null,
      });
    }
    expect(t.sections.slice(1).map((s) => s.signatures.map((x) => x.key))).toEqual([
      ['cust-in-customer'], ['cust-out-customer'], ['repl-out-customer'], ['repl-in-customer'],
    ]);
    expect(t.sections.slice(1).map((s) => [s.title, s.subtitle])).toEqual([
      ['Check-in', 'Customer’s car arrives for service'], ['Check-out', 'Car returned to customer'],
      ['Check-out', 'Replacement handed to customer'], ['Check-in', 'Replacement returned'],
    ]);
  });

  it('prints the full legal text and shows the short wording on screen', () => {
    const rental = getVoucherTemplate('rental-st-passenger');
    expect([rental.sections[1].acknowledgement, rental.sections[2].acknowledgement]).toEqual([OPEN_ACK, CLOSE_ACK]);
    expect(rental.footnotes).toEqual(RENTAL_FOOTNOTES);
    expect(rental.sections[1].screenAcknowledgement).toEqual({
      title: 'Vehicle examined and in good condition',
      body: 'Accessories as listed above. Used with the rental agreement terms and conditions.',
    });
    expect(rental.sections[2].screenAcknowledgement).toEqual({
      title: 'Vehicle returned as recorded',
      body: 'A final inspection is done at our Service Centre. We will inform the hirer of any additional damage.',
    });
    expect(rental.screenFootnotes).toEqual([
      '$25 + GST surcharge, plus top-up cost, if fuel is lower than at open or EV is under 80%. Top up with premium fuel.',
      'Hirer pays any parking charges incurred.',
    ]);
    const exchange = getVoucherTemplate('exchange-passenger');
    expect(exchange.sections.slice(1).every((s) => s.acknowledgement === SWOP_ACK)).toBe(true);
    expect(exchange.footnotes).toEqual([...RENTAL_FOOTNOTES, FOOTNOTE_FAIR_WEAR]);
    expect(exchange.sections[1].screenAcknowledgement?.title).toBe('Condition checked, belongings removed');
    expect(exchange.screenFootnotes.at(-1)).toBe('No charge for fair wear and tear.');
  });
});

describe('registry invariants', () => {
  it('keeps field keys unique within a section and signature keys unique per template', () => {
    for (const template of VOUCHER_TEMPLATES) {
      for (const section of template.sections) {
        const fieldKeys = section.fields.map((f) => f.key);
        expect(new Set(fieldKeys).size, `${template.id}/${section.key}`).toBe(fieldKeys.length);
      }
      const slotKeys = template.sections.flatMap((s) => s.signatures.map((sig) => sig.key));
      expect(new Set(slotKeys).size, template.id).toBe(slotKeys.length);
    }
  });

  it('gives every choice row two or more options, its flagged and All-OK answers among them, and a detail prompt where needed', () => {
    for (const template of VOUCHER_TEMPLATES) {
      for (const section of template.sections) {
        for (const field of section.fields) {
          const where = `${template.id}/${section.key}/${field.key}`;
          if (field.kind === 'select' || field.kind === 'selectDetail') {
            expect(field.options?.length ?? 0, where).toBeGreaterThanOrEqual(2);
            for (const flagged of field.flagged ?? []) expect(field.options, where).toContain(flagged);
            if (typeof field.ok === 'string') expect(field.options, where).toContain(field.ok);
          }
          if (field.kind === 'selectDetail') expect(field.detailLabel, where).toBeTruthy();
        }
      }
    }
  });

  it('does not share field objects between stages', () => {
    const [, open, close] = getVoucherTemplate('rental-st-passenger').sections;
    expect(open.fields.some((f) => close.fields.includes(f))).toBe(false);
  });

  it('baselineFrom always names a section in the same template', () => {
    for (const t of VOUCHER_TEMPLATES) {
      // A one-leg Close points at the Open voucher it follows, not at a section of its own.
      if (rentalLegOf(t.id) === 'close') continue;
      const sectionKeys = new Set(t.sections.map((s) => s.key));
      for (const s of t.sections) if (s.condition?.baselineFrom) expect(sectionKeys.has(s.condition.baselineFrom)).toBe(true);
    }
  });

  it('voucherFieldValueKey joins section and field with a dot', () => {
    expect(voucherFieldValueKey('open', 'date')).toBe('open.date');
  });
});

describe('withDamageBillingFields (warning lights, damage billing)', () => {
  it('off: the very same template object — nothing changes', () => {
    for (const t of VOUCHER_TEMPLATES) expect(withDamageBillingFields(t, false)).toBe(t);
  });

  it('on: a rental Close leg gains "Warning Lights on Dashboard" NONE / ON with a note, appended last', () => {
    const base = getVoucherTemplate('rental-st-commercial');
    const t = withDamageBillingFields(base, true);
    const close = t.sections.find((s) => s.key === 'close')!;
    const baseClose = base.sections.find((s) => s.key === 'close')!;
    expect(close.fields.slice(0, -1)).toEqual(baseClose.fields);
    expect(close.fields.at(-1)).toEqual({
      key: 'warningLights', label: 'Warning Lights on Dashboard', kind: 'selectDetail', options: ['NONE', 'ON'], detailLabel: 'Which lights',
    });
    expect(t.sections.find((s) => s.key === 'open')!.fields).toEqual(base.sections.find((s) => s.key === 'open')!.fields);
    expect(baseClose.fields.some((f) => f.key === 'warningLights')).toBe(false);
    expect(withDamageBillingFields(t, true)).toEqual(t);
  });

  it('on: exchange templates are untouched', () => {
    for (const t of VOUCHER_TEMPLATES.filter((x) => x.category !== 'RENTAL')) expect(withDamageBillingFields(t, true)).toBe(t);
  });
});

describe('one-leg rental templates', () => {
  const cases = RENTAL_LEG_TYPE_IDS.map((id) => {
    const term = rentalTermOf(id)!;
    const leg = rentalLegOf(id)!;
    const cls = id.endsWith('passenger') ? 'passenger' : 'commercial';
    return { id, term, leg, cls, twoSection: `rental-${term}-${cls}` };
  });

  it.each(cases)('$id has details + its leg only', ({ id, term, leg, cls, twoSection }) => {
    const t = getVoucherTemplate(id);
    const full = getVoucherTemplate(twoSection);
    expect(t.category).toBe('RENTAL');
    expect(t.sections.map((s) => s.key)).toEqual(['details', leg]);
    const mine = t.sections.find((s) => s.key === leg)!;
    const theirs = full.sections.find((s) => s.key === leg)!;
    expect(mine.fields).toEqual(theirs.fields);
    expect(mine.acknowledgement).toEqual(theirs.acknowledgement);
    expect(mine.signatures).toEqual(theirs.signatures);
    expect(t.title).toBe(
      `${term === 'st' ? 'Short' : 'Long'}-Term Rental Voucher (${leg === 'open' ? 'Open' : 'Close'}) — ${
        cls === 'passenger' ? 'Passenger' : 'Commercial'
      } Vehicle`,
    );
    expect(t.shortTitle).toBe(
      `${term.toUpperCase()} ${leg === 'open' ? 'Open' : 'Close'} · ${cls === 'passenger' ? 'Passenger' : 'Commercial'}`,
    );
    const link = t.sections[0].fields.find((f) => f.key === 'openVoucherNo');
    if (leg === 'close') {
      expect(link).toMatchObject({ label: 'Open voucher', readOnly: true });
      expect(link?.required).toBeFalsy();
      expect(mine.condition).toEqual({ role: 'CHECK_IN', vehicle: 'PRIMARY', baselineFrom: 'open' });
    } else {
      expect(link).toBeUndefined();
    }
  });

  it('keeps the four two-section templates', () => {
    for (const id of ['rental-st-passenger', 'rental-st-commercial', 'rental-lt-passenger', 'rental-lt-commercial']) {
      expect(getVoucherTemplate(id).sections.map((s) => s.key)).toEqual(['details', 'open', 'close']);
    }
  });
});
