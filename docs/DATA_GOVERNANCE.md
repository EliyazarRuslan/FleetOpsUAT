# FleetOps Command Center — Data Governance

> **Version:** 1.0 | **Date:** 2026-04-18 | **Owner:** FleetOps Engineering + Data Protection Officer

---

## 1. Data Classification

All data stored or processed by FleetOps Command Center is classified into four tiers:

| Classification | Definition | Examples | Handling Requirements |
|---------------|------------|----------|----------------------|
| **Public** | Data intended for external visibility or with no sensitivity | Company name, public fleet size | No special controls |
| **Internal** | Operational data not intended for external sharing | Vehicle status codes, job counts, servicing schedules, workshop names | Access restricted to authenticated users |
| **Confidential** | Business-sensitive data that could harm operations if disclosed | Customer names, agreement details, contract dates, financial amounts (quotations), CCE assignments, salesman info | Role-based access control, audit logging required |
| **Restricted** | Highly sensitive personal data or security credentials | User passwords (hashed), email addresses, phone numbers, JWT tokens, API keys, database credentials | Encryption at rest, never logged in plaintext, minimal retention |

---

## 2. PII Inventory

### Tables Containing Personal Data

| Table | Column(s) | Data Type | Classification | Subject |
|-------|-----------|-----------|---------------|---------|
| `users` | `email` | User email address | Restricted | Employees |
| `users` | `full_name` | Full name | Confidential | Employees |
| `users` | `phone` | Phone number | Restricted | Employees |
| `users` | `password_hash` | Bcrypt hash | Restricted | Employees |
| `users` | `last_login_at` | Login timestamp | Internal | Employees |
| `breakdown_cases` | `customer_name` | Customer name at breakdown site | Confidential | Customers |
| `breakdown_cases` | `customer_phone` | Customer phone at breakdown site | Restricted | Customers |
| `fc_customers` | `customer_name` | Customer company/individual name | Confidential | Customers |
| `fc_customers` | `phone`, `company_phone` | Contact phone numbers | Restricted | Customers |
| `fc_customers` | `email` | Contact email | Restricted | Customers |
| `fc_customers` | `address` | Business address | Confidential | Customers |
| `fc_fleet_listing` | `customer_name` | Customer tied to vehicle | Confidential | Customers |
| `fc_fleet_listing` | `cce_customer`, `backup_cce` | CCE staff names | Confidential | Employees |
| `fc_fleet_listing` | `salesman` | Sales rep name | Confidential | Employees |
| `fc_audit_log` | `user_email`, `user_name` | Audit attribution | Confidential | Employees |
| `vehicle_events` | `actor_user_id` | Reference to user who performed action | Internal | Employees |
| `fc_accident_reports` | `driver_nric_enc` (+ `nric_key_id`) | Driver NRIC / FIN, AES-256-GCM encrypted | Restricted | Drivers / customers |
| `fc_accident_reports` | `form_data` → `enc.nric` per person | Third-party, passenger and injured persons' NRIC / FIN, AES-256-GCM encrypted | Restricted | Third parties |
| `fc_accident_reports` | `form_data` (names, DOB, gender, phone, email, address, occupation, licence date, injuries) | Singapore Accident Statement (SAS) content | Restricted | Drivers, third parties, passengers, injured persons |
| `fc_accident_reports` | `signatures` | Signature image URLs + SHA-256 | Restricted | Drivers / policyholders |
| `fc_accident_cases` | `driver_name` | Driver at the time of the accident | Confidential | Drivers / customers |
| `fc_accident_events` | `actor_user_id`, `actor_mobile_user_id` | Audit attribution (incl. every NRIC reveal) | Internal | Employees |

### Data NOT Stored

FleetOps Command Center does **not** store:
- National Registration Identity Card (NRIC) / FIN numbers — **except** in accident statements (see §2.1)
- Credit card or payment details
- Biometric data
- Health records
- Government-issued ID numbers (beyond vehicle registration)

### 2.1 NRIC / FIN in accident statements (since 2026-10-23)

FleetOps stores NRIC / FIN numbers **only** for the insurer's Singapore Accident Statement (GIA SAS),
which the CCR fills with the driver on `/m` (spec `docs/superpowers/specs/2026-10-23-accident-management-design.md` §3.6).

