// Pre-open sign gate (spec 2026-11-02 §3, plan Task 2.5). Pure: no I/O, no
// clock reads — callers pass `now` for the future-DOT check.
//
// The bodywork section carries the pre-open's only signature, so its gate holds
// the sign until the rest of Stage 1 is answered. Issue runs the same gate
// (`preopenIssueHold`), because signing locks only the bodywork section.
import { PREOPEN_BODYWORK_SECTION, PREOPEN_VOUCHER_TYPE } from '@/lib/preopen/types';
import { parseDot, ROAD_WHEELS, WHEEL_LABEL } from '@/lib/preopen/tyres';
import { voucherFieldValueKey } from '@/lib/vehicleVouchers/registry';
import type { VoucherFieldValue, VoucherFormData, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import type { ConditionGate } from '../condition/conditionGate';
import { sectionAnchorId } from '../voucherLegs';

export const PREOPEN_INCOMPLETE_ANSWERS_REASON = 'Answer every check in Interior / Kit / Electrical';

const TYRES_SECTION = 'tyres';
const ELECTRICAL_SECTION = 'electrical';
const ANSWER_SECTIONS = ['interior', 'kit', ELECTRICAL_SECTION] as const;
const TREAD_MIN_MM = 0;
const TREAD_MAX_MM = 20;

/** selectDetail answers that need their detail note, in gate order. */
const DETAIL_RULES = [
  { field: 'warningLights', when: 'ON', reason: 'Say which warning lights are on' },
  { field: 'fluidLeak', when: 'SEEN', reason: 'Say where the fluid leak is' },
  { field: 'engineNoise', when: 'SEEN', reason: 'Describe the unusual engine noise' },
] as const;

interface Check {
  ok: boolean;
  reason: string;
  section: string;
}

function asText(value: VoucherFieldValue | undefined): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function validTread(value: VoucherFieldValue | undefined): boolean {
  const text = asText(value);
  if (text === '') return false;
  const mm = Number(text);
  return Number.isFinite(mm) && mm >= TREAD_MIN_MM && mm <= TREAD_MAX_MM;
}

function tyreChecks(data: VoucherFormData, now?: Date): Check[] {
  return ROAD_WHEELS.flatMap((wheel) => {
    const name = WHEEL_LABEL[wheel];
    const dot = asText(data[voucherFieldValueKey(TYRES_SECTION, `dot${wheel}`)]);
    return [
      { ok: parseDot(dot, now) !== null, reason: `${name} tyre: enter DOT week/year (WWYY)`, section: TYRES_SECTION },
      {
        ok: validTread(data[voucherFieldValueKey(TYRES_SECTION, `tread${wheel}`)]),
        reason: `${name} tyre: enter tread depth in mm (${TREAD_MIN_MM}–${TREAD_MAX_MM})`,
        section: TYRES_SECTION,
      },
    ];
  });
}

/** Only the details whose answer asks for one count — a NONE answer adds nothing to the total. */
function detailChecks(data: VoucherFormData): Check[] {
  return DETAIL_RULES.filter(({ field, when }) => data[voucherFieldValueKey(ELECTRICAL_SECTION, field)] === when).map(
    ({ field, reason }) => ({
      ok: asText(data[`${voucherFieldValueKey(ELECTRICAL_SECTION, field)}.detail`]) !== '',
      reason,
      section: ELECTRICAL_SECTION,
    }),
  );
}

function answerChecks(template: VoucherTemplate, data: VoucherFormData): Check[] {
  return ANSWER_SECTIONS.flatMap((sectionKey) => {
    const section = template.sections.find((s) => s.key === sectionKey);
    return (section?.fields ?? [])
      .filter((f) => f.kind === 'select' || f.kind === 'selectDetail')
      .map((f) => ({
        ok: asText(data[voucherFieldValueKey(sectionKey, f.key)]) !== '',
        reason: PREOPEN_INCOMPLETE_ANSWERS_REASON,
        section: sectionKey,
      }));
  });
}

/**
 * The pre-open bodywork sign gate, or undefined when Stage 1 is complete, for
 * any other section, and for every non-pre-open template. Points at the first
 * problem: road-wheel DOT / tread, then the warning-lights note, then the leak
 * and noise notes, then any blank Interior / Kit / Electrical answer.
 */
export function preopenFieldGate(
  template: VoucherTemplate,
  sectionKey: string,
  data: VoucherFormData,
  now?: Date,
): ConditionGate | undefined {
  if (template.id !== PREOPEN_VOUCHER_TYPE || sectionKey !== PREOPEN_BODYWORK_SECTION) return undefined;
  const checks = [...tyreChecks(data, now), ...detailChecks(data), ...answerChecks(template, data)];
  const first = checks.find((c) => !c.ok);
  if (!first) return undefined;
  return {
    ready: false,
    reason: first.reason,
    markId: null,
    targetId: sectionAnchorId(first.section),
    progress: { filled: checks.filter((c) => c.ok).length, total: checks.length },
  };
}

/** Why the pre-open's Issue (generate) waits, or null — the same reason the sign gate shows. */
export function preopenIssueHold(template: VoucherTemplate, data: VoucherFormData, now?: Date): string | null {
  return preopenFieldGate(template, PREOPEN_BODYWORK_SECTION, data, now)?.reason ?? null;
}
