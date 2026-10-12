'use client';

import { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import CaseHeader from '@/components/ui/case/CaseHeader';
import { useCaseEdit, type CaseEditApi } from '@/components/ui/case/useCaseEdit';
import type { SendTarget } from '@/app/(dashboard)/command-center/_lib/types';
import type { BreakdownCase } from '../_lib/types';
import { sourceJobEditValues } from '../_lib/caseJourney';
import { CaseStatusBadge, CategoryBadges, UrgencyBadge } from './CaseCells';
import RecoveryCaseDetail from './RecoveryCaseDetail';

interface CaseDrawerProps {
  /** The selected case; null keeps the drawer closed. */
  breakdownCase: BreakdownCase | null;
  onClose: () => void;
  handleSave: (id: string, key: string, value: string) => void;
  setSendTarget: (t: SendTarget | null) => void;
  onCaseChanged: () => void;
  onCloseCase: (c: BreakdownCase) => void;
  closing: boolean;
}

/** Escape / backdrop reach the drawer even while a modal opened from inside it
 *  (SRT form, assign replacement, resolve case) is on top — only the topmost
 *  dialog may close. */
function anotherDialogOnTop(): boolean {
  return document.querySelectorAll('[aria-modal="true"]').length > 1;
}

function DrawerHeader({ breakdownCase: c, closing, onCloseCase }: Pick<CaseDrawerProps, 'closing' | 'onCloseCase'> & { breakdownCase: BreakdownCase }) {
  const plate = c.vehicle.vehicleNumber;
  return (
    <CaseHeader
      eyebrow="Recovery case"
      plate={plate}
      model={c.vehicle.model}
      status={<CaseStatusBadge breakdownCase={c} />}
      meta={
        <>
          <CategoryBadges breakdownCase={c} />
          <UrgencyBadge breakdownCase={c} />
          {c.holderName?.trim() && <span className="text-xs text-neutral-600">SRT: {c.holderName}</span>}
        </>
      }
      primaryAction={{ label: closing ? 'Closing…' : 'Close case', ariaLabel: `Close case for ${plate}`, onClick: () => onCloseCase(c), loading: closing }}
      menu={[{ label: 'Exchange voucher', onClick: () => window.open(`/api/vouchers/${c.id}`, '_blank', 'noopener,noreferrer') }]}
    />
  );
}

/** Source-job edits staged through the board's buffer — one stage per changed field. */
function useSourceJobEdit(c: BreakdownCase | null, handleSave: CaseDrawerProps['handleSave']): CaseEditApi {
  return useCaseEdit({
    scope: c?.id ?? null,
    values: c ? sourceJobEditValues(c) : {},
    onSave: (changes) => {
      const jobId = c?.sourceJob?.id;
      if (!jobId) return;
      for (const [key, value] of Object.entries(changes)) handleSave(jobId, key, value);
    },
  });
}

/**
 * Case detail as a right-side drawer, outside the table's horizontal scroll
 * container, so every action stays on screen at any table width. Closing with
 * unsaved job edits asks first.
 */
export default function CaseDrawer({ breakdownCase: c, onClose, handleSave, setSendTarget, onCaseChanged, onCloseCase, closing }: CaseDrawerProps) {
  const jobEdit = useSourceJobEdit(c, handleSave);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const close = () => { jobEdit.cancel(); setConfirmDiscard(false); onClose(); };
  const requestClose = () => {
    if (anotherDialogOnTop()) return;
    if (jobEdit.dirty) setConfirmDiscard(true);
    else close();
  };
  return (
    <Dialog
      isOpen={c !== null}
      onClose={requestClose}
      variant="drawer-right"
      className="sm:max-w-3xl"
      ariaLabel={c ? `Recovery case ${c.vehicle.vehicleNumber}` : 'Recovery case'}
      header={c ? <DrawerHeader breakdownCase={c} closing={closing} onCloseCase={onCloseCase} /> : null}
    >
      {c && (
        <RecoveryCaseDetail breakdownCase={c} handleSave={handleSave} setSendTarget={setSendTarget} onCaseChanged={onCaseChanged} jobEdit={jobEdit} />
      )}
      <ConfirmDialog
        open={confirmDiscard}
        onClose={() => setConfirmDiscard(false)}
        onConfirm={close}
        title="Discard job changes?"
        description="Your edits to the job have not been saved."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        variant="warning"
      />
    </Dialog>
  );
}
