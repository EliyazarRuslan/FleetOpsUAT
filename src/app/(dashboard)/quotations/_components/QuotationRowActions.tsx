'use client';

import { RowActions } from '@/components/ui/table';
import { isPendingStatus, notPermitted, type Quotation } from './types';

export type CanDo = (action: string) => boolean;

export interface QuotationActionHandlers {
  canDo: CanDo;
  onApprove: (id: number) => void;
  onReject: (id: number) => void;
}

/** Approve visible, Reject behind "⋮". Only pending quotations get actions. */
export default function QuotationRowActions({ quotation, canDo, onApprove, onReject }: QuotationActionHandlers & { quotation: Quotation }) {
  if (!isPendingStatus(quotation.status)) return null;
  const ref = quotation.quotation_ref;
  return (
    <RowActions
      ariaLabel={`Actions for ${ref}`}
      primary={{
        label: 'Approve',
        onClick: () => onApprove(quotation.id),
        disabled: !canDo('approve'),
        ariaLabel: notPermitted(canDo('approve')) ?? `Approve ${ref}`,
      }}
      items={[{
        label: 'Reject',
        onClick: () => onReject(quotation.id),
        disabled: !canDo('reject'),
        danger: true,
        ariaLabel: notPermitted(canDo('reject')) ?? `Reject ${ref}`,
      }]}
    />
  );
}
