import { describe, expect, it } from 'vitest';
import { GLOSSARY_EXTRA, allTerms, termLetter } from './glossary';
import type { GuideModule } from './types';

const mod = (terms: GuideModule['terms']): GuideModule => ({
  slug: 'demo', href: '/demo', title: 'Demo', group: 'today', purpose: '', whoUsesIt: '', tour: [], recipes: [], terms, watchOut: [],
});

describe('allTerms', () => {
  it('merges module terms with the general list, A–Z', () => {
    const terms = allTerms([mod([{ term: 'Aardvark lane', meaning: 'x' }, { term: 'zebra crossing', meaning: 'y' }])]);
    expect(terms).toHaveLength(GLOSSARY_EXTRA.length + 2);
    expect(terms[0].term).toBe('Aardvark lane');
    expect(terms.at(-1)?.term).toBe('zebra crossing');
  });

  it('dedupes by lower-case term, keeping the general meaning', () => {
    const terms = allTerms([mod([{ term: 'rtr', meaning: 'module meaning' }]), mod([{ term: ' RTR ', meaning: 'again' }])]);
    const rtr = terms.filter((t) => t.term.trim().toLowerCase() === 'rtr');
    expect(rtr).toHaveLength(1);
    expect(rtr[0].meaning).toMatch(/Ready to Return/);
  });

  it('handles no modules and blank terms', () => {
    expect(allTerms([])).toHaveLength(GLOSSARY_EXTRA.length);
    expect(allTerms([mod([{ term: '  ', meaning: 'blank' }])])).toHaveLength(GLOSSARY_EXTRA.length);
  });
});

describe('termLetter', () => {
  it('files letters under A–Z and everything else under #', () => {
    expect(termLetter('slot')).toBe('S');
    expect(termLetter('0930 slot')).toBe('#');
    expect(termLetter('')).toBe('#');
  });
});
