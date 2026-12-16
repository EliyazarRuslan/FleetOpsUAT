import PageHeader from '@/components/ui/PageHeader';
import BackToReports from './BackToReports';
import { fmtRangeLabel } from '../_lib/format';
import type { ReportDataPayload } from '../_lib/vizTypes';

export default function ReportDashboardHeader({ payload, loading }: { payload: ReportDataPayload | null; loading: boolean }) {
  return (
    <div>
      <BackToReports />
      <PageHeader
        className="mt-2"
        title={payload?.label ?? 'Report dashboard'}
        description={
          payload ? (
            <>
              {payload.description} Figures cover{' '}
              <span className="font-medium text-ink">{fmtRangeLabel(payload.from, payload.to)}</span>.
            </>
          ) : loading ? 'Loading this report…' : undefined
        }
      />
    </div>
  );
}
