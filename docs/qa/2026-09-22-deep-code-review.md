# FleetOps deep code review — 22 September 2026

Reviewed checkout: `930b742`. Assessment: **do not give unconditional production QA sign-off until the P1 findings are resolved and regression-tested.**

This review identified 18 actionable defects across access control, billing, mobile submission, synchronization, and runtime behavior. P1 means a high-impact security, financial, or data-loss issue to fix before sign-off; P2 means an important correctness/reliability defect. These are source-confirmed paths, not claims of observed production incidents. No production database was queried, no exploit was sent to a live service, and no application code was changed.

## Findings

### 1. P1 — Runner attachments can execute HTML in a manager's session

**Evidence:** `src/app/api/runner/[token]/upload/route.ts:64`, `src/app/api/runner/[token]/submit-claim/route.ts:17–22,178–191`, `src/app/api/runner/submission-photos/[id]/route.ts:63–68`, `src/components/incentives/runner-claims/ClaimDetailSections.tsx:118`.

The upload route trusts the multipart MIME declaration and stores the raw bytes. Claim submission independently accepts an arbitrary `mimeType` from the runner. The photo-serving route uses that persisted value as `Content-Type` without forcing a download. A holder of a valid runner link can upload HTML labelled as JPEG, submit its reference with `mimeType: text/html`, and have a manager open it using the existing photo link. The document runs under the FleetOps origin; the application's CSP permits inline scripts. HttpOnly cookies do not prevent script from making authenticated same-origin requests.

**Fix:** Keep attachment metadata server-side, accept only an opaque attachment ID bound to the token/job, verify image contents, and enforce safe response MIME types. Add a test that untrusted attachment metadata cannot produce an executable same-origin document.

### 2. P1 — Mobile users bypass financial action permissions

**Evidence:** `src/app/api/mobile/customer-charges/[id]/waive/route.ts:24–30,70–78`; compare `src/app/api/customer-charges/[id]/waive/route.ts:20`.

The mobile endpoint authenticates the account but performs no financial permission or ownership check before waiving the supplied charge. A normal FIELD_OFFICER can enumerate charge IDs through the mobile list and waive another customer's charge. The desktop path requires the `customer-charges/waive` action. Mobile paid and voucher-void handlers exhibit the same authentication-only pattern.

**Fix:** Apply the same action policy across desktop/mobile through a shared authorization service, resolve the active linked principal, and record the financial actor. Add negative contract tests for every mobile financial mutation.

### 3. P1 — Suspended/demoted web users retain existing authority

**Evidence:** `src/lib/auth.ts:158–162` and `requireRole` immediately below it.

Authentication returns JWT roles without reloading account status or roles. The activity UPDATE is not an authorization check. A suspended or demoted administrator retains old privileges until the existing eight-hour token expires, including routes that trust the token's super-admin role.

**Fix:** Check active status and current roles or enforce revocable session versions on requests. Test suspension and demotion using an already-issued token.

### 4. P1 — Mobile login can undo account suspension

**Evidence:** `src/app/api/mobile/auth/from-web/route.ts:78–81`; `src/app/api/mobile/auth/sso/route.ts:134–155`.

Both paths update an existing mobile account to `active: true` before checking whether it is inactive. A suspended account can be reactivated with an existing web session or still-valid Entra credentials. The subsequent inactive check cannot protect an account the handler just activated.

**Fix:** Preserve existing deactivation, check linked account eligibility before upsert/token issuance, and make reactivation an explicit administrator action.

### 5. P2 — Password resets leave old mobile credentials valid

**Evidence:** `src/app/api/settings/users/[id]/reset-password/route.ts:55–58`; `src/app/api/mobile/auth/login/route.ts:64–84`; provisioning in `src/app/api/settings/users/route.ts:121–139`.

Provisioning stores a password hash in both account stores, but password reset updates only `users`. The mobile login endpoint continues accepting the old `mobile_users` hash indefinitely. The self-service password-change route also updates only the web store. This affects accounts provisioned with a mobile password, even if the current web UI normally uses the bridge.

