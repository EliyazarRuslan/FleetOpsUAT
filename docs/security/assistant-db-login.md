# Proposal: a dedicated DB login for the assistant's `query_database` tool

> **Status: requires DBA + owner approval; not applied.** Nothing in this document has
> been run against any database, and the code change below is described, not implemented.

## Why

The Operations Assistant (`/api/chat`, `src/server/chatTools.ts`) can run model-written
`SELECT` statements through `query_database`. Today these run on the shared read pool
(`getReadPool()`, ReadUser), which can read every table, including credential tables.

The code-level defences are:

- a text check that blocks writes, `EXEC`, `SELECT … INTO`, `FOR JSON` / `FOR XML`, catalog/DMV
  and metadata functions, credential column names and `fc_ai_*` table names;
- a sensitive-table deny list (static names plus a cached `INFORMATION_SCHEMA` lookup of
  every table with a password/token/hash/secret/PIN-like column);
- a check that rejects non-ASCII and other ignorable characters anywhere in the SQL, and
  control characters inside bracketed or quoted identifiers;
- a result-side filter that drops credential columns and redacts sealed or bcrypt values.

These are defence in depth. Only a database principal that **cannot read** the secret
tables closes the gap structurally, including for views, synonyms and collation tricks
that nobody has thought of yet.

## Kill switch until this is applied (implemented)

`FLEETOPS_ASSISTANT_SQL_TOOL` controls the model-driven SQL tools
(`list_tables`, `describe_table`, `query_database`). It accepts `on` or `off`:

- **Unset or `on`:** current behaviour; the tools are offered to the model.
- **`off`:** the tools are removed from the tool list sent to the model. The system prompt
  stops describing them. Any call returns "disabled by administrator". The fixed fast-path
  tools (`get_detailing_jobs`, `get_open_breakdowns`, `get_fleet_summary`, `lookup_vehicle`)
  keep working.
- **Any other value:** treated as `off`, with a warning in the log.

**Recommendation:** set `FLEETOPS_ASSISTANT_SQL_TOOL=off` in production, on both PM2 processes
and IIS, until the dedicated login below is applied. Only then switch the tools back on. The
code-level guards stay in place whichever way the switch is set:

- statement and keyword checks, including catalog, DMV, metadata functions and
  `FOR JSON` / `FOR XML`;
- the sensitive-table deny list;
- the non-ASCII and identifier checks;
- the result filter.

## Tables with credential or secret columns (found in the codebase)

| Table | Sensitive columns | Source |
|-------|-------------------|--------|
| `users` | `password_hash`, `pin_hash` | `prisma/schema.prisma` (`User`), `scripts/migrate-user-columns.ts` |
| `mobile_users` | `password_hash` | `prisma/migrations/202604210930_add_mobile_tables` |
| `mobile_devices` | `fcm_token` (push token) | same migration |
| `fc_runner_tokens` | `token` (bearer link, PK), `pin_hash` | `prisma/migrations/202604221400_add_runner_tokens` |
| `fc_runner_token_events` | `token` | same migration |
| `fc_runner_submissions` | `token` | `prisma/migrations/202604230900_add_runner_claims` |
| `fc_breakdown_submissions` | `token` | `prisma/migrations/202604241600_breakdown_runner` |
| `fc_ai_providers` | `key_ciphertext`, `key_hint`, `key_kid` | `scripts/add-ai-providers.ts` |
| `fc_ai_provider_assignments` | (AI config) | `scripts/add-ai-providers.ts` |
| `fc_ai_settings_meta` | (AI config) | `scripts/add-ai-providers.ts` |

The three `fc_ai_*` tables are created by `scripts/add-ai-providers.ts`, which is part of the
production pre-deploy migrations for this release, so they will exist in production. Apply
the SQL below **after** that migration has run, and keep all three `fc_ai_*` `DENY` lines
(a `DENY` on a missing table fails). On any database where the migration has not run yet,
run the migration first rather than skipping those lines.

Before applying the SQL below, re-check this list against the live schema:

