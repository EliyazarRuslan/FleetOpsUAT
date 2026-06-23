/**
 * Idempotent migration: create fc_lta_inspection_documents.
 *
 * Stores document metadata for files attached to an LTA inspection (inspection
 * certificate, road-tax doc, test-drive sheet, etc). Files live on disk under
 * the file-storage root; this table holds the pointer + metadata only.
 *
 * Run: tsx -r dotenv/config scripts/create-lta-documents-table.ts
 */
import sql from 'mssql';

function parseUrl(url: string): sql.config {
  const m = url.match(/^sqlserver:\/\/([^:]+):(\d+);(.+)$/);
  if (!m) throw new Error('Bad DATABASE_URL');
  const [, server, portStr, paramStr] = m;
  const params = Object.fromEntries(
    paramStr.split(';').filter(Boolean).map((kv) => {
      const i = kv.indexOf('=');
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  return {
    server, port: Number(portStr), database: params.database,
    user: params.user, password: params.password,
    options: {
      encrypt: params.encrypt !== 'false',
      trustServerCertificate: params.trustServerCertificate === 'true',
      enableArithAbort: true,
    },
    requestTimeout: 120_000,
  } satisfies sql.config;
}

async function run() {
  const pool = await sql.connect(parseUrl(process.env.DATABASE_URL!));

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'fc_lta_inspection_documents')
    BEGIN
      CREATE TABLE fc_lta_inspection_documents (
        id                  NVARCHAR(100) NOT NULL PRIMARY KEY,
        lta_inspection_id   NVARCHAR(100) NOT NULL,
        doc_type            NVARCHAR(50)  NOT NULL DEFAULT 'OTHER',
        filename            NVARCHAR(400) NOT NULL,   -- storage sub-path
        original_name       NVARCHAR(400) NOT NULL,
        mime_type           NVARCHAR(100) NOT NULL,
        size_bytes          INT           NOT NULL,
        uploaded_by_user_id INT           NULL,
        created_at          DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
      );
      CREATE INDEX idx_fc_lta_docs_inspection
        ON fc_lta_inspection_documents (lta_inspection_id);
    END
  `);

  console.log('fc_lta_inspection_documents ready.');
  await pool.close();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