**Fix:** Consolidate authentication or update both stores reliably and revoke affected sessions. Test both login surfaces after administrative and self-service password changes.

### 6. P1 — Normal bill creation permits duplicate invoicing

**Evidence:** `src/server/customerBills.ts:441–444`; `src/app/api/customer-bills/route.ts:35–43,103–119`; claim picker in `src/app/(dashboard)/customer-bills/_components/BillFormModal.tsx`.

`createBill` inserts CLAIM/CHARGE lines directly, bypassing the eligibility and active-bill checks in `addLinesFromClaims`. The normal form lists APPROVED claims that may already belong to another draft. Create two drafts using the same claim before billing either; both retain the chargeable amount and can proceed to billing. Idempotent charge promotion does not remove the duplicate invoice. The API also trusts caller-supplied source amounts rather than deriving them from the source.

**Fix:** Use one source-validation and locking path for creation and attachment. Validate source status, customer, and active bill membership, and derive source amounts on the server. Test two sequential and concurrent attempts to bill the same source.

### 7. P1 — Claim attachment can modify an already-approved bill

**Evidence:** `src/server/customerBills.ts:465–469,501–505,556–560`; unconditional header-total update in `recomputeBillTotals`.

Attachment reads DRAFT status without retaining a header lock. At the transaction's default isolation, another request can submit and approve the bill after this read while attachment is loading claims. Attachment subsequently inserts lines and recalculates totals without rechecking status, changing the content after approval.

**Fix:** Serialize all bill edits/status transitions on a retained bill-header lock and recheck status in that protected transaction. Test approval interleaved between attachment's status read and inserts using SQL Server integration tests.

### 8. P1 — Multistep bill workflows approve the bill too early

**Evidence:** `src/server/workflow/projections/customerBill.ts:25–31`; `src/server/workflow/engine.ts:289–301`.

The engine invokes `onApprove` for every approval decision, including a transition to another approval step. The bill projector immediately changes SUBMITTED to APPROVED. With a supported two-step bill workflow, the first approver makes the bill billable before the second approver acts. The later decision then fails the domain status guard because the bill is no longer SUBMITTED. This finding is conditional on configuring multiple approval steps; it does not claim the deployed definition has them today.

**Fix:** Project final financial outcomes in `onComplete`, as the quotation projector does. Test intermediate approval, final approval, and rejection after an intermediate approval.

### 9. P2 — Workflow-start failure strands submitted bills

**Evidence:** `src/server/customerBills.ts:576–602`.

The service commits SUBMITTED first, then catches a failed workflow start and returns success. A transient failure leaves a submitted bill without an approval instance. Repeating Submit fails the DRAFT-only guard, so the ordinary UI cannot recover it.

**Fix:** Make workflow creation and submission atomic, or persist a durable retry task and allow idempotent recovery of the missing instance. Add a reconciliation check for submitted bills without workflows.

### 10. P1 — Shared-device offline writes are attributed to the next user

**Evidence:** `src/lib/mobile/auth.tsx:117–130,182–194`; `src/lib/offline/queue.ts:940`; `QueuedItem` and the shared IndexedDB store in that file.

Logout retains pending writes. Queue records have no owner identity, and replay uses the current session's bearer token. User A can queue an expense, log out, and have it replay after B logs in. The claims endpoint assigns ownership from B's token, so A's expense becomes B's claim. If A's first request committed but its response was lost, per-user idempotency also fails to catch the replay under B.

**Fix:** Persist owner identity and isolate listing, retry, and replay by that owner in both page and service worker. Retain A's writes until A returns; do not solve this by silently deleting pending work.

### 11. P1 — Offline conflict responses discard unaccepted reports

**Evidence:** `src/app/m/(app)/assignments/detailing/page.tsx:1110–1118`; `src/app/api/mobile/detailing-reports/route.ts:372–406`; `src/lib/offline/queue.ts:985–999`.