| Aspect | Rule |
|--------|------|
| **Purpose** | Completing and submitting the accident statement / insurance claim for the incident. Not used for any other purpose. |
| **Collection** | The driver acknowledges the PDPA notice and declaration (reproduced verbatim) before signing on the CCR's phone. |
| **Storage** | AES-256-GCM, random IV per value, ciphertext bound to the report and the person (AAD). Key `ACCIDENT_PII_KEY` (32 bytes, base64) lives in the server environment, never in the database; `nric_key_id` supports rotation (`ACCIDENT_PII_OLD_KEYS` decrypt-only). The feature fails closed when the key is missing. |
| **Display** | Masked everywhere (`S****567D`). No API response carries a ciphertext. Two statement PDFs exist: the **masked** copy (every NRIC masked — what the phone, the driver's email and staff without reveal rights get) and the **full** insurer copy (clear NRICs). |
| **Access** | Clear NRIC — the reveal, the full PDF (open or email), and NRIC documents (IC / DL, police report, insurance certificate, company stamp page) — requires catalog action `accidents:reveal-nric` (roles `cce`, `manager`; `super_admin`), office staff only, never a mobile session. They share one rate budget (10 per 15 min per user) and **every** read writes an `NRIC_REVEAL` row to `fc_accident_events` before the data leaves (`driver` / `thirdParty:<id>` for a reveal, `PDF_FULL`, `PDF_EMAIL_FULL`, `FILE:<kind>`; who, when, reason / recipients) — the number itself is never logged. If the audit row cannot be written, nothing is returned. The full PDF may be emailed only to company domains (`ACCIDENT_EMAIL_DOMAINS`), by staff holding both `email-report` and `reveal-nric`; the driver's own address may receive the masked copy only. On the phone, NRIC documents are readable only while the statement is a draft, and the creator's access ends when the case is closed or 30 days after signing. |
| **Files** | Statement files (the phone signature pads excepted — see §2.1 note) live in a **private** uploads root outside `public/` (`PRIVATE_UPLOADS_ROOT`, default `<app>/private-uploads`, or SharePoint) and are served only by access-checked routes; each read is limited to the statement's (or case's) own folder. |
| **Retention** | Case closure + 7 years (see §3), then purged with the statement. |
| **Erasure requests** | Handled by the DPO against the insurer's claim retention obligations; a void statement keeps its ciphertext until the retention purge. |

Note: the driver / policyholder signature PNGs drawn on the phone are uploaded through the shared mobile photo pipeline
(`breakdown-photos/unlinked/<owner>/…`, same as vouchers) and are not in the private accident bucket; each is bound to one
statement (a signature already used by another statement is refused) and re-hashed on every PDF render.

### 2.2 Driver names in accident reports (since 2026-10-23)

The **High-Risk Drivers** report (`accident-high-risk-drivers` on `/reports`, and its dashboard) and the
"Repeat drivers" panel of the management dashboard's Accidents tab list `fc_accident_cases.driver_name`
(Confidential, §2) with incident counts over 12 months.

| Aspect | Rule |
|--------|------|
| **Purpose** | Fleet-safety follow-up with the customer / driver's employer. Not for any other purpose. |
| **Access** | Reports module gate (`reports` view + `export` for the workbook; legacy fallback `super_admin`, `branch_manager`, `finance`); the dashboard tab needs the `accidents` module view. Only shown while accident management is on. |
| **Content** | Name as typed on the case, incident counts, plates, last incident date. No NRIC, contact or statement data. |
| **Downloads** | Exported workbooks are Confidential: keep them on company storage, do not forward outside Goldbell. |

---

## 3. Retention Matrix

| Module / Table | Data Description | Active Retention | Archive Policy | Deletion Trigger |
|----------------|-----------------|-----------------|----------------|-----------------|
| `users` | Employee accounts | Duration of employment + 90 days | Archive after deactivation | Account deletion request or 90 days post-termination |
| `vehicles` / `fc_fleet_listing` | Vehicle registry | Lifetime of vehicle in fleet | Archive on vehicle disposal | Fleet disposal + 12 months |
| `jobs` | Dispatch jobs | 24 months active | Archive to cold storage after 24 months | 36 months total then purge |
| `breakdown_cases` | Breakdown incidents | 24 months active | Archive after 24 months | 36 months total then purge |
| `workshop_jobs` | Workshop operations | 24 months active | Archive after 24 months | 36 months total then purge |
| `vehicle_statuses` | Status history | 12 months active | Purge non-current statuses older than 12 months | Rolling 12-month window |
| `vehicle_events` | Event timeline | 12 months active | Purge events older than 12 months | Rolling 12-month window |
| `vehicle_servicing` | Servicing schedules | Lifetime of vehicle | Archive on vehicle disposal | Fleet disposal + 12 months |
| `fc_customers` | Customer registry | Duration of active agreements + 24 months | Archive after last agreement ends + 24 months | Customer deletion request |
| `fc_audit_log` | Change audit trail | 36 months (regulatory minimum) | Archive to read-only storage after 36 months | 60 months total then purge |
| `inspection_*` | Inspection records + photos | 24 months active | Archive photos to cold storage after 12 months | 36 months total |
| `quotation_*` | Workshop quotations | 24 months active | Archive after 24 months | 36 months total |
| `storage/` (file uploads) | Photos, documents | 12 months hot storage | Move to cold storage after 12 months | 36 months total |
| `fc_accident_*` | Accident cases, SAS statements (incl. encrypted NRIC), costs, events, attachments | Until case closure + 7 years | Archive with the closed case | Case closure (`cleared_at`) + 7 years, then purge statements, NRIC ciphertexts and attachments |

