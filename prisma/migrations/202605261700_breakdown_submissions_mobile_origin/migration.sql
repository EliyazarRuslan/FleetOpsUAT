-- Allow fc_breakdown_submissions rows that originate from the mobile app
-- (no runner-link token). Mirrors 202605261600_runner_submissions_mobile_origin
-- for the SRT (breakdown) claim flow: adds mobile_user_id linkage + source
-- discriminator and relaxes the NOT NULL on token.

-- 1. Drop FK to fc_runner_tokens so token can be NULL.
IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_bs_token')
BEGIN
    ALTER TABLE fc_breakdown_submissions DROP CONSTRAINT fk_bs_token;
END;

-- 2. Relax token to NULL.
DECLARE @null_ok INT = (
    SELECT is_nullable FROM sys.columns
    WHERE object_id = OBJECT_ID('fc_breakdown_submissions') AND name = 'token'
);
IF @null_ok = 0
BEGIN
    ALTER TABLE fc_breakdown_submissions ALTER COLUMN token VARCHAR(64) NULL;
END;

-- 3. mobile_user_id (FK to mobile_users.id, NVARCHAR(100)).
IF COL_LENGTH('fc_breakdown_submissions', 'mobile_user_id') IS NULL
BEGIN
    ALTER TABLE fc_breakdown_submissions ADD mobile_user_id NVARCHAR(100) NULL;
END;

-- 4. source discriminator (LINK vs MOBILE).
IF COL_LENGTH('fc_breakdown_submissions', 'source') IS NULL
BEGIN
    ALTER TABLE fc_breakdown_submissions
        ADD source VARCHAR(20) NOT NULL CONSTRAINT df_bs_source DEFAULT 'LINK';
END;

-- 5. Re-attach optional FK on token so link-origin rows stay referential.
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'fk_bs_token_nullable')
BEGIN
    ALTER TABLE fc_breakdown_submissions
        ADD CONSTRAINT fk_bs_token_nullable FOREIGN KEY (token)
        REFERENCES fc_runner_tokens(token);
END;