Detailing submission does not set `conflictOn409`. The API uses 409 `JOB_COMPLETED` to reject a fresh report when the job has already completed; accepted-report dedupe returns 200. If an operator completes the job while the runner is offline, replay receives that rejection but treats it as successful dedupe, deletes the report, and clears its scope. Form/expense data is lost from the queue without being accepted by the server. The worker has equivalent behavior.

**Fix:** Retain these conflicts for reconciliation, opt the caller into conflict semantics, and distinguish duplicate acknowledgement from rejected business transitions. Test the offline-submit/remote-completion/reconnect sequence.

### 12. P1 — Partial submissions become permanent success on retry

**Evidence:** `src/app/api/mobile/detailing-reports/route.ts:372–393,442–496,680`.

The report is inserted before dispatch completion, job projection, and claim creation. If a later step fails, the first response is an error but the next request finds the report and returns success immediately, skipping the failed steps. The offline queue then removes its retry. This can leave a stored report with an unfinished job or missing incentive claim indefinitely.

**Fix:** Commit required effects atomically or track durable processing steps and resume incomplete work on retry. Test failures after report insertion and immediately before claim creation.

### 13. P1 — READY_RETURN submission reports success without completing the job

**Evidence:** `src/app/api/mobile/detailing-reports/route.ts:598–615`; `src/server/mobile/completionLock.ts:109–113`.

The UI and completion lock allow Submit Job in READY_RETURN, but the completion UPDATE accepts only PENDING, IN_PROGRESS, WORKSHOP, or NULL. It affects zero rows, which the handler ignores. The report and dispatch completion are already saved, and the response can still say `jobCompleted: true` while the job remains READY_RETURN.

**Fix:** Align allowed transitions across UI/lock/write, check affected rows, and return persisted state. Cover the complete return-and-submit workflow.

### 14. P2 — Concurrent vehicle transitions validate stale state

**Evidence:** `src/server/mutations/vehicleStatusChange.ts:53–70`; `src/server/status/transitions.ts:15–18`.

The current status is read and validated outside the write transaction. Two requests can both read AVAILABLE. One commits WORKSHOP; the second then expires WORKSHOP and writes SHORT_TERM using its stale AVAILABLE validation, even though WORKSHOP → SHORT_TERM is forbidden. The second audit event also records the wrong predecessor. A unique-current-status index does not prevent this serialized-write/stale-read interleaving.

**Fix:** Lock a stable vehicle row, then read/validate/write within one transaction. Test competing transitions against the real database isolation behavior.

### 15. P2 — A failed fleet import can suppress all subsequent retries

**Evidence:** `src/server/imports/fleetListingImport.ts:267–275,299–302`; final `writeState('OK', ...)` after per-row errors.

When the full upstream fetch fails after a successful precheck, the importer saves the new count/marker with ERROR. The next run compares only count/marker, sees a match, and skips the failed import. Per-row failures also advance the marker as OK. Unless upstream changes again or an operator forces a run, missing data is never retried. Separately, count plus maximum status date cannot detect edits to customer, contract, inspection, or other non-status fields.

**Fix:** Keep a last-successful checkpoint separate from attempt telemetry; advance it only after required writes succeed. Use a change marker covering all synchronized data, or perform periodic full reconciliation. An isolated executable reproduction confirms ERROR followed by SKIPPED without a second full fetch.

### 16. P1 — Fleet sync overwrites servicing data with unrelated inspection data

**Evidence:** `src/server/imports/fleetListingImport.ts:362–363,410–411`; downstream use in `src/server/maintenance/queries.ts:18–31`.

Every matched fleet row receives `last_servicing_date = NULL` and `next_servicing_date = gb_nextinspectdate`. A sync can erase a legacy servicing baseline and replace a servicing due date with an LTA inspection date. Maintenance uses these fields as its fallback source when a typed servicing row is absent, so maintenance scheduling can become wrong after a routine sync.

