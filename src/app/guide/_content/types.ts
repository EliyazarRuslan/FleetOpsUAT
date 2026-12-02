import type { NavGroup } from '@/components/layout/nav-config';

/** n = 1..9 */
export interface ShotMarkLabel {
  n: number;
  label: string;
}

export interface GuideShot {
  id: string;
  kind: 'desktop' | 'phone';
  alt: string;
  caption?: string;
  marks: ShotMarkLabel[];
}

/** button = exact UI label, rendered as a chip */
export interface GuideStep {
  text: string;
  mark?: number;
  button?: string;
}

export interface GuideTourSection {
  heading: string;
  shot: GuideShot;
  steps: GuideStep[];
}

export interface GuideRecipe {
  question: string;
  steps: string[];
  tip?: string;
}

export interface GuideTerm {
  term: string;
  meaning: string;
}

export interface GuideModule {
  slug: string;
  /** Must equal a NAV_ITEMS href. */
  href: string;
  /** Must equal the nav label. */
  title: string;
  group: NavGroup;
  /** One line. */
  purpose: string;
  whoUsesIt: string;
  tour: GuideTourSection[];
  recipes: GuideRecipe[];
  terms: GuideTerm[];
  watchOut: string[];
}

/** x, y are percentages of the image. */
export interface ShotMeta {
  width: number;
  height: number;
  points: Record<number, { x: number; y: number }>;
}
