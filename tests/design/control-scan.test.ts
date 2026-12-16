import { beforeAll, expect, it } from 'vitest';
import { controlIssues } from './control-scan';
import { fadedUtility, scopeLines } from './scan';
import { touchAllow } from './touch-allow';

const sample = (source: string) => controlIssues('fixture.tsx', source);
const issues: ReturnType<typeof controlIssues>[] = [];
beforeAll(() => {
  for (const [file, lines] of scopeLines('dashboard')) {
    if (/\.tsx?$/.test(file)) issues.push(controlIssues(file, lines.join('\n')));
  }
}, 30_000);

it('requires the lock to cover the native control condition', () => {
  for (const prop of ['', 'locked={false}', 'locked={other}', 'locked={busy && other}']) {
    expect(sample(`<FieldShell ${prop}><select disabled={busy} /></FieldShell>`).locked).toHaveLength(1);
  }
  expect(sample('<FieldShell locked={busy || readOnly}><input disabled={busy} readOnly={readOnly} /></FieldShell>').locked).toEqual([]);
  expect(sample('function Field() { const disabled = !value; return <FieldShell locked={disabled}><select disabled={disabled}/></FieldShell>; }').locked).toEqual([]);
  expect(sample('<FieldShell locked><textarea readOnly /></FieldShell>').locked).toEqual([]);
});

it('wraps locked native controls in a correctly wired FieldShell', () => {
  expect(issues.flatMap(i => i.locked)).toEqual([]);
});

it('detects disabled branches without confusing enabled-only fades', () => {
  for (const value of ['0', '5', '30', '70', '99', '[.5]', '[0.7]', '[95%]']) expect('opacity-' + value).toMatch(fadedUtility);
  for (const value of ['100', '[1]', '[100%]']) expect('opacity-' + value).not.toMatch(fadedUtility);
  for (const flag of ['disabled', 'empty', 'busy', 'loading', 'removing', 'saving', 'submitting', 'mutation.isPending', 'locked', 'readOnly']) {
    expect(sample(`${flag}\n ? 'opacity-50' : ''`).fade).toHaveLength(1);
    expect(sample(`<button style={{ opacity: ${flag} ? .5 : 1 }} />`).fade).toHaveLength(1);
  }
  expect(sample('const opacity = saving ? 0.5 : 1; <button style={{ opacity }} />').fade).toHaveLength(1);
  expect(sample("!disabled && 'opacity-80'").fade).toEqual([]);
  expect(sample("disabled ? 'bg-muted' : 'opacity-50'").fade).toEqual([]);
});

it('keeps disabled and pending controls at full opacity', () => {
  expect(issues.flatMap(i => i.fade)).toEqual([]);
});

it('lists plain buttons and anchors lacking a kit or phone size', () => {
  expect(sample('<><a className="md:h-12" /><button className="h-6 w-11" /><a className="min-h-[44px]" /></>').touch).toHaveLength(2);
  const hits = issues.flatMap(i => i.touch);
  expect(hits.filter(hit => !touchAllow[hit])).toEqual([]);
  expect(Object.keys(touchAllow).filter(hit => !hits.includes(hit))).toEqual([]);
});
