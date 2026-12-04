'use client';

import Image from '@/components/security/CspImage';
import StatusBadge from '@/components/ui/StatusBadge';
import Textarea from '@/components/ui/textarea';
import SignatureCanvas from '@/components/inspection/SignatureCanvas';
import type { InspectionData } from './types';

// --- Section: Notes & Signatures ---

export default function SignaturesSection({
  data,
  isEditable,
  updateField,
  inspectionId,
  onRefresh,
}: {
  data: InspectionData;
  isEditable: boolean;
  updateField: <K extends keyof InspectionData>(field: K, value: InspectionData[K]) => void;
  inspectionId: number;
  onRefresh: () => void;
}) {
  const saveSignature = async (field: 'inspector_signature' | 'customer_signature', dataUrl: string) => {
    try {
      const type = field === 'inspector_signature' ? 'inspector' : 'customer';
      await fetch(`/api/inspections/${inspectionId}/signature`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, signature: dataUrl }),
      });
      onRefresh();
    } catch {
      // silently fail
    }
  };

  return (
    <div>
      <section className="flat-section">
        <h2 className="section-title mb-3">Overall notes</h2>
        <Textarea
          value={data.overall_notes || ''}
          onChange={(e) => updateField('overall_notes', e.target.value)}
          placeholder="Add any overall notes about the inspection..."
          rows={4}
          disabled={!isEditable}
        />
      </section>

      <section className="flat-section">
        <h2 className="section-title mb-3">Inspector signature</h2>
        <SignatureCanvas
          onSave={(url) => saveSignature('inspector_signature', url)}
          existingSignature={data.inspector_signature ? `/api/files/${data.inspector_signature}` : undefined}
          disabled={!isEditable}
        />
      </section>

      <section className="flat-section">
        <h2 className="section-title mb-3">Customer signature</h2>
        {data.customer_acknowledged && data.customer_signature ? (
          <div className="space-y-2">
            {/* flat-allow: signature pad (acknowledged signature) */}
            <div className="light-surface border border-neutral-200 rounded-lg p-4 bg-[var(--color-white)]">
              <Image src={`/api/files/${data.customer_signature}`} alt="Customer signature" width={320} height={128} unoptimized className="max-h-32 mx-auto w-auto h-auto" />
            </div>
            <StatusBadge tone="success" size="sm">Customer acknowledged</StatusBadge>
          </div>
        ) : (
          <SignatureCanvas
            onSave={(url) => saveSignature('customer_signature', url)}
            existingSignature={data.customer_signature ? `/api/files/${data.customer_signature}` : undefined}
            disabled={!isEditable}
          />
        )}
      </section>
    </div>
  );
}
