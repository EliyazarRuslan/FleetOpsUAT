import PageHeader from '@/components/ui/PageHeader';
import BackToReports from './BackToReports';
import { fmtRangeLabel } from '../_lib/format';
import type { ReportDataPayload } from '../_lib/vizTypes';

const GROUP_EYEBROW: Record<ReportDataPayload['group'], string> = {
  management: 'Higher Management',
  manager: 'Direct Manager',
};

export default function ReportDashboardHeader({ payload }: { payload: ReportDataPayload | null }) {
  return (
    <div>
      <BackToReports />
      <PageHeader
        className="mt-2"
        eyebrow={payload ? GROUP_EYEBROW[payload.group] : 'Report'}
        title={payload?.label ?? 'Report dashboard'}
        description={
          payload ? (
            <>
              {payload.description} Figures cover{' '}
              <span className="font-medium text-charcoal">{fmtRangeLabel(payload.from, payload.to)}</span>.
            </>
          ) : (
            'Loading this report…'
          )
        }
      />
    </div>
  );
}