---

## 4. Data Deletion Procedures (Right to Erasure)

### Employee Data Deletion

When an employee leaves or requests data deletion:

1. **Deactivate** the user account (`UPDATE users SET status = 'inactive' WHERE id = @userId`)
2. **Wait** 90-day retention period (legal/operational hold)
3. **Anonymize** audit trail entries:
   ```sql
   UPDATE fc_audit_log
   SET user_email = 'deleted-user@redacted',
       user_name = 'Deleted User'
   WHERE user_id = @userId;
   ```
4. **Remove** PII from the users table:
   ```sql
   UPDATE users
   SET email = CONCAT('deleted-', id, '@redacted.local'),
       full_name = 'Deleted User',
       phone = NULL,
       password_hash = 'REDACTED'
   WHERE id = @userId;
   ```
5. **Log** the deletion action in the audit trail
6. **Verify** no orphaned references remain

### Customer Data Deletion

When a customer requests erasure:

1. **Verify** no active agreements exist
2. **Anonymize** customer records:
   ```sql
   UPDATE fc_customers
   SET customer_name = CONCAT('Redacted-', customer_code),
       address = NULL,
       phone = NULL,
       company_phone = NULL,
       email = NULL
   WHERE customer_code = @code;
   ```
3. **Anonymize** breakdown case customer fields:
   ```sql
   UPDATE breakdown_cases
   SET customer_name = NULL,
       customer_phone = NULL
   WHERE customer_name = @customerName;
   ```
4. **Log** the deletion action
5. **Notify** the requesting party within 30 days (PDPA requirement)

---

## 5. PDPA Compliance Checklist

The Personal Data Protection Act (PDPA) of Singapore governs how FleetOps handles personal data.

### Obligations

| PDPA Obligation | FleetOps Implementation | Status |
|----------------|------------------------|--------|
| **Consent** | User accounts created by administrators with employee knowledge; customer data collected as part of rental agreements | Implemented via onboarding process |
| **Purpose Limitation** | Data used only for fleet operations, dispatch, and maintenance management | Enforced by application scope |
| **Notification** | Users informed of data collection at account creation | Privacy notice in employee handbook |
| **Access** | Users can view their own profile via `GET /api/auth/me` | Implemented |
| **Correction** | Administrators can update user records via Settings > Users | Implemented |
| **Accuracy** | Fabric sync keeps vehicle data current; manual overrides tracked with audit trail | Implemented |
| **Protection** | Passwords hashed with bcrypt (cost 12), JWT for session management, rate limiting on auth endpoints | Implemented |
| **Retention** | Retention matrix defined (section 3), deletion procedures documented (section 4) | Documented, automation pending |
| **Transfer** | No cross-border data transfer — all data stays on Singapore-hosted SQL Server | Compliant |
| **Openness** | This document serves as the data governance policy | Published |

### Annual Review

- [ ] Review PII inventory for new tables/columns added in the past year
- [ ] Verify retention schedules are being followed (check oldest records)
- [ ] Confirm no unauthorized data transfers have occurred
- [ ] Update this document with any new data flows
- [ ] Conduct privacy impact assessment for any new modules

---

## 6. Data Flow Diagram

```
                                    ┌─────────────────┐
                                    │   Maximo (IBM)   │
                                    │  (GBMXDB01V)     │
                                    └────────┬────────┘
                                             │ Mirror
                                    ┌────────▼────────┐
                                    │ Microsoft Fabric │
                                    │  SQL Analytics   │
                                    └────────┬────────┘
                                             │ Fabric Sync
                                             │ (POST /api/fabric/sync)
                                             │
    ┌──────────┐    HTTPS/WSS     ┌──────────▼──────────┐
    │  Browser  │◄───────────────►│  FleetOps Next.js   │
    │  Client   │                 │  App (Port 3000)    │
    └──────────┘                  │                     │
         ▲                        │  API Routes         │
         │ Socket.IO              │  src/app/api/*      │
         │                        └──────┬──────────────┘
    ┌────▼─────┐                         │
    │ Socket.IO│◄────────────────────────┘
    │  Server  │                         │
    │ (Port 3001)                        │
    └──────────┘                ┌────────▼────────────────┐
                                │     SQL Server          │
                                │  GBITR01V.goldbell.     │
                                │  com.sg                 │
                                │                         │
                                │  ┌──────────────────┐   │
                                │  │ FleetOps DB      │   │
                                │  │ (Prisma tables + │   │
                                │  │  raw MSSQL views) │   │
                                │  └──────────────────┘   │
                                │                         │
                                │  ┌──────────────────┐   │
                                │  │ GBCR_Platform DB │   │
                                │  │ (Shared users)   │   │
                                │  └──────────────────┘   │
                                └─────────────────────────┘

    Data Classification by Flow:
    ───────────────────────────
    Browser ↔ App:    Confidential (over HTTPS)
    App ↔ SQL Server: Confidential (encrypted: false, within private network)
    App ↔ Fabric:     Internal (read-only vehicle master data)
    App ↔ Socket.IO:  Internal (real-time event payloads)
    Storage/:         Confidential (inspection photos, uploaded documents)
```

