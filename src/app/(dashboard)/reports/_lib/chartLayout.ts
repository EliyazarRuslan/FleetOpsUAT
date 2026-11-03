import type { ChartModel } from './vizSeries';

export type ChartSpan = 'full' | 'wide' | 'normal' | 'narrow';

/**
 * Grid slot per span over a 6-column lg grid. Every span divides 6 exactly
 * (6 / 3 / 2), so mixed sizes still tile without leaving dead columns — a
 * 4-and-3 pairing would sum to 7 and force a wrap.
 */
export const SPAN_CLASS: Record<ChartSpan, string> = {
  full: 'md:col-span-2 lg:col-span-6',
  wide: 'md:col-span-2 lg:col-span-6',
  normal: 'lg:col-span-3',
  narrow: 'lg:col-span-2',
};

/** Muted caption beside a chart title — names the measure without repeating it. */
export function modelCaption(model: ChartModel): string | undefined {
  switch (model.kind) {
    case 'column':
      return model.series.length > 1 ? `${model.series.length} series` : model.measureLabel;
    case 'line':
      return model.measureLabel;
    case 'area':
      return `${model.keys.length} series`;
    case 'hbar':
      return 'Ranked';
    case 'donut':
      return 'Share';
    default:
      return undefined;
  }
}
