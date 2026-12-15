import { expect, it } from 'vitest';
import { withStagedField } from './stagedJobField';

const job = { id: 'j', company: 'A', agreementNo: 'OLD', agreementStatus: 'ACTIVE', agreementSource: 'MAXIMO' };

it('lays an ordinary field over the job without touching the original', () => {
  expect(withStagedField(job, 'company', 'B')).toEqual({ ...job, company: 'B' });
  expect(job.company).toBe('A');
});

it('drops the old status when the agreement number is being changed or cleared', () => {
  expect(withStagedField(job, 'agreementNo', 'NEW')).toMatchObject({
    agreementNo: 'NEW', agreementStatus: null, agreementSource: 'MANUAL',
  });
  expect(withStagedField(job, 'agreementNo', '')).toMatchObject({ agreementNo: null, agreementStatus: null });
});
