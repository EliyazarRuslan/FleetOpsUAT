import type { PreopenCheckDetail } from '../_lib/api';
import Stage1Evidence from './Stage1Evidence';

interface PreopenPanelProps {
  view: PreopenCheckDetail;
}

/** Drawer body: Stage 1 evidence left, the prep and QC work right (stacked under lg). */
export default function PreopenPanel({ view }: PreopenPanelProps) {
  return (
    <div data-testid="preopen-body" className="grid grid-cols-1 gap-4 p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
      <Stage1Evidence view={view} />
      {/* Work column: prep actions, workshop, vehicle status and QC (composed in Task 3.19). */}
      <div className="flex flex-col gap-4" />
    </div>
  );
}
