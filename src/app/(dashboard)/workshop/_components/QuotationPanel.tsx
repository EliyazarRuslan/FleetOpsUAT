'use client';

import { useState } from 'react';
import Modal from '@/components/ui/modal';
import { modalTitle } from '@/components/ui/dialogClose';
import JobQuotations from './JobQuotations';

interface QuotationPanelProps {
  jobId: string;
  vehicleNumber: string;
  onClose: () => void;
}

/** Quotations for one workshop job (row "⋮" → View quotations). Closing with a half-filled new quotation asks first. */
export default function QuotationPanel({ jobId, vehicleNumber, onClose }: QuotationPanelProps) {
  const [dirty, setDirty] = useState(false);
  return (
    <Modal open onClose={onClose} size="lg" title={modalTitle('Quotations', vehicleNumber)} dirty={dirty}>
      <JobQuotations jobId={jobId} onDirtyChange={setDirty} />
    </Modal>
  );
}
