'use client';

import { useState } from 'react';
import SettingsSection from '@/components/settings/SettingsSection';
import StatusBadge from '@/components/ui/StatusBadge';
import SaveBar from '@/components/ui/SaveBar';
import {
  ACCESS_MODULES,
  MODULE_CREATE_FIELD,
  MODULE_READ_FIELD,
  modulesForHref,
  type AccessGroup,
  type AccessModule,
} from '@/lib/accessCatalog';
import { roleLabel, useRoles, type RoleEntry } from '../../_lib/useRoles';
import { useSettingsUnsavedGuard } from '../../_lib/settingsNavigation';
import RoleRail from './RoleRail';
import ModuleAccessCard from './ModuleAccessCard';
import CopyFromRoleDialog from './CopyFromRoleDialog';
import { filterModules, moduleFlagState, type PolicyMode } from './grants';
import { useAccessGrants, usePolicyMode } from './useAccessGrants';

const GROUP_ORDER: AccessGroup[] = ['core', 'operations', 'finance', 'admin'];
const GROUP_LABEL: Record<AccessGroup, string> = {
  core: 'Core',
  operations: 'Operations',
  finance: 'Finance',
  admin: 'Admin',
};

/**
 * Settings → Access Control. One screen for the whole permission model: pick a
 * role on the rail, then grant module visibility, record creation, field edits
 * and button actions per module. Replaces the old Module Access matrix and Read
 * & Write Access panes, which split one decision across two screens.
 */
