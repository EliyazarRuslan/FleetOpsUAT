'use client';

// react-doctor-disable-next-line react-doctor/nextjs-missing-metadata -- client component; dev-only component sandbox, no SEO needed

/**
 * Component sandbox — dropdown/list primitives styled after the GB CRM look.
 * Route: /design-preview/ui (no auth; listed in proxy public paths, same as
 * /design-preview). Dev-only visual QA surface.
 */

import { useState } from 'react';
import Select from '@/components/ui/Select';
import MultiSelect from '@/components/ui/MultiSelect';
import StatusMenu from '@/components/ui/StatusMenu';
import StatusBadge from '@/components/ui/StatusBadge';
import TablePager from '@/components/ui/TablePager';
import FormPreview from './FormPreview';

const ROLE_OPTIONS = [
  { value: 'gb_admin', label: 'GB Admin' },
  { value: 'gb_approver', label: 'GB Approver' },
  { value: 'gb_sales', label: 'GB Sales Person' },
  { value: 'read_only', label: 'Read-Only Administrator' },
  { value: 'sys_admin', label: 'System Administrator' },
];

const TEAM_OPTIONS = [
  { value: 'gbcr_admin', label: 'GBCR Admin' },
  { value: 'gbcr_approver', label: 'GBCR Approver' },
  { value: 'gbcr_lease', label: 'GBCR Lease Lead' },
  { value: 'gbcr_mgmt', label: 'GBCR Management' },
  { value: 'gbcr_sales', label: 'GBCR Sales Team' },
  { value: 'lt_lease', label: 'LT Lease Lead' },
];

export default function UiSandboxPage() {
  const [role, setRole] = useState('gb_sales');
  const [team, setTeam] = useState('gbcr_sales');
  const [multiRoles, setMultiRoles] = useState<string[]>(['gb_sales']);
  const [multiTeams, setMultiTeams] = useState<string[]>(['gbcr_admin', 'gbcr_sales']);
  const [status, setStatus] = useState('active');
  const [page, setPage] = useState(1);

  return (
    <main className="min-h-screen bg-[var(--color-cream)] p-10">
      <div className="mx-auto flex max-w-xl flex-col gap-10">
        <section className="card flex flex-col gap-5 p-6">
          <h2 className="text-lg font-semibold text-charcoal">Select</h2>
          <Select
            label="Security Roles"
            required
            options={ROLE_OPTIONS}
            value={role}
            onChange={(e) => setRole(e.target.value)}
          />
          <Select
            label="Security Teams"
            options={TEAM_OPTIONS}
            value={team}
            onChange={(e) => setTeam(e.target.value)}
          />
          <Select
            label="Empty (placeholder)"
            options={TEAM_OPTIONS}
            value=""
            placeholder="Choose a team"
            onChange={() => {}}
          />
        </section>

        <section className="card flex flex-col gap-5 p-6">
          <h2 className="text-lg font-semibold text-charcoal">MultiSelect</h2>
          <div>
            <span className="label-th">Security Roles<span className="ml-1 text-[var(--color-danger)]">*</span></span>
            <MultiSelect
              className="mt-1.5"
              options={ROLE_OPTIONS}
              value={multiRoles}
              onChange={setMultiRoles}
              requireOne
              aria-label="Security roles"
            />
          </div>
          <div>
            <span className="label-th">Security Teams</span>
            <MultiSelect
              className="mt-1.5"
              options={TEAM_OPTIONS}
              value={multiTeams}
              onChange={setMultiTeams}
              aria-label="Security teams"
            />
          </div>
        </section>

        <section className="card flex items-center gap-4 p-6">
          <h2 className="text-lg font-semibold text-charcoal">StatusMenu</h2>
          <StatusMenu
            value={status}
            trigger={<StatusBadge tone={status === 'active' ? 'success' : 'neutral'}>{status}</StatusBadge>}
            options={[
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Inactive' },
              { value: 'suspended', label: 'Suspended' },
            ]}
            onSelect={setStatus}
          />
        </section>

        <section className="card p-0">
          <div className="p-6 pb-2">
            <h2 className="text-lg font-semibold text-charcoal">TablePager</h2>
          </div>
          <TablePager page={page} pageCount={5} onPage={setPage} total={43} pageSize={10} label="users" />
        </section>

        <FormPreview />
      </div>
    </main>
  );
}
