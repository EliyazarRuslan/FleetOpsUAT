/**
 * Pre-open readiness check — Stage 1 voucher template (spec 2026-11-02 §3).
 *
 * Kept OUT of VOUCHER_TEMPLATES / VOUCHER_TYPE_IDS on purpose: it is offered
 * only through the gated catalog accessor when the pre-open flag is on.
 *
 * Option values are stable codes and field keys are frozen once released —
 * derived prep actions key their `field_ref` on them (src/lib/preopen/derive.ts).
 *
 * Client-safe module: pure data, no DB/server imports.
 */

import { num, sel, selD, text, textarea } from './fieldBuilders';
import type { VoucherField, VoucherSection, VoucherTemplate } from './types';

import { PREOPEN_BODYWORK_SECTION, PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';

const NO_YES = ['NO', 'YES'] as const;
const INTERIOR_SCALE = ['OK', 'NEEDS_CLEANING', 'NEEDS_REFURB'] as const;
const PRESENT_MISSING = ['PRESENT', 'MISSING'] as const;
const OK_FAULT = ['OK', 'FAULT'] as const;
const NONE_SEEN = ['NONE', 'SEEN'] as const;

const TYRE_WHEELS = [
  ['FL', 'Front left'],
  ['FR', 'Front right'],
  ['RL', 'Rear left'],
  ['RR', 'Rear right'],
  ['SP', 'Spare'],
] as const;

const ACTION_ITEM_COUNT = 5;

const bodyworkSection = (): VoucherSection => ({
  key: PREOPEN_BODYWORK_SECTION,
  title: 'Bodywork & exterior',
  condition: { role: 'CHECKLIST', vehicle: 'PRIMARY', walkaround: 'REQUIRED' },
  fields: [
    text('vehicleNumber', 'Vehicle Number', { prefill: 'vehicleNumber', required: true }),
    sel('touchUp', 'Bodywork touch-up needed', NO_YES),
    sel('panelAlignment', 'Panel alignment issue', NO_YES),
  ],
  signatures: [{ key: 'preopen-staff', label: 'Checked by', signer: 'STAFF', required: true }],
});

const interiorSection = (): VoucherSection => ({
  key: 'interior',
  title: 'Interior & cabin',
  fields: [
    sel('seats', 'Seats', INTERIOR_SCALE),
    sel('upholstery', 'Upholstery', INTERIOR_SCALE),
    sel('roofLining', 'Roof lining', INTERIOR_SCALE),
    sel('carpet', 'Carpet', INTERIOR_SCALE),
    sel('dashboard', 'Dashboard', INTERIOR_SCALE),
    sel('odour', 'Odour / hygiene', ['OK', 'NEEDS_TREATMENT']),
  ],
  signatures: [],
});

const tyreFields = (): VoucherField[] =>
  TYRE_WHEELS.flatMap(([wheel, name]) => [
    text(`dot${wheel}`, `${name} DOT (WWYY)`, { half: true }),
    num(`tread${wheel}`, `${name} tread mm`, { half: true }),
    sel(`sidewall${wheel}`, `${name} sidewall`, ['OK', 'DAMAGED']),
  ]);

const tyresSection = (): VoucherSection => ({
  key: 'tyres',
  title: 'Tyres',
  fields: tyreFields(),
  signatures: [],
});

const kitSection = (): VoucherSection => ({
  key: 'kit',
  title: 'Breakdown & emergency kit',
  fields: [
    sel('spareOrRepairKit', 'Spare tyre or repair kit', PRESENT_MISSING),
    sel('jack', 'Jack', PRESENT_MISSING),
    sel('wheelNutKey', 'Wheel nut key', PRESENT_MISSING),
    sel('warningTriangle', 'Warning triangle', PRESENT_MISSING),
  ],
  signatures: [],
});

const electricalSection = (): VoucherSection => ({
  key: 'electrical',
  title: 'Operational & electrical',
  fields: [
    sel('headlamps', 'Headlamps', OK_FAULT),
    sel('indicators', 'Indicators', OK_FAULT),
    sel('brakeLights', 'Brake lights', OK_FAULT),
    sel('interiorLights', 'Interior lights', OK_FAULT),
    selD('warningLights', 'Dashboard warning lights', ['NONE', 'ON'], 'Which lights'),
    selD('fluidLeak', 'Fluid leak', NONE_SEEN, 'Where'),
    selD('engineNoise', 'Unusual engine noise / idling', NONE_SEEN, 'Describe'),
  ],
  signatures: [],
});

const actionItemsSection = (): VoucherSection => ({
  key: 'action-items',
  title: 'Action items',
  fields: Array.from({ length: ACTION_ITEM_COUNT }, (_, i) => textarea(`item${i + 1}`, `Extra item ${i + 1}`)),
  signatures: [],
});

export const PREOPEN_TEMPLATE: VoucherTemplate = {
  id: PREOPEN_VOUCHER_TYPE,
  title: 'Pre-Open Readiness Check',
  shortTitle: 'Pre-Open Check',
  category: 'CHECKLIST',
  vehicleClass: null,
  legs: 'sequential',
  footnotes: [],
  screenFootnotes: [],
  sections: [
    bodyworkSection(),
    interiorSection(),
    tyresSection(),
    kitSection(),
    electricalSection(),
    actionItemsSection(),
  ],
};
