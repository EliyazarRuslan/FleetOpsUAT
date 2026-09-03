'use client';

import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import StatusBadge from '@/components/ui/StatusBadge';
import type {
  VehicleVoucherForm,
  VoucherFormData,
  VoucherTemplate,
} from '@/lib/vehicleVouchers/types';
import { sectionProgress } from './formHelpers';

interface VoucherEditorHeaderProps {
  template: VoucherTemplate;
  form: VehicleVoucherForm;
  formData: VoucherFormData;
  isDraft: boolean;
  saving: boolean;
  savedFlash: boolean;
  onBack: () => void;
}

/** Autosave indicator copy — blank once neither state applies. */
function saveStatusLabel(saving: boolean, savedFlash: boolean): string {
  if (saving) return 'Saving…';
  return savedFlash ? 'Saved ✓' : '';
}

/**
 * Sticky header + section progress rail. Wrapping them in one sticky box
 * avoids pinning the rail to a hardcoded header height.
 */
export default function VoucherEditorHeader({
  template,
  form,
  formData,
  isDraft,
  saving,
  savedFlash,
  onBack,
}: VoucherEditorHeaderProps) {
  return (
    <div className="sticky top-0 z-30">
      <MobileHeader
        title={template.shortTitle}
        subtitle={[form.voucherNo, form.vehicleNumber].filter(Boolean).join(' · ')}
        leading={<MobileBackButton onClick={onBack} label="Back to vouchers" />}
        actions={<StatusBadge tone={form.status === 'SIGNED' ? 'success' : 'warning'} size="sm">{form.status}</StatusBadge>}
      />

      {/* One bar per section, filled as that section completes. */}
      <div className="flex items-center gap-2 border-b border-[var(--color-warm-border)] bg-white/95 px-4 py-2 backdrop-blur">
        <div className="flex flex-1 gap-1.5">
          {template.sections.map((section) => (
            <span
              key={section.key}
              title={section.title}
              className={`h-1.5 flex-1 rounded-full ${
                sectionProgress(section, formData).complete
                  ? 'bg-[var(--color-primary)]'
                  : 'bg-[var(--color-warm-border)]'
              }`}
            />
          ))}
        </div>
        {isDraft && (
          <span className="shrink-0 text-3xs font-semibold uppercase tracking-label text-neutral-400">
            {saveStatusLabel(saving, savedFlash)}
          </span>
        )}
      </div>
    </div>
  );
}
