import { NAV_ITEMS } from '@/components/layout/nav-config';
import { FLEET_MODULES } from './groups/fleet';
import { INSIGHTS_MODULES } from './groups/insights';
import { RECORDS_MODULES } from './groups/records';
import { TODAY_MODULES } from './groups/today';
import type { GuideModule } from './types';

const navIndex = (href: string): number => {
  const i = NAV_ITEMS.findIndex((item) => item.href === href);
  return i === -1 ? Number.MAX_SAFE_INTEGER : i;
};

/** All guide modules in sidebar order. */
export const GUIDE_MODULES: readonly GuideModule[] = [
  ...TODAY_MODULES,
  ...FLEET_MODULES,
  ...RECORDS_MODULES,
  ...INSIGHTS_MODULES,
].sort((a, b) => navIndex(a.href) - navIndex(b.href));

export function guideModule(slug: string): GuideModule | undefined {
  return GUIDE_MODULES.find((m) => m.slug === slug);
}
