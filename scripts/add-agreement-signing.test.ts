import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { AGREEMENT_SIGNING_DDL } from '../src/server/agreementSigning/schema';

it('prints the filtered index settings as separate SQLCMD batches before the guarded DDL', () => {
  const output = execFileSync(process.execPath, [
    '--import', 'tsx', 'scripts/add-agreement-signing.ts', '--print-tsql',
  ], { encoding: 'utf8' });

  expect(output.trimEnd().split('\n')).toEqual([
    '-- Run in SSMS with SQLCMD mode ON (Query > SQLCMD Mode)',
    ':on error exit',
    'SET ANSI_NULLS ON;',
    'GO',
    'SET QUOTED_IDENTIFIER ON;',
    'GO',
    ...AGREEMENT_SIGNING_DDL.flatMap(statement => [...statement.split('\n'), 'GO']),
  ]);
});
