import { describe, expect, it } from 'vitest';
import { TENANT, brandLine, pageTitle, staffEmailPlaceholder } from './tenant';

describe('tenant identity', () => {
  it('exposes the fields the shells and documents rely on', () => {
    expect(TENANT.name).toBeTruthy();
    expect(TENANT.legalName).toBeTruthy();
    expect(TENANT.code).toMatch(/^[A-Z0-9]{2,8}$/);
    expect(TENANT.logo.svg).toMatch(/^\/[\w-]+\.svg$/);
    expect(TENANT.currency).toMatch(/^[A-Z]{3}$/);
    expect(TENANT.timezone).toContain('/');
  });

  it('formats brand lines and titles from the tenant name', () => {
    expect(brandLine('Fleet Ops')).toBe(`${TENANT.name} · Fleet Ops`);
    expect(pageTitle()).toBe(`${TENANT.name} ${TENANT.productName}`);
    expect(pageTitle('CCR/SRT Task')).toBe(`${TENANT.name} ${TENANT.productName} — CCR/SRT Task`);
  });

  it('builds email placeholders from the staff domain', () => {
    expect(staffEmailPlaceholder()).toBe(`you@${TENANT.staffEmailDomain}`);
    expect(staffEmailPlaceholder('name')).toBe(`name@${TENANT.staffEmailDomain}`);
  });
});
