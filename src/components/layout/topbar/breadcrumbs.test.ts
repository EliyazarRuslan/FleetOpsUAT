import { describe, expect, it } from 'vitest';
import { breadcrumbsFor } from './breadcrumbs';

describe('breadcrumbsFor', () => {
  it('links each parent and leaves the current user unlinked', () => {
    expect(breadcrumbsFor('/settings/users/42')).toStrictEqual([
      { label: 'Settings', href: '/settings' },
      { label: 'Users', href: '/settings/users' },
      { label: 'Details' },
    ]);
  });

  it('uses the navigation labels, including settings section overrides', () => {
    expect(breadcrumbsFor('/command-center')).toStrictEqual([{ label: 'Command Center' }]);
    expect(breadcrumbsFor('/settings/system')).toStrictEqual([
      { label: 'Settings', href: '/settings' }, { label: 'System Info' },
    ]);
  });

  it('uses sentence case for a static slug without a label', () => {
    expect(breadcrumbsFor('/fleet/audit-log/')).toStrictEqual([
      { label: 'Fleet', href: '/fleet' }, { label: 'Audit log' },
    ]);
  });

  it.each(['/unknown', '/fleet-other/42', '/'])('falls back for %s', (path) => {
    expect(breadcrumbsFor(path)).toStrictEqual([{ label: 'FleetOps' }]);
  });

  it.each([
    '/fleet/72', '/fleet/03cd7ffd-3d62-4b47-b1f2-316bc9d60fad',
    '/settings/users/opaque-key', '/reports/fleet-summary', '/inspections/abc',
  ])('hides the identifier for %s', (path) => {
    expect(breadcrumbsFor(path).at(-1)).toStrictEqual({ label: 'Details' });
  });

  const statement = '/accidents/incidents/abc/statements/def';

  it('links the incident ancestors and masks both identifiers when incidents are enabled', () => {
    expect(breadcrumbsFor(statement, { incidentsEnabled: true })).toStrictEqual([
      { label: 'Accident', href: '/accidents' },
      { label: 'Incidents', href: '/accidents/incidents' },
      { label: 'Details', href: '/accidents/incidents/abc' },
      { label: 'Statements', href: '/accidents/incidents/abc/statements' },
      { label: 'Details' },
    ]);
  });

  it('keeps incident ancestors as plain labels when the tab is disabled', () => {
    expect(breadcrumbsFor(statement, { incidentsEnabled: false })).toStrictEqual([
      { label: 'Accident', href: '/accidents' },
      { label: 'Incidents' }, { label: 'Details' }, { label: 'Statements' }, { label: 'Details' },
    ]);
  });
});
