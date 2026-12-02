import type { GuideModule } from '../_content/types';

/** Modules the reader can see in the sidebar, in input order; showAll bypasses the filter. */
export function guideModulesFor(
  modules: readonly GuideModule[],
  visibleHrefs: ReadonlySet<string>,
  showAll: boolean,
): GuideModule[] {
  return showAll ? [...modules] : modules.filter((m) => visibleHrefs.has(m.href));
}
