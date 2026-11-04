/**
 * Idempotent migration for Settings → AI Providers:
 *
 *   fc_ai_providers            — one row per provider connection + model. The
 *                                API key is stored only as AES-256-GCM
 *                                ciphertext (FLEETOPS_AI_SECRETS_KEY) plus a
 *                                4-character hint.
 *   fc_ai_provider_assignments — which provider serves each usage
 *                                (ops_assistant / insights_chat / general_chat). No row =
 *                                env fallback.
 *   fc_ai_settings_meta        — single-row config_version stamp the resolver
 *                                polls so every process sees admin changes.
 *
 * Every object is guarded, so re-running is a no-op. Timestamps use GETDATE()
 * (SGT wall time, matching the rest of fc_*).
 *
 * Usage CHECK upgrade: tables created before general_chat existed carry
 * CK_fc_ai_provider_assignments_usage with only ops_assistant / insights_chat,
 * so assigning the assistant's General tab fails there. The final block reads
 * sys.check_constraints and, only when the definition lacks general_chat,
 * drops and re-adds the constraint with all three usages in one transaction
 * (existing rows already satisfy it). If the table exists with no such
 * constraint it is added. Once widened, the block is a no-op on re-run.
 *
 * Needs sign-off before running (AGENTS.md "Migrations"). Run on UAT first:
 *   npx tsx scripts/add-ai-providers.ts
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import { getPool } from '../src/lib/db';

const DDL = `
IF OBJECT_ID(N'fc_ai_providers', N'U') IS NULL
BEGIN
  CREATE TABLE fc_ai_providers (
    id                    UNIQUEIDENTIFIER NOT NULL CONSTRAINT PK_fc_ai_providers PRIMARY KEY,
    name                  NVARCHAR(100)  NOT NULL CONSTRAINT UQ_fc_ai_providers_name UNIQUE,
    provider_type         NVARCHAR(30)   NOT NULL
      CONSTRAINT CK_fc_ai_providers_type CHECK (provider_type IN (N'openai', N'anthropic', N'openai_compatible')),
    endpoint              NVARCHAR(400)  NOT NULL,
    model_id              NVARCHAR(200)  NOT NULL,
    display_alias         NVARCHAR(100)  NULL,
    key_ciphertext        NVARCHAR(1200) NOT NULL,
    key_hint              NVARCHAR(16)   NOT NULL,
    key_kid               NVARCHAR(16)   NOT NULL,
    supports_tools        BIT            NOT NULL CONSTRAINT DF_fc_ai_providers_tools DEFAULT (0),
    supports_streaming    BIT            NOT NULL CONSTRAINT DF_fc_ai_providers_stream DEFAULT (0),
    token_param           NVARCHAR(32)   NOT NULL CONSTRAINT DF_fc_ai_providers_tokparam DEFAULT (N'max_tokens')
      CONSTRAINT CK_fc_ai_providers_tokparam CHECK (token_param IN (N'max_tokens', N'max_completion_tokens')),
    tool_reasoning_effort NVARCHAR(16)   NULL
      CONSTRAINT CK_fc_ai_providers_effort CHECK (tool_reasoning_effort IN (N'none')),
    last_tested_at        DATETIME2(0)   NULL,
    last_test_ok          BIT            NULL,
    last_test_message     NVARCHAR(300)  NULL,
    last_test_latency_ms  INT            NULL,
    created_at            DATETIME2(0)   NOT NULL CONSTRAINT DF_fc_ai_providers_created DEFAULT (GETDATE()),
    created_by            NVARCHAR(200)  NULL,
    updated_at            DATETIME2(0)   NOT NULL CONSTRAINT DF_fc_ai_providers_updated DEFAULT (GETDATE()),
    updated_by            NVARCHAR(200)  NULL,
    row_ver               ROWVERSION     NOT NULL
  );
END;

IF OBJECT_ID(N'fc_ai_provider_assignments', N'U') IS NULL
BEGIN
  CREATE TABLE fc_ai_provider_assignments (
    usage       NVARCHAR(40) NOT NULL CONSTRAINT PK_fc_ai_provider_assignments PRIMARY KEY
      CONSTRAINT CK_fc_ai_provider_assignments_usage CHECK (usage IN (N'ops_assistant', N'insights_chat', N'general_chat')),
    provider_id UNIQUEIDENTIFIER NOT NULL
      CONSTRAINT FK_fc_ai_provider_assignments_provider REFERENCES fc_ai_providers (id), -- NO ACTION: blocks deleting an assigned provider
    updated_at  DATETIME2(0) NOT NULL CONSTRAINT DF_fc_ai_provider_assignments_updated DEFAULT (GETDATE()),
    updated_by  NVARCHAR(200) NULL
  );
END;

IF OBJECT_ID(N'fc_ai_settings_meta', N'U') IS NULL
BEGIN
  CREATE TABLE fc_ai_settings_meta (
    id             TINYINT NOT NULL CONSTRAINT PK_fc_ai_settings_meta PRIMARY KEY
                   CONSTRAINT CK_fc_ai_settings_meta_single CHECK (id = 1),
    config_version BIGINT  NOT NULL CONSTRAINT DF_fc_ai_settings_meta_ver DEFAULT (1),
    updated_at     DATETIME2(0) NOT NULL CONSTRAINT DF_fc_ai_settings_meta_upd DEFAULT (GETDATE())
  );
END;

IF NOT EXISTS (SELECT 1 FROM fc_ai_settings_meta WHERE id = 1)
  INSERT INTO fc_ai_settings_meta (id) VALUES (1);

-- Usage CHECK upgrade for tables created before general_chat (see header).
IF EXISTS (
  SELECT 1 FROM sys.check_constraints
  WHERE name = N'CK_fc_ai_provider_assignments_usage'
    AND parent_object_id = OBJECT_ID(N'fc_ai_provider_assignments')
    AND definition NOT LIKE N'%general[_]chat%'
)
BEGIN
  SET XACT_ABORT ON;
  BEGIN TRAN;
    ALTER TABLE fc_ai_provider_assignments DROP CONSTRAINT CK_fc_ai_provider_assignments_usage;
    ALTER TABLE fc_ai_provider_assignments WITH CHECK ADD CONSTRAINT CK_fc_ai_provider_assignments_usage
      CHECK (usage IN (N'ops_assistant', N'insights_chat', N'general_chat'));
  COMMIT;
END;

IF OBJECT_ID(N'fc_ai_provider_assignments', N'U') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE name = N'CK_fc_ai_provider_assignments_usage'
      AND parent_object_id = OBJECT_ID(N'fc_ai_provider_assignments')
  )
BEGIN
  ALTER TABLE fc_ai_provider_assignments WITH CHECK ADD CONSTRAINT CK_fc_ai_provider_assignments_usage
    CHECK (usage IN (N'ops_assistant', N'insights_chat', N'general_chat'));
END;
`;

async function main() {
  const pool = await getPool();
  await pool.request().batch(DDL);
  console.log('fc_ai_providers, fc_ai_provider_assignments (usage CHECK includes general_chat) and fc_ai_settings_meta ready.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
