import type { StatStripItem } from '@/components/ui/stat/StatStrip';
import { formatValue } from './vizFormat';
import type { KpiValue } from './vizSeries';

/**
 * Headline figures as neutral StatStrip items. A KPI whose sheet is missing
 * from the payload reads "—" (unknown), never a misleading 0.
 */
export function kpiStripItems(kpis: readonly KpiValue[]): StatStripItem[] {
  return kpis.map((kpi) => ({
    label: kpi.label,
    value: kpi.available ? formatValue(kpi.value, kpi.format) : '—',
    sub: kpi.available ? undefined : 'Not in this report',
  }));
}
