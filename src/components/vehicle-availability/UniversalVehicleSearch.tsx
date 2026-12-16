'use client';

import Input from '@/components/ui/Input';
import { groupHitsByTab, type LocateGroup, type LocateHit, type LocateTab } from '@/lib/vehicleLocate';
import { useVehicleLocate } from './useVehicleLocate';
import { statusDisplay } from './statusVocabulary';

interface UniversalVehicleSearchProps {
  value: string;
  onChange: (value: string) => void;
  currentTab: LocateTab;
  onJump: (tab: LocateTab) => void;
}

/**
 * One search bar for every tab of Replacements. The
 * value filters whichever tab is open; underneath, a "found in" strip shows
 * every tab that holds a matching plate so the user can jump straight to it.
 */
export default function UniversalVehicleSearch({ value, onChange, currentTab, onJump }: UniversalVehicleSearchProps) {
  const locate = useVehicleLocate(value);
  return (
    <div className="space-y-2">
      <Input
        type="search"
        placeholder="Search any tab — vehicle number, replacement for, model, customer, remarks…"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Search vehicles across all tabs"
      />
      {locate.enabled && (
        <LocateStrip
          q={locate.q}
          groups={groupHitsByTab(locate.data ?? [])}
          loading={locate.isLoading}
          error={locate.isError}
          currentTab={currentTab}
          onJump={onJump}
        />
      )}
    </div>
  );
}

function LocateStrip({
  q,
  groups,
  loading,
  error,
  currentTab,
  onJump,
}: {
  q: string;
  groups: LocateGroup[];
  loading: boolean;
  error: boolean;
  currentTab: LocateTab;
  onJump: (tab: LocateTab) => void;
}) {
  const eyebrow = 'text-xs font-medium text-neutral-500';
  if (loading) return <p className={eyebrow}>Searching all tabs…</p>;
  if (error) return <p className="text-xs font-medium text-[var(--status-danger-fg)]">Cross-tab search unavailable right now.</p>;
  if (groups.length === 0) {
    return <p className={eyebrow}>No vehicle matching &ldquo;{q}&rdquo; in any tab</p>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={eyebrow}>Found in</span>
      {groups.map((g) => (
        <TabHitChip key={g.tab} group={g} isCurrent={g.tab === currentTab} onJump={onJump} />
      ))}
    </div>
  );
}

function hitSummary(hits: LocateHit[]): string {
  const plates = [...new Set(hits.map((h) => h.vehicleNo))];
  const shown = plates.slice(0, 3).join(', ');
  const more = plates.length > 3 ? ` +${plates.length - 3}` : '';
  const status = hits.length === 1 && hits[0].status ? ` · ${statusDisplay(hits[0].status)}` : '';
  return `${shown}${more}${status}`;
}

function TabHitChip({ group, isCurrent, onJump }: { group: LocateGroup; isCurrent: boolean; onJump: (tab: LocateTab) => void }) {
  const tone = isCurrent
    ? 'border-inverse bg-inverse text-on-inverse'
    : 'border-[var(--color-warm-border)] bg-surface-raised text-ink hover:border-[var(--color-primary)] hover:bg-[var(--color-cream)]';
  return (
    <button
      type="button"
      onClick={() => onJump(group.tab)}
      aria-current={isCurrent ? 'true' : undefined}
      title={isCurrent ? 'Showing this tab' : `Open ${group.label}`}
      // flat-allow: chip — jump-to-tab result
      className={`interactive touch-hit flex items-center gap-2 rounded-md border px-3 py-1 text-xs ${tone}`}
    >
      <span className="font-semibold">{group.label}</span>
      <span className={isCurrent ? 'text-white/80' : 'text-neutral-500'}>{hitSummary(group.hits)}</span>
      <span className={`rounded-sm px-1.5 text-xs font-bold tabular-nums ${isCurrent ? 'bg-white/20' : 'bg-[var(--color-primary)]/15 text-[var(--color-primary-dark)]'}`}>
        {group.hits.length}
      </span>
    </button>
  );
}