export default function AccessControlSection() {
  const { roles } = useRoles();
  const { mode } = usePolicyMode();
  const {
    matrix, isLoading, isSaving, error, setGrants, setNavAccess, copyFromRole, stagedCount, save, discard,
  } = useAccessGrants();
  const isDirty = stagedCount > 0;
  useSettingsUnsavedGuard(isDirty);

  const [selectedRole, setSelectedRole] = useState('cce');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [copyOpen, setCopyOpen] = useState(false);

  const selectable = roles.filter((r) => !r.hidden);
  const activeRole: RoleEntry =
    selectable.find((r) => r.key === selectedRole) ?? selectable[0] ?? { key: selectedRole, builtIn: true };
  const roleKey = activeRole.key;
  const isSystemAdmin = roleKey === 'super_admin';

  const rolePerms = matrix[roleKey] ?? {};
  const searching = search.trim().length > 0;
  const matches = filterModules(ACCESS_MODULES, search);
  const visibleModuleCount = ACCESS_MODULES
    .filter((m) => moduleFlagState(rolePerms[m.module] ?? {}, MODULE_READ_FIELD, mode)).length;

  function toggleExpanded(module: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(module)) next.delete(module);
      else next.add(module);
      return next;
    });
  }

  /**
   * Module visibility writes the `__module__` sentinel and, while the engine is
   * still in legacy mode, mirrors the sidebar row. Several modules can share one
   * href (the Fleet tabs), so the bridge reflects whether ANY sibling is still
   * viewable — the same rule /api/me/nav applies under v2.
   */
  function handleVisible(mod: AccessModule, next: boolean) {
    setGrants(roleKey, mod.module, [{ fieldName: MODULE_READ_FIELD, canEdit: next }]);
    if (!mod.navHref) return;
    const anyVisible = modulesForHref(mod.navHref).some((sibling) =>
      sibling.module === mod.module
        ? next
        : moduleFlagState(rolePerms[sibling.module] ?? {}, MODULE_READ_FIELD, mode));
    setNavAccess(roleKey, mod.navHref, anyVisible);
  }

  return (
    <SettingsSection
      eyebrow="Access control"
      title="Access Control"
      description="Pick a role, then grant what it can open, create, edit and click. Changes are held until you press Save. Field edits are always deny-by-default; module visibility and actions follow the policy mode below."
      toolbar={
        <AccessToolbar
          search={search}
          onSearch={setSearch}
          canCopy={!isSystemAdmin}
          copyBlocked={isDirty}
          onCopy={() => setCopyOpen(true)}
          mode={mode}
        />
      }
    >
      {error && !isDirty && (
        <p role="alert" className="rounded-lg bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-fg)]">
          {error}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <RoleRail roles={roles} selected={roleKey} onSelect={setSelectedRole} lifecycleBlocked={isDirty} />

        <div className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="text-base font-semibold text-charcoal">{roleLabel(activeRole)}</h3>
            {!isSystemAdmin && (
              <p className="text-xs text-neutral-500">
                {visibleModuleCount} of {ACCESS_MODULES.length} modules visible
              </p>
            )}
          </div>

          {isSystemAdmin ? (
            <div className="card border-l-2 border-l-[var(--color-primary)] p-5">
              <p className="label-eyebrow text-[var(--color-primary-dark)]">Full access</p>
              <p className="mt-1.5 text-sm font-semibold text-charcoal">System Admin bypasses every permission check.</p>
              <p className="mt-1 text-xs text-neutral-500">
                Every module, field and action is granted in code, so there is nothing to configure here.
                Pick another role on the left to edit its access.
              </p>
            </div>
          ) : isLoading ? (
            <p className="text-xs italic text-neutral-400">Loading permissions…</p>
          ) : matches.length === 0 ? (
            <p className="text-xs italic text-neutral-400">
              No module, field or action matches “{search.trim()}”.
            </p>
          ) : (
            GROUP_ORDER.map((group) => {
              const groupMatches = matches.filter((m) => m.mod.group === group);
              if (groupMatches.length === 0) return null;
              return (
                <section key={group} className="space-y-2">
                  <div className="flex items-center gap-3">
                    <p className="label-eyebrow text-[var(--color-primary-dark)]">{GROUP_LABEL[group]}</p>
                    <span className="text-2xs text-neutral-400">{groupMatches.length}</span>
                    <span className="h-px flex-1 bg-[var(--color-warm-border)]" aria-hidden />
                  </div>
                  {groupMatches.map((match) => (
                    <ModuleAccessCard
                      key={match.mod.module}
                      match={match}
                      grants={rolePerms[match.mod.module] ?? {}}
                      mode={mode}
                      // A search hit expands its module so the matching field or
                      // action is visible without another click.
                      expanded={searching || expanded.has(match.mod.module)}
                      onToggleExpanded={() => toggleExpanded(match.mod.module)}
                      onSetVisible={(visible) => handleVisible(match.mod, visible)}
                      onSetCreate={(canCreate) =>
                        setGrants(roleKey, match.mod.module, [{ fieldName: MODULE_CREATE_FIELD, canEdit: canCreate }])}
                      onSetEntries={(entries) => setGrants(roleKey, match.mod.module, entries)}
                    />
                  ))}
                </section>
              );
            })
          )}
        </div>
      </div>

      <SaveBar mode="staged" count={stagedCount} saving={isSaving} error={error || null} onSave={() => void save()} onDiscard={discard} />

      <CopyFromRoleDialog
        isOpen={copyOpen && !isSystemAdmin}
        target={activeRole}
        sources={selectable.filter((r) => r.key !== roleKey)}
        onClose={() => setCopyOpen(false)}
        onConfirm={(sourceKey) => copyFromRole(sourceKey, roleKey)}
      />
    </SettingsSection>
  );
}

interface AccessToolbarProps {
  search: string;
  onSearch: (next: string) => void;
  canCopy: boolean;
  /** Copy writes straight to the server — blocked while edits are staged. */
  copyBlocked: boolean;
  onCopy: () => void;
  mode: PolicyMode;
}

/** Search, "Copy from role…" and the policy-mode badge above the grants. */
function AccessToolbar({ search, onSearch, canCopy, copyBlocked, onCopy, mode }: AccessToolbarProps) {
  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 sm:max-w-xs">
        <svg aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
        </svg>
        <input
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          aria-label="Search modules, fields and actions"
          placeholder="Search modules, fields, actions…"
          className="h-9 w-full rounded-lg border border-[var(--color-warm-border)] bg-white pl-8 pr-2 text-xs text-charcoal placeholder:text-neutral-400 focus:border-charcoal focus:outline-none"
        />
      </div>
      {canCopy && (
        <button
          type="button"
          onClick={onCopy}
          // Copy writes straight to the server — settle staged edits first.
          disabled={copyBlocked}
          title={copyBlocked ? 'Save or discard your changes first' : undefined}
          className="interactive disabled:cursor-not-allowed disabled:opacity-50 inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--color-warm-border)] bg-white px-3 text-xs font-semibold text-charcoal hover:bg-[var(--color-muted-bg)]"
        >
          <svg className="size-3.5 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 7.5V6.108c0-1.135.845-2.098 1.976-2.192.373-.03.748-.057 1.123-.08M15.75 18H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08M15.75 18.75v-1.875a3.375 3.375 0 00-3.375-3.375h-1.5a1.125 1.125 0 01-1.125-1.125v-1.5A3.375 3.375 0 006.375 7.5H5.25m11.9-3.664A2.251 2.251 0 0015 2.25h-1.5a2.251 2.251 0 00-2.15 1.586m5.8 0c.065.21.1.433.1.664v.75h-6V4.5c0-.231.035-.454.1-.664M6.75 7.5H4.875c-.621 0-1.125.504-1.125 1.125v12c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V16.5a9 9 0 00-9-9z" />
          </svg>
          Copy from role…
        </button>
      )}
      <span className="ml-auto flex items-center gap-2">
        <StatusBadge tone={mode === 'v2' ? 'success' : 'warning'} size="sm">
          {mode === 'v2'
            ? 'Enforced (deny-by-default)'
            : 'Legacy defaults (allow) — run seed to enforce deny-by-default'}
        </StatusBadge>
      </span>
    </div>
  );
}
