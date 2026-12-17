import { readFileSync } from 'node:fs';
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
  for (const flag of ['disabled', 'empty', 'busy', 'loading', 'uploading', 'deleting', 'processing', 'isUploading', 'removing', 'saving', 'submitting', 'mutation.isPending', 'locked', 'readOnly']) {
    expect(sample(`cn('a', { 'opacity-50': ${flag} })`).fade).toHaveLength(1);
    expect(sample(`${flag}\n ? 'opacity-50' : ''`).fade).toHaveLength(1);
    expect(sample(`<button style={{ opacity: ${flag} ? .5 : 1 }} />`).fade).toHaveLength(1);
  }
  expect(sample('const opacity = saving ? 0.5 : 1; <button style={{ opacity }} />').fade).toHaveLength(1);
  expect(sample("cn('a', { 'opacity-50': !saving, 'opacity-100': deleting })").fade).toEqual([]);
  expect(sample("!uploading && !deleting && <button className='opacity-0' />").fade).toEqual([]);
  expect(sample("!disabled && 'opacity-80'").fade).toEqual([]);
  expect(sample("disabled ? 'bg-muted' : 'opacity-50'").fade).toEqual([]);
});

it('keeps disabled and pending controls at full opacity', () => {
  expect(issues.flatMap(i => i.fade)).toEqual([]);
});

it.each([
  ['src/components/layout/topbar/TopBar.tsx', 'lg:inline-flex', 'size-9'],
  ['src/components/inspection/PhotoCapture.tsx', 'top-1 right-1', 'size-7'],
  ['src/app/(dashboard)/limousine/_components/RepeatJobsTab.tsx', 'size-5', 'rounded-full'],
])('preserves the compact target in %s', (file, marker, size) => {
  const buttons = readFileSync(file, 'utf8').match(/<button\b[\s\S]*?<\/button>/g) ?? [];
  const target = buttons.find(button => button.includes(marker) && button.includes(size));
  expect(target).toContain('touch-hit');
  expect(target).not.toContain('dashboard-touch');
});

it('checks both dimensions on every branch and resolves constants in their own scope', () => {
  for (const source of [
    '<button className="h-11 w-4" />',
    '<button className="h-full w-full" />',
    '<button className="size-11 w-6" />',
    '<button className={compact ? "h-7" : "h-11"} />',
    '<button className={cn("h-11", compact ? "w-5" : "w-11")} />',
    'const cls = small ? "size-6" : "dashboard-touch"; <button className={cls} />',
    'function A(){ const cls = "dashboard-touch"; } const B = ({ cls }) => <button className={cls} />',
    'const cls = "touch-hit"; function A(cls: string){ return <button className={cls} /> }',
  ]) expect(sample(source).touch, source).toHaveLength(1);
  expect(sample('const cls = "h-11"; <button className={cn(cls, wide ? "w-11" : "w-full")} />').touch).toEqual([]);
});

it('lists plain buttons and anchors lacking a kit or phone size', () => {
  expect(sample('<><a className="md:h-12" /><button className="h-6 w-11" /><a className="min-h-[44px]" /></>').touch).toHaveLength(3);
  expect(sample('<button className="interactive size-6" />').touch).toHaveLength(1);
  expect(sample('<button className="md:touch-hit no-dashboard-touch" />').touch).toHaveLength(1);
  expect(sample('<button className="touch-hit absolute size-6" />').touch).toEqual([]);
  const hits = issues.flatMap(i => i.touch);
  expect(hits.filter(hit => !touchAllow[hit])).toEqual([]);
  expect(Object.keys(touchAllow).filter(hit => !hits.includes(hit))).toEqual([]);
});
