'use client';

import PageHeader from '@/components/ui/PageHeader';
import ExportButton from '@/components/ui/ExportButton';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import TimesheetTab from '@/components/incentives/TimesheetTab';

/**
 * Incentives — the Employee Monthly Time Record (GBCR paper form, digitised).
 * The old tab strip (CCR Claims / SRT Claims / Ledger / Summary / Job
 * Statement) was removed 2026-08-18; the record sheet IS the module now.
 * Mobile claims flow straight into it (Time In/Out, OT window, detail counts,
 * Amount $ (CCR) suggestions).
 */
// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; metadata defined in layout
export default function IncentivesPage() {
  const { canDo } = useModulePermissions('incentives');

  return (
    <div className="space-y-5 animate-fade-in page-container-fluid">
      <PageHeader
        eyebrow="Finance"
        title="Incentives"
        description="Employee monthly time record — fed by mobile detailing & recovery reports"
        actions={
          <ExportButton
            items={[{ type: 'incentives', label: 'Incentives' }]}
            disabled={!canDo('export')}
            title={canDo('export') ? undefined : 'Not permitted for your role'}
          />
        }
      />
      <TimesheetTab />
    </div>
  );
}
