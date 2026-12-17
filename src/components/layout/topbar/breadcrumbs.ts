import { SETTINGS_NAV } from '@/app/(dashboard)/settings/_components/settingsNav';
import { NAV_ITEMS } from '../nav-config';

const labels = new Map(NAV_ITEMS.map(item => [item.href, item.label]));
for (const section of SETTINGS_NAV) labels.set(`/settings/${section.id}`, section.label);

const identifier = /^(?:\d+|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/i;
// Dynamic dashboard segments can also be opaque strings, e.g. a report key.
const dynamicPath = /^\/(?:settings\/users|reports|inspections|accidents\/incidents(?:\/[^/]+\/statements)?)\/[^/]+$/;

export function breadcrumbsFor(
  pathname: string,
  { incidentsEnabled = false }: { incidentsEnabled?: boolean } = {},
): { label: string; href?: string }[] {
  const segments = pathname.split('/').filter(Boolean);
  // Inspections still has a dashboard list and detail route outside the sidebar.
  if (!labels.has(`/${segments[0]}`) && segments[0] !== 'inspections') return [{ label: 'FleetOps' }];

  // The incident tab and its case drawer share the same public feature flag.
  const incidentsUnavailable = !incidentsEnabled && segments[0] === 'accidents' && segments[1] === 'incidents';
  let path = '';
  return segments.map((segment, index) => {
    path += `/${segment}`;
    const label = labels.get(path) ?? (identifier.test(segment) || dynamicPath.test(path)
      ? 'Details'
      : segment.charAt(0).toUpperCase() + segment.slice(1).replaceAll('-', ' ').toLowerCase());
    if (index === segments.length - 1 || (incidentsUnavailable && index > 0)) return { label };
    return { label, href: path };
  });
}

// Some parent segments live inside a list page as a tab or a selected case.
export function breadcrumbHref(path: string): string {
  if (path === '/settings/users') return '/settings?section=users';
  if (path === '/accidents/incidents') return '/accidents?tab=incidents';
  const incident = path.match(/^\/accidents\/incidents\/([^/]+)(?:\/statements)?$/);
  return incident ? `/accidents?tab=incidents&case=${incident[1]}` : path;
}
