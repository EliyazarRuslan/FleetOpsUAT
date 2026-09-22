# FleetOps remediation results

Scope: the 18 findings in the 22 September review. Changes are in the working tree; no commit, deployment, migration, or live data repair was performed.

## Changes

| Findings | Resolution |
| --- | --- |
| 1 | Runner images are decoded/re-encoded and served as safe images. Signed attachment references bind stored metadata to the full runner token and job. |
| 2 | Mobile waiver/payment/voucher-void actions resolve an active linked account and enforce the same action policy as desktop. |
| 3–5 | Authentication reloads current roles/status. Password-bound session fingerprints reject stale credentials. SSO preserves disabled accounts, and linked mobile password login uses the authoritative web password. |
| 6–7 | Creation and attachment share locked source validation, server-derived amounts and customer matching. Draft line edits retain the bill-header lock until commit. |
| 8–9 | Financial outcomes project only at terminal workflow states. Submission and workflow creation share a transaction; legacy orphaned submissions have an explicit retry action. |
| 10–11 | Page/worker replay, retries and deletion are owner-bound. Device keys are owner-scoped. Business conflicts retain reports for reconciliation. Older ownerless records are preserved and flagged for recovery. |
| 12–13 | Report, photo rows, dispatch, job projections and runner claim use one SQL transaction. Retained job locks serialize JSON updates; failed required writes roll back. READY_RETURN is accepted by the completion UPDATE, whose affected rows are checked. |
| 14 | Vehicle transitions lock the stable vehicle row before reading and validating current state in the same transaction. |
| 15–16 | Fleet imports reconcile the full source on each run, retry failures, and preserve existing servicing dates instead of overwriting them with inspection dates. |
| 17 | Failed scheduler-settings reads preserve current schedules; unavailable settings do not activate default jobs on startup. |
| 18 | Operational events use the cross-process bridge when no local socket exists. Runner bearer tokens are omitted from broadcast payloads. |

An additional production-build blocker was corrected: `FLEET_PLATES_CAP` now lives in the shared fleet DTO module rather than being exported from a Next.js route. Runtime behavior is unchanged.

## Verification

Final commands ran against the completed source on 22 September 2026. Targeted regressions include denied financial actions, safe attachment round trips, revoked account authority, source duplication, workflow rollback, owner changes during requests, conflict retention, late submission failures, import recovery, scheduler failure, and bridge delivery selection.

- React Doctor full scan: **100/100, no issues, 1,853 files scanned**. No Doctor configuration changes or new rule suppressions.
- `npm run lint`: passed.
- `npm run build`: passed with the default Turbopack builder, including route type validation and 270 static pages. Used localhost/placeholder database credentials; no live database validation. An earlier transient Google-font resolution failure cleared on retry. A non-fatal tracing warning remains in the pre-existing voucher-PDF import chain through `next.config.ts`.
- `npx tsc --noEmit --incremental false`: passed.
- `npm test`: **238 files passed; 2,996 tests passed; 1 skipped**.
- React Doctor changed-file scan: **100/100, no issues, 65 files scanned**.
- `git diff --check`: passed.

Build, test and scanner outputs are retained locally in `/tmp/fleetops-fix-build-final.log`, `/tmp/fleetops-fix-tests-final.log`, `/tmp/fleetops-fix-lint-final.log`, `/tmp/fleetops-fix-types-final.log`, `/tmp/fleetops-fix-doctor-final2.log`, and `/tmp/fleetops-fix-doctor-diff-final.log`. Temporary logs are not permanent release artifacts.

## Rollout and data recovery

1. Existing sessions issued before password-bound fingerprints require users to sign in again. Old runner forms with uploaded-but-unsubmitted images must reload and re-upload to obtain signed references. Safe legacy stored images remain viewable; invalid image bytes are rejected.
2. Retained offline work with a known owner becomes available when that owner returns. Older ownerless records are not auto-assigned to the next login; the Sync notice points to office recovery. Follow `offline-queue-recovery.md`, preserving device storage and original idempotency IDs.
3. No schema change is required for these fixes. The existing operational tables/columns and socket bridge secret must be configured. Scheduler settings must be readable; during an outage, existing schedules remain in place and a fresh process waits for a successful settings load.
4. Existing bad records are not automatically corrected. Read-only billing and operational reconciliation SQL is supplied in this directory but has not been run. Confirm source records before repairing duplicate invoices, missing claims/workflows, return jobs, or historical servicing dates.
5. Concurrency regression tests use controlled doubles and SQL locking assertions. Real SQL Server concurrency, database permissions, native Android compatibility, and deployed multi-process/browser smoke tests still require staging validation. The local production build does not replace those checks.

## Boundary of the result

React Doctor's 100/100 is a static code-health score, not a claim of zero security risk or exhaustive production certification. Historical VAPT evidence was preserved at `2026-09-22-prior-vapt-evidence.txt` before updating the relevant security assertions. Its separate observations about cookie-only logout (a copied token remains valid until expiration, suspension, or credential change) and anonymous media delivery were outside the 18-finding remediation and remain unchanged. These need a separate session-revocation/media-access design before treating this as an exhaustive security sign-off.
