import type { FormEvent, ReactNode } from 'react';
import FormSection from '@/components/mobile/kit/FormSection';
import StickyActionBar from '@/components/mobile/kit/StickyActionBar';
import { ACTION_EFFECT } from '@/lib/mobile/statusLanguage';
import ErrorBox from './ErrorBox';
import {
  NEW_RECOVERY_TITLE,
  newRecoveryDomId,
  type NewRecoverySectionId,
  type NewRecoveryView,
} from '../_lib/newRecoverySections';

/** One New Recovery section — the kit FormSection with this form's ids/titles. */
export function NewRecoverySection({ id, view, children }: { id: NewRecoverySectionId; view: NewRecoveryView; children: ReactNode }) {
  return (
    <FormSection
      id={newRecoveryDomId(id)}
      title={NEW_RECOVERY_TITLE[id]}
      status={view.status}
      summary={view.summary}
      defaultOpen={view.defaultOpen}
    >
      {children}
    </FormSection>
  );
}

interface CreateActionBarProps {
  online: boolean;
  isPending: boolean;
  /** Why Create is unavailable (first unmet rule), or null. */
  blockedReason: string | null;
  submitError: string;
  onCreate: (e: FormEvent) => void;
}

/**
 * Create Recovery Job — disabled with the concrete missing piece named
 * inline; says whether it creates now or saves on this phone (offline).
 */
export function CreateActionBar({ online, isPending, blockedReason, submitError, onCreate }: CreateActionBarProps) {
  return (
    <StickyActionBar
      status={submitError ? <ErrorBox message={submitError} /> : null}
      primary={{
        label: isPending ? 'Creating…' : 'Create Recovery Job',
        onClick: onCreate,
        loading: isPending,
        disabledReason: blockedReason,
        effect: online ? ACTION_EFFECT['create-recovery'] : ACTION_EFFECT['create-recovery-offline'],
      }}
    />
  );
}
