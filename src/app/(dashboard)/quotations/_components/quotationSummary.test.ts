import { expect, it } from 'vitest';
import { quotationSummary } from './quotationSummary';
it('counts legacy and current status spellings without changing action eligibility', () => {
  expect(quotationSummary([{status:'APPROVED',total_amount:20},{status:'PENDING',total_amount:10},{status:'draft',total_amount:5},{status:'sent',total_amount:3}])).toEqual({total:4,pending:3,approved:1,totalValue:38});
});
