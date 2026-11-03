'use client';

import CaseDetail from '@/components/ui/case/CaseDetail';
import CaseSection from '@/components/ui/case/CaseSection';
import ErrorInlineAlert from '@/components/ui/ErrorInlineAlert';
import { accidentProgressFields, accidentSectionFields, GROUP_TITLES, type AccidentFieldContext } from './accidentCaseFields';
import type { AccidentFieldGroup } from './accidentFields';
import type { AccidentEdits } from './useAccidentEdits';
import type { AccidentRow } from './types';

export interface AccidentRowDetailProps {
  row: AccidentRow;
  /** Per-section edit state (read-only until Edit). */
  edits: AccidentEdits;
  ctx: AccidentFieldContext;
  /** A lifecycle action from the header failed. */
  actionError?: string | null;
}

const GROUPS: AccidentFieldGroup[] = ['case', 'workshop', 'billing'];

/**
 * Body of the accident case drawer: progress dates, then the case, workshop
 * and billing sections — read-only by default, Edit turns the fields this
 * role may edit into the same controls "Log accident" uses.
 */
export default function AccidentRowDetail({ row, edits, ctx, actionError }: AccidentRowDetailProps) {
  return (
    <CaseDetail>
      {actionError && <ErrorInlineAlert message={actionError} />}
      <CaseSection title="Progress" fields={accidentProgressFields(row)} columns={3} />
      {GROUPS.map((group) => (
        <CaseSection
          key={group}
          title={GROUP_TITLES[group]}
          fields={accidentSectionFields(row, group, ctx)}
          edit={edits[group]}
          columns={group === 'case' ? 3 : 2}
        />
      ))}
    </CaseDetail>
  );
}
