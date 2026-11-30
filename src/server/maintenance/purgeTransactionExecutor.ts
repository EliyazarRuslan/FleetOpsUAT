import sql from 'mssql';
import type { PurgeExecutor } from './detailingPurge';

/**
 * The purge's connection, bound to one transaction. `batch` goes out as a
 * plain SQL batch (tedious execSqlBatch) so the #id tables it creates live for
 * the whole session; `query` goes through sp_executesql (mssql does that for
 * every `request.query()`), which still sees those session tables.
 */
export function transactionExecutor(tx: sql.Transaction): PurgeExecutor {
  return {
    query: async (text, params) => {
      const request = new sql.Request(tx);
      if (params?.before) request.input('before', sql.NVarChar(10), params.before);
      return request.query(text);
    },
    batch: async (text) => new sql.Request(tx).batch(text),
  };
}
