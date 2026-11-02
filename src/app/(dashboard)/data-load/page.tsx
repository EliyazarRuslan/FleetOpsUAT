'use client';

import { useState } from 'react';
import PageHeader from '@/components/ui/PageHeader';
import FleetUploadSection from '@/components/data-load/FleetUploadSection';
import FixedUploadSection from '@/components/data-load/FixedUploadSection';

/**
 * Data Load — admin hub for Excel-based register loads. Each loader owns its
 * import semantics:
 *   Fleet Listing         — dynamic column mapping, upsert by vehicle_no
 *   Replacement Pool      — fixed "Replacement Pool" sheet, upsert by plate
 *   Vehicle Availability  — 3 fixed sheets, full replace per source tab
 *
 * Route access is super_admin (nav + API routes both enforce it).
 */

type LoaderKey = 'fleet' | 'replacement-pool' | 'vehicle-availability';

const LOADERS: { key: LoaderKey; label: string; icon: string }[] = [
  { key: 'fleet', label: 'Fleet Listing', icon: 'M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 00-.879-2.121l-2.17-2.17A3 3 0 0014.88 9H13.5m-6 0V6.375c0-.621.504-1.125 1.125-1.125h5.25c.621 0 1.125.504 1.125 1.125V9m-6 0h6' },
  { key: 'replacement-pool', label: 'Replacement Pool', icon: 'M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4' },
  { key: 'vehicle-availability', label: 'Vehicle Availability', icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01' },
];

export default function DataLoadPage() {
  const [active, setActive] = useState<LoaderKey>('fleet');

  return (
    <div className="page-container space-y-6 animate-fade-in">
      <PageHeader
        eyebrow="Admin"
        title="Data Load"
        description="Upload ops workbooks into FleetOps registers. Each loader previews what will change before anything is written."
      />

      {/* Loader selector */}
      <div role="tablist" aria-label="Data loaders" className="flex flex-wrap gap-1.5">
        {LOADERS.map((l) => {
          const isActive = active === l.key;
          return (
            <button
              key={l.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActive(l.key)}
              className={`interactive flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/40 ${
                isActive ? 'bg-inverse text-on-inverse' : 'bg-surface-raised text-neutral-500 border border-neutral-200 hover:text-ink'
              }`}
            >
              <svg className="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d={l.icon} />
              </svg>
              {l.label}
            </button>
          );
        })}
      </div>

      {active === 'fleet' && <FleetUploadSection />}

      {active === 'replacement-pool' && (
        <FixedUploadSection
          eyebrow="Data Load"
          title="Replacement Pool Load"
          description='Upload the "Replacement Pool Vehicle Availability List" workbook. The "Replacement Pool" sheet is read with its fixed column layout; vehicles are matched by plate.'
          endpointBase="/api/replacements/upload"
          commitNote="Existing pool vehicles are updated from the sheet and new plates are added. Live assignments (replacement for) and vehicles missing from the sheet are untouched."
        />
      )}

      {active === 'vehicle-availability' && (
        <FixedUploadSection
          eyebrow="Data Load"
          title="Vehicle Availability Load"
          description='Upload the "Availability As Of" workbook. Three sheets are read: "Available  ST  TD  Workshop", "LOUST" and "Long Term " (exact names, fixed layouts; "Parking" is column B on the Available sheet and column D on LOUST).'
          endpointBase="/api/vehicle-availability/upload"
          commitNote="Full replace per tab: all existing rows in each tab (AVAILABLE / LOUST / LONG TERM) are deleted, then the sheet rows are loaded. Edits made in the app since the last load are overwritten."
        />
      )}
    </div>
  );
}