**Costing Portal feed:** customer contact data (name, address, phone, email, salesman) and vehicle availability leave FleetOps for the GBCR Costing Portal over the internal network via `GET /api/integrations/costing-feed`. Read-only, protected by a shared integration key (`COSTING_FEED_SECRET`, 32+ characters; staff sessions do not open it), rate limited, never cached, and pulled hourly. The payload is never logged.

---

## 7. Access Control Matrix

### Database-Level Access

| Account | Database | Access Level | Purpose |
|---------|----------|-------------|---------|
| `WriteUser` | FleetOps, GBCR_Platform | Read + Write | Auth routes, user mutations, all write operations |
| `ReadUser` | FleetOps, GBCR_Platform | Read Only | Operational dashboards, fleet listing, analytics, reporting |
| `DBA Admin` | All | Full (sysadmin) | Backup, restore, schema changes, maintenance |

### Application-Level Access (Roles)

| Role | Fleet Read | Fleet Edit | Jobs | Breakdowns | Workshop | Inspections | Settings | Audit |
|------|-----------|-----------|------|------------|----------|-------------|----------|-------|
| `super_admin` | Full | Full | Full | Full | Full | Full | Full | Full |
| `branch_manager` | Full | Full | Full | Full | Full | Full | Limited | Full |
| `customer_service` | Full | Limited | Full | Full | Read | Read | None | Read |
| `rental_officer` | Full | Limited | Full | Read | Read | Full | None | Read |
| `inspector` | Full | None | Read | Read | Read | Full | None | None |
| `driver` | Limited | None | Own jobs | Read | None | Own | None | None |
| `finance` | Full | None | Read | Read | Read (quotations) | None | None | Read |
| `recovery_team` | Full | None | Own jobs | Full | None | None | None | None |
| `traffic_controller` | Full | Limited | Full | Full | Read | Read | None | Read |
| `workshop_staff` | Read | None | Read | Read | Full | None | None | None |
| `wash_vendor` | Limited | None | Own jobs | None | None | None | None | None |
| `cce` | Own fleet | Own fleet | Read | Own fleet | Read | Read | None | Read |

### Field-Level Permissions

Fleet listing fields are controlled by `src/app/api/settings/field-permissions/route.ts`. Administrators can configure which roles may edit specific columns (e.g., only `cce` and `branch_manager` can edit the `cce_customer` field).

---

## 8. Audit Requirements

### What Is Logged

| Event Type | Where Logged | Fields Captured |
|-----------|-------------|----------------|
| Login attempt (success/failure) | Application logs (structured logger) | email (hashed), IP, timestamp, success/failure |
| Fleet listing field edit | `fc_audit_log` | user_id, user_email, user_name, field_name, old_value, new_value, record_id |
| Vehicle status change | `vehicle_events` | vehicle_id, actor_user_id, event_type, event_summary, event_payload |
| Job creation/update | `vehicle_events` | vehicle_id, job_id, actor_user_id, event_type |
| Breakdown reported/updated | `vehicle_events` | vehicle_id, actor_user_id, event_type, severity, urgency |
| Workshop job lifecycle | `vehicle_events` | vehicle_id, actor_user_id, status transitions |
| User management changes | `fc_audit_log` | admin user_id, target user_id, changes made |
| Fabric sync execution | Application logs | sync timestamp, records upserted/failed, duration |
| File uploads | Application logs | user_id, file type, storage path (not file contents) |

### What Is NOT Logged

- Password values (only hashes are stored; never logged)
- JWT token values
- Request/response bodies in full (only specific fields per the table above)
- Database credentials or environment variable values

### Audit Log Retention

- `fc_audit_log`: 36 months active, 60 months total (see retention matrix)
- `vehicle_events`: 12 months active, archived after that
- Application structured logs: 90 days in log aggregator, 12 months in cold storage

### Audit Log Integrity

- Audit log entries are append-only — no UPDATE or DELETE operations are exposed via the API
- The `fc_audit_log` table should have a trigger or constraint preventing row deletion in production
- Quarterly: verify audit log row count is monotonically increasing
