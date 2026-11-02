'use client';

import Input from '@/components/ui/Input';
import type { AssessmentDraft, DraftAction } from '../../_lib/assessment/draft';
import type { AssessmentView } from '../../_lib/assessment/types';

interface CustomerMissingProps {
  view: AssessmentView;
  draft: AssessmentDraft;
  dispatch: (a: DraftAction) => void;
  readOnly: boolean;
}

/**
 * No customer on the agreement (M5 #7): the settlement cannot be sent and no
 * charge raised until the CCE sets one. The code is checked against the
 * customer master on save and audited.
 */
export default function CustomerMissing({ view, draft, dispatch, readOnly }: CustomerMissingProps) {
  if (!view.customerMissing) return null;
  return (
    <section
      aria-label="Customer missing"
      className="flex flex-col gap-3 rounded-lg bg-[var(--status-warning-bg)] px-4 py-3 text-sm text-[var(--status-warning-fg)]"
    >
      <p>
        <span className="font-semibold">No customer is linked to this agreement. </span>
        Set the customer code so the settlement can be sent and the charge raised.
      </p>
      {!readOnly && (
        <div className="max-w-xs">
          <Input
            label="Customer code"
            inputSize="sm"
            value={draft.customerCode ?? ''}
            maxLength={50}
            placeholder="e.g. C001234"
            hint="Checked against the customer master when you save"
            onChange={(e) => dispatch({ type: 'customerCode', value: e.target.value })}
          />
        </div>
      )}
    </section>
  );
}
