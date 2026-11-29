import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(`${process.cwd()}/${path}`, 'utf8');
const css = source('src/app/globals.css');
const theme = () => css.match(/\.dashboard-theme\s*\{([^}]+)\}/)?.[1] ?? '';

describe('Control Room presentation contract', () => {
  it('isolates the dashboard theme from public, login and field layouts', () => {
    // The dashboard layout renders DashboardShell, which carries the opt-in class.
    expect(source('src/app/(dashboard)/layout.tsx')).toContain('<DashboardShell');
    expect(source('src/components/layout/DashboardShell.tsx')).toContain('dashboard-theme');
    for (const path of ['src/app/(auth)/layout.tsx', 'src/app/m/layout.tsx', 'src/app/r/[token]/layout.tsx']) {
      expect(source(path)).not.toContain('dashboard-theme');
    }
  });
  it('uses light bands inside page content; only the shell stays dark', () => {
    expect(theme()).toContain('--color-band-bg: var(--color-surface-raised)');
    expect(theme()).toContain('--color-band-fg: var(--color-ink)');
    expect(theme()).toContain('--color-band-fg-muted: var(--color-neutral-500)');
  });
  it('gives list-table headers the v2 gold band, including sticky column token consumers', () => {
    expect(theme()).toContain('--gbcr-table-header-bg: var(--table-band-bg)');
    expect(theme()).toContain('--gbcr-table-header-text: var(--color-ink)');
    expect(theme()).toContain('--gbcr-table-header-border: var(--table-band-border)');
  });
  it('explicitly themes the shell and the portaled mobile drawer', () => {
    expect(source('src/components/layout/Sidebar.tsx')).toContain('dashboard-shell');
    expect(source('src/components/layout/topbar/TopBar.tsx')).toContain('dashboard-header');
    expect(css).toContain('.dashboard-header { background: var(--color-surface-raised)');
    expect(source('src/components/layout/MobileNav.tsx')).toContain('dashboard-theme dashboard-shell');
    expect(css).toContain('.dashboard-shell :focus-visible');
  });
  it('keeps operational table grouping on light group bands and timeline headings on opt-in bands', () => {
    expect(source('src/app/(dashboard)/workshop/_components/WorkshopJobsTable.tsx')).toContain('group-band');
    expect(source('src/app/(dashboard)/vehicle-history/_components/HistoryTimeline.tsx')).toContain('control-room-band');
  });
  it('uses contrast-safe gold quotation references on both light layouts', () => {
    // Mobile cards (list section) and the desktop table each keep one gold ref.
    const quotations = source('src/app/(dashboard)/quotations/_components/QuotationsListSection.tsx')
      + source('src/app/(dashboard)/quotations/_components/QuotationsTable.tsx');
    expect(quotations.match(/text-\[var\(--color-primary-accessible\)\]/g) ?? []).toHaveLength(2);
  });
  it('pairs band foregrounds with their surface tokens without leaking onto light cards', () => {
    expect(source('src/app/(dashboard)/breakdown-roster/_components/RosterGrid.tsx')).toContain('text-base font-semibold text-[var(--color-band-fg)]');
    expect(source('src/app/(dashboard)/reports/_components/ReportGroup.tsx')).not.toContain('label-eyebrow');
    expect(source('src/components/command-center/BacklogRail.tsx')).not.toContain('bg-charcoal');
  });
});
