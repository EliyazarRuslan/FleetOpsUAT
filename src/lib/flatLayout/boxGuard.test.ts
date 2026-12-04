import { describe, expect, it } from 'vitest';
import { findBoxClasses } from './boxGuard';

describe('findBoxClasses', () => {
  it('flags card classes', () => expect(findBoxClasses('<div className="card p-4">')).toHaveLength(1));
  it('flags rounded + border', () => expect(findBoxClasses('<div className="rounded-lg border p-2">')).toHaveLength(1));
  it('ignores plain rules', () => expect(findBoxClasses('<div className="border-b px-4">')).toHaveLength(0));
  it('honours flat-allow on the same line', () => {
    expect(findBoxClasses('<input className="rounded-md border" /> {/* flat-allow: input */}')).toHaveLength(0);
  });
  it('honours flat-allow on the preceding line', () => {
    expect(findBoxClasses('{/* flat-allow: input */}\n<input className="rounded-md border" />')).toHaveLength(0);
  });
  it('flags card shadow', () => expect(findBoxClasses('<div className="shadow-[var(--shadow-card)]">')).toHaveLength(1));
  it.each(['"hover:shadow-md"', '"shadow-md/20"', '"md:shadow-sm"', '"focus:shadow-lg"'])('flags variant/opacity shadow %s', (src) => {
    expect(findBoxClasses(src)).toHaveLength(1);
  });
  it.each(['"!shadow-md"', '"[&>div]:shadow-md"', '"data-[state=open]:shadow-sm"', '"group-hover/x:shadow-md"', '"hover:!shadow-lg"', '"shadow-md!"', '"hover:shadow-md!"'])('flags widened variant prefix %s', (src) => {
    expect(findBoxClasses(src)).toHaveLength(1);
  });
  it.each(['"shadow-none"', '"hover:shadow-none"', '"!shadow-none"', '"[&>div]:shadow-none"', '"data-[state=open]:shadow-none"'])('does not flag %s', (src) => {
    expect(findBoxClasses(src)).toHaveLength(0);
  });
  it('does not flag the word "rate card" in prose', () => {
    expect(findBoxClasses("const t = `Above the rate card (${x})`;")).toHaveLength(0);
    expect(findBoxClasses("return { text: 'No rate card price' };")).toHaveLength(0);
    expect(findBoxClasses('<p>Rate card changed</p>')).toHaveLength(0);
  });
  it('flags card inside cn()/clsx()', () => {
    expect(findBoxClasses("<div className={cn('card', x)}>")).toHaveLength(1);
    expect(findBoxClasses("<div className={clsx(a, 'card')}>")).toHaveLength(1);
  });
  it('flags a borderless rounded tinted box', () => {
    expect(findBoxClasses('<p className="rounded-lg bg-[var(--status-warning-bg)] px-4">')).toHaveLength(1);
    expect(findBoxClasses('<p className="bg-amber-50 rounded-md p-2">')).toHaveLength(1);
  });
  it('does not flag a tinted pill or a square tinted band', () => {
    expect(findBoxClasses('<span className="rounded-full bg-[var(--status-warning-bg)] px-2">')).toHaveLength(0);
    expect(findBoxClasses('<div className="bg-[var(--status-warning-bg)] p-3">')).toHaveLength(0);
  });
  it('flags cc-card', () => expect(findBoxClasses('<div className="cc-card">')).toHaveLength(1));
  it('skips line comments', () => expect(findBoxClasses('// a rounded-lg border card')).toHaveLength(0));
  it('skips block comment lines', () => expect(findBoxClasses('/* the cc-card shell */')).toHaveLength(0));
  it('skips JSX comment lines', () => expect(findBoxClasses('{/* a card shell */}')).toHaveLength(0));
  it('skips JSDoc continuation lines', () => {
    expect(findBoxClasses('/**\n * The fields a board card shows.\n */')).toHaveLength(0);
  });
  it('still flags code that follows a comment-free line', () => {
    expect(findBoxClasses('// note\n<div className="card">')).toHaveLength(1);
  });
  it('does not flag cc-panel-head / cc-panel-title', () => {
    expect(findBoxClasses('<div className="cc-panel-head"><h2 className="cc-panel-title">')).toHaveLength(0);
  });
  it('strips a leading JSX comment and still checks the code after it', () => {
    expect(findBoxClasses('{/* note */} <div className="card">')).toHaveLength(1);
  });
  it('strips a leading block comment and still checks the code after it', () => {
    expect(findBoxClasses('/* note */ <div className="cc-card">')).toHaveLength(1);
  });
  it('ignores box words that sit only inside the stripped comment', () => {
    expect(findBoxClasses('{/* the card shell */} <div className="p-2">')).toHaveLength(0);
  });
  it('flags a real cc-panel class', () => {
    expect(findBoxClasses('<div className="cc-panel p-2">')).toHaveLength(1);
  });

  describe('widened patterns', () => {
    it.each([
      ['bare rounded + border', '<div className="rounded border p-2">'],
      ['rounded-sm + border', '<div className="border rounded-sm p-2">'],
      ['rounded-xs + border', '<div className="rounded-xs border">'],
      ['rounded-3xl + border', '<div className="rounded-3xl border">'],
      ['arbitrary radius + border', '<div className="rounded-[var(--radius-card)] border">'],
      ['bare shadow', '<div className="shadow p-2">'],
      ['shadow-xs', '<div className="shadow-xs">'],
      ['shadow-2xl', '<div className="shadow-2xl">'],
      ['ring-1 frame', '<div className="ring-1 ring-neutral-200">'],
    ])('flags %s', (_name, src) => expect(findBoxClasses(src)).toHaveLength(1));

    it.each([
      ['rounded-full + border (pill / avatar)', '<span className="rounded-full border px-2">'],
      ['a focus ring', '<button className="focus-visible:ring-1">'],
      ['shadow-none', '<div className="shadow-none">'],
      ['rounded on its own', '<span className="rounded-sm px-1">'],
      ['border on its own', '<div className="border p-2">'],
      ['rounded + border-none', '<input className="rounded border-none bg-transparent" />'],
      ['rounded + a colour var ending in -border', '<span className="rounded-sm text-[var(--color-warm-border)]">'],
      ['the word shadow in prose', '<p>The shadow falls here</p>'],
    ])('does not flag %s', (_name, src) => expect(findBoxClasses(src)).toEqual([]));

    it('reports a rounded + border pair once', () => {
      expect(findBoxClasses('<div className="rounded-lg border">')).toHaveLength(1);
    });

    it('flat-allow on a preceding line exempts only the very next line', () => {
      const src = '// flat-allow: input\n<input className="rounded-md border" />\n<div className="rounded-md border" />';
      expect(findBoxClasses(src)).toHaveLength(1);
    });
  });
});
