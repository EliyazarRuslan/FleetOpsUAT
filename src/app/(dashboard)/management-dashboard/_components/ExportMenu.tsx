'use client';

import Button from '@/components/ui/Button';
import type { DashTab } from '@/lib/managementDashboard/types';
import { toQuery, type DashState } from '../_lib/dashUrl';

interface ExportMenuProps {
  tab: DashTab;
  state: DashState;
  /** `export` action on the active tab's module. Renders nothing when false. */
  canExport: boolean;
}

/**
 * Downloads the active band as a two-sheet workbook for exactly the window on
 * screen. A plain navigation, not fetch — the route replies with an
 * attachment, so the browser save dialog is the whole interaction.
 */
export default function ExportMenu({ tab, state, canExport }: ExportMenuProps) {
  if (!canExport) return null;

  return (
    <Button
      variant="command"
      size="sm"
      onClick={() => window.location.assign(`/api/export/mgmt-dash-${tab}${toQuery(state)}`)}
      icon={
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
        </svg>
      }
    >
      Export to Excel
    </Button>
  );
}