**Fix:** Preserve locally managed servicing fields unless an authoritative servicing source supplies them; keep inspection and service dates separate. Test sync over a vehicle with existing servicing dates. The audit reproduction confirms the incorrect values passed to the UPDATE.

### 17. P2 — Settings outages re-enable disabled scheduled jobs

**Evidence:** `src/server/cron/manager.ts:57–70,110–119`.

A failed settings query returns an empty map. The scheduler treats it as missing configuration and applies environment/default settings, including enabled=true. A DB-disabled job can therefore become active during a transient read failure; custom schedules are also replaced. The log misleadingly says current schedules are retained.

**Fix:** Distinguish load failure from a successful empty result and retain the last known configuration on failure. An isolated timer/DB mock reproduces a disabled fleet job becoming scheduled after one failed refresh.

### 18. P2 — Most operational realtime events never leave the web process

**Evidence:** `src/server/events.ts:9–44`; `src/server/socket.ts`'s process-local `io` and `emitEvent`; separate processes in `server.ts`/`package.json`.

Breakdown, status, job, detailing, and runner push helpers call only the in-process emitter. API handlers run in Next.js, while `io` is initialized in the separate socket process; the web copy remains null, so these emits silently do nothing. Workflow/timesheet notifications already use the cross-process HTTP bridge and demonstrate the required pattern. Other users miss immediate invalidations/toasts and rely on whatever polling or manual refresh their screen provides.

**Fix:** Route operational events through the existing bridge or a shared event transport. Add a two-process test that a real mutation event reaches a subscribed client.

## Validation and limits

- Existing baseline: `npm run lint` passed; `npx tsc --noEmit --incremental false` passed; `npm test` passed **227 files, 2,918 tests, one skipped**.
- Final verification including the audit evidence: lint and typecheck passed; **230 test files, 2,925 tests passed, one skipped**. Seven new mocked reproductions confirm the HTML attachment chain, unauthorized mobile waiver, cross-user replay, conflict data loss, failed import checkpoint, incorrect servicing values, and scheduler fallback. Files: `docs/qa/2026-09-22-security-reproductions.test.ts`, `docs/qa/2026-09-22-offline-reproductions.test.ts`, and `docs/qa/2026-09-22-reproductions.test.ts`.
- Audit evidence tests are separate from that baseline and deliberately assert current defective behavior. Passing them demonstrates a defect; it does not certify safety. Convert them into desired-behavior regression tests when fixing the corresponding code.
- Reviewed the architecture and system overview, then traced selected high-risk paths. This is a broad risk-focused review, not a claim that every route/UI branch was exhaustively audited.
- SQL concurrency findings are source-traced interleavings, not a live SQL Server stress test. Deployment configuration, production workflow definitions, historical affected records, native Android behavior, and restore/backup effectiveness were not verified.
- No production build or browser end-to-end run was performed in this review. No dependencies were installed, no migrations were executed, and no commits were created. Existing untracked `docs/security/` work was left untouched.

## Remediation order and QA exit criteria

1. Close executable attachment handling and mobile financial authorization; enforce account revocation across both surfaces.
2. Protect billing source uniqueness, immutable approved amounts, and terminal workflow outcomes.
3. Repair offline ownership, rejected-conflict retention, and resumable submission processing; fix READY_RETURN completion.
4. Preserve servicing records, repair import checkpoints, serialize vehicle transitions, and harden scheduler/realtime behavior.

Before sign-off, require targeted negative authorization tests, interrupted-operation replay tests, shared-device tests, and SQL Server concurrency tests for the findings above, followed by the full lint/type/test/build gates. Run read-only reconciliation to identify duplicate source lines across active bills, submitted bills without workflows, reports missing downstream claims, and READY_RETURN jobs with completed dispatches. Decide historical data corrections from that evidence rather than applying blanket repairs.
