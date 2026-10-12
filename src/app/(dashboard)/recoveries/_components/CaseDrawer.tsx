'use client';

import Button from '@/components/ui/Button';
import Dialog from '@/components/ui/Dialog';
import type { SendTarget } from '@/app/(dashboard)/command-center/_lib/types';
import type { BreakdownCase } from '../_lib/types';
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

function DrawerHeader({ breakdownCase: c }: { breakdownCase: BreakdownCase }) {
  return (
    <div className="min-w-0">
      <p className="label-th">Recovery case</p>
      <h2 className="flex flex-wrap items-baseline gap-x-2 text-lg font-semibold text-charcoal">
        <span className="tabular-nums">{c.vehicle.vehicleNumber}</span>
        {c.vehicle.model && <span className="truncate text-sm font-normal text-neutral-500">{c.vehicle.model}</span>}
      </h2>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <CaseStatusBadge breakdownCase={c} />
        <CategoryBadges breakdownCase={c} />
        <UrgencyBadge breakdownCase={c} />
        {c.holderName?.trim() && <span className="text-xs text-neutral-600">SRT: {c.holderName}</span>}
      </div>
    </div>
  );
}

function DrawerActions({ breakdownCase: c, closing, onCloseCase }: Pick<CaseDrawerProps, 'closing' | 'onCloseCase'> & { breakdownCase: BreakdownCase }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button
        variant="ghost"
        size="sm"
        onClick={() => window.open(`/api/vouchers/${c.id}`, '_blank', 'noopener,noreferrer')}
      >
        Exchange voucher
      </Button>
      <Button variant="primary" size="sm" loading={closing} onClick={() => onCloseCase(c)}>
        Close case
      </Button>
    </div>
  );
}

/**
 * Case detail as a right-side drawer, outside the table's horizontal scroll
 * container, so every action stays on screen at any table width.
 */
export default function CaseDrawer({ breakdownCase: c, onClose, handleSave, setSendTarget, onCaseChanged, onCloseCase, closing }: CaseDrawerProps) {
  return (
    <Dialog
      isOpen={c !== null}
      onClose={() => { if (!anotherDialogOnTop()) onClose(); }}
      variant="drawer-right"
      className="sm:max-w-3xl"
      ariaLabel={c ? `Recovery case ${c.vehicle.vehicleNumber}` : 'Recovery case'}
      header={c ? <DrawerHeader breakdownCase={c} /> : null}
      footer={c ? <DrawerActions breakdownCase={c} closing={closing} onCloseCase={onCloseCase} /> : null}
    >
      {c && (
        <RecoveryCaseDetail breakdownCase={c} handleSave={handleSave} setSendTarget={setSendTarget} onCaseChanged={onCaseChanged} />
      )}
    </Dialog>
  );
}