```sql
SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
WHERE COLUMN_NAME LIKE '%password%' OR COLUMN_NAME LIKE '%pass[_]hash%' OR COLUMN_NAME LIKE '%pin[_]hash%'
   OR COLUMN_NAME LIKE '%token%' OR COLUMN_NAME LIKE '%secret%' OR COLUMN_NAME LIKE '%ciphertext%'
   OR COLUMN_NAME LIKE '%api[_]key%' OR COLUMN_NAME LIKE '%otp%'
ORDER BY TABLE_NAME, COLUMN_NAME;
```

## Proposed SQL (DBA to run; adjust the database name and password policy)

```sql
-- Server level (master)
CREATE LOGIN FleetOpsAssistantReader
  WITH PASSWORD = '<generated, stored in the secret store>', CHECK_POLICY = ON, DEFAULT_DATABASE = [GBCR_Platform];

-- Database level
USE [GBCR_Platform];
CREATE USER FleetOpsAssistantReader FOR LOGIN FleetOpsAssistantReader WITH DEFAULT_SCHEMA = dbo;

-- Read everything in dbo by default ...
GRANT SELECT ON SCHEMA::dbo TO FleetOpsAssistantReader;

-- ... except credential/secret tables (DENY wins over the schema GRANT).
DENY SELECT ON dbo.fc_ai_providers            TO FleetOpsAssistantReader;
DENY SELECT ON dbo.fc_ai_provider_assignments TO FleetOpsAssistantReader;
DENY SELECT ON dbo.fc_ai_settings_meta        TO FleetOpsAssistantReader;
DENY SELECT ON dbo.users                      TO FleetOpsAssistantReader;
DENY SELECT ON dbo.mobile_users               TO FleetOpsAssistantReader;
DENY SELECT ON dbo.mobile_devices             TO FleetOpsAssistantReader;
DENY SELECT ON dbo.fc_runner_tokens           TO FleetOpsAssistantReader;
DENY SELECT ON dbo.fc_runner_token_events     TO FleetOpsAssistantReader;
DENY SELECT (token) ON dbo.fc_runner_submissions    TO FleetOpsAssistantReader;
DENY SELECT (token) ON dbo.fc_breakdown_submissions TO FleetOpsAssistantReader;

-- No writes, no EXEC, no metadata beyond what SELECT implies.
DENY INSERT, UPDATE, DELETE, EXECUTE, ALTER ON SCHEMA::dbo TO FleetOpsAssistantReader;
DENY VIEW DEFINITION ON SCHEMA::dbo TO FleetOpsAssistantReader;
```

Notes:

- The column-level `DENY` keeps the non-secret submission data queryable. With it, a
  `SELECT *` on those two tables fails, so the assistant must name its columns.
- `users` is denied outright. If staff-name lookups are needed, expose a view without the
  hash columns and `GRANT SELECT` on that view only.
- Any new table with a secret column must be added to this deny list in the same change
  that creates it.

## Code change needed (described, not implemented)

1. **Env vars** (both PM2 processes and IIS), mirroring the existing `PLATFORM_*` pool
   config in `src/lib/db.ts`:
   - `ASSISTANT_DB_SERVER`, `ASSISTANT_DB_NAME`, `ASSISTANT_DB_USER=FleetOpsAssistantReader`,
     `ASSISTANT_DB_PASSWORD`
   - optionally `ASSISTANT_DB_ENCRYPT` / `ASSISTANT_DB_TRUST_CERT`, matching the existing flags.
2. **`src/lib/db.ts`**: add `getAssistantReadPool()` using
   `buildConfig('ASSISTANT_DB')` and `connectPool('assistantPool', 'assistantPoolPromise', …)`.
   It must **fail closed**: if the vars are unset, throw instead of falling back to ReadUser,
   so `query_database` returns its generic "Tool query failed" error.
3. **`src/server/chatTools.ts`**: switch `listTables`, `describeTable` and `queryDatabase`
   (the model-driven tools) to `getAssistantReadPool()`. The fixed fast-path tools can stay
   on `getReadPool()`.
4. **Tests**: mock the new pool in `src/server/chatTools.test.ts`. Assert the three
   generic tools never call `getReadPool()`, and that a missing config fails closed.
5. Keep the existing text checks and the result filter; the login is an extra layer, not a
   replacement.
