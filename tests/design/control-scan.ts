import ts from 'typescript';
import { fadedUtility } from './scan';

type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

function attr(node: Tag, name: string) {
  const prop = node.attributes.properties.filter(ts.isJsxAttribute).find(a => a.name.getText() === name);
  if (!prop) return '';
  const init = prop.initializer;
  if (!init) return 'true';
  return ts.isJsxExpression(init) ? init.expression?.getText() ?? '' : init.getText();
}

function lockedIncorrectly(node: Tag) {
  if (!['input', 'textarea', 'select'].includes(node.tagName.getText())) return false;
  if (/^['"](checkbox|radio|file|hidden|button|submit|reset|range|color)['"]$/.test(attr(node, 'type'))) return false;
  const conditions = ['disabled', 'readOnly'].map(key => attr(node, key)).filter(c => c && c !== 'false');
  if (!conditions.length) return false;
  const shell = ts.findAncestor(node, n => ts.isJsxElement(n) && n.openingElement.tagName.getText() === 'FieldShell');
  if (!shell || !ts.isJsxElement(shell)) return true;
  let locked = attr(shell.openingElement, 'locked');
  if (conditions.every(condition => condition === locked)) return false;
  // Input names its combined rest.disabled || readOnly condition.
  const fn = ts.findAncestor(node, ts.isFunctionLike);
  if (fn && ts.isFunctionDeclaration(fn) && fn.body) {
    for (const statement of fn.body.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      const alias = statement.declarationList.declarations.find(d => d.name.getText() === locked);
      if (alias?.initializer) locked = alias.initializer.getText();
    }
  }
  return conditions.some(c => c !== locked && !locked.split(/\s*\|\|\s*/).includes(c));
}

const flag = /\b(?:is|has)?(?:disabled|busy|removing|empty|loading|uploading|deleting|processing|saving|submitting|pending|locked|readOnly)\b/i;

function hasPositiveFlag(condition: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(condition)) return hasPositiveFlag(condition.expression);
  if (ts.isPrefixUnaryExpression(condition) && condition.operator === ts.SyntaxKind.ExclamationToken) return false;
  if (ts.isBinaryExpression(condition) && (condition.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    || condition.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
    return hasPositiveFlag(condition.left) || hasPositiveFlag(condition.right);
  }
  return flag.test(condition.getText());
}

function conditionalFade(node: ts.Node) {
  if (ts.isPropertyAssignment(node) && fadedUtility.test(node.name.getText())) {
    return hasPositiveFlag(node.initializer);
  }
  const ternary = ts.isConditionalExpression(node);
  if (!ternary && !(ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)) return false;
  const condition = ternary ? node.condition : node.left;
  const negated = ts.isPrefixUnaryExpression(condition) && condition.operator === ts.SyntaxKind.ExclamationToken;
  if (ternary && negated ? !flag.test(condition.getText()) : !hasPositiveFlag(condition)) return false;
  const branch = ternary ? (negated ? node.whenFalse : node.whenTrue) : node.right;
  const text = branch.getText();
  if (fadedUtility.test(text) || /\bopacity\s*:\s*['"]?(?:0?\.\d+|0\b|\d{1,2}%)/.test(text)) return true;
  const parent = node.parent;
  return (ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent)) && parent.name.getText() === 'opacity'
    && /^['"]?(?:0?\.\d+|0|\d{1,2}%)['"]?$/.test(text);
}

type Classes = Map<string, string[]>;

// Keep only sizing classes so combining independent colour variants stays cheap.
function sizes(text: string) {
  return text.split(/\s+/).filter(c => /^(?:dashboard:|max-md:)?(?:dashboard-|touch-hit|(?:min-)?[hw]-|size-)/.test(c)).join(' ');
}

function combine(parts: string[][]): string[] {
  return parts.reduce((all, next) =>
    [...new Set(all.flatMap(a => next.map(b => (a + ' ' + b).trim())))], ['']);
}

function branches(node: ts.Node | undefined, classes: Classes): string[] {
  if (!node) return [''];
  if (ts.isStringLiteralLike(node)) return [sizes(node.text)];
  if (ts.isIdentifier(node)) return classes.get(node.text) ?? [''];
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isJsxExpression(node)) {
    return branches(node.expression, classes);
  }
  if (ts.isConditionalExpression(node)) {
    return [...new Set([...branches(node.whenTrue, classes), ...branches(node.whenFalse, classes)])];
  }
  if (ts.isTemplateExpression(node)) {
    return combine([[sizes(node.head.text)], ...node.templateSpans.flatMap(span =>
      [branches(span.expression, classes), [sizes(span.literal.text)]])]);
  }
  if (ts.isCallExpression(node) && node.expression.getText() === 'cn') {
    return combine(node.arguments.map(arg => branches(arg, classes)));
  }
  if (ts.isBinaryExpression(node)) {
    if (node.operatorToken.kind === ts.SyntaxKind.PlusToken) return combine([branches(node.left, classes), branches(node.right, classes)]);
    if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return ['', ...branches(node.right, classes)];
  }
  return [''];
}

function meetsFloor(cls: string, button: boolean, option: boolean) {
  if (/(?:^|\s)(?:dashboard-touch|touch-hit)(?:$|\s)/.test(cls)) return true;
  if (/(?:^|\s)dashboard-button\b/.test(cls) || (button && /(?:^|\s)dashboard-control\b/.test(cls))) return true;
  let height = option || /(?:^|\s)dashboard-control\b/.test(cls);
  let width = false, narrow = false, minWidth = false;
  for (const token of cls.split(' ')) {
    const match = /^(?:dashboard:|max-md:)?(min-h|min-w|h|w|size)-(?:([\d.]+)|\[([\d.]+)(px|rem)\]|(full))!?$/.exec(token);
    if (!match) continue;
    const [, axis, units, value, unit, full] = match;
    // A percentage height inherits the row's height, which may be compact.
    if (full && axis !== 'w') continue;
    const large = !!full || (units ? Number(units) >= 11 : Number(value) * (unit === 'rem' ? 16 : 1) >= 44);
    if (axis === 'size' || axis.endsWith('h')) height ||= large;
    if (axis === 'min-w') minWidth ||= large;
    if (axis === 'size' || axis === 'w') {
      width ||= large;
      narrow ||= !large;
    }
  }
  return height && (minWidth || (width && !narrow));
}

function hasTouchFloor(node: Tag, classes: Classes) {
  const prop = node.attributes.properties.filter(ts.isJsxAttribute).find(a => a.name.getText() === 'className');
  const toolbar = ts.findAncestor(node, n => ts.isJsxElement(n) && !!attr(n.openingElement, 'data-toolbar'));
  // Toolbar descendants and kit buttons have both CSS minima in globals.css.
  if (toolbar) return true;
  return branches(prop?.initializer, classes).every(cls => meetsFloor(cls, node.tagName.getText() === 'button', attr(node, 'role') === '"option"'));
}

function shadow(name: ts.BindingName, classes: Classes) {
  if (ts.isIdentifier(name)) classes.delete(name.text);
  else for (const child of name.elements) if (ts.isBindingElement(child)) shadow(child.name, classes);
}

export function controlIssues(file: string, source: string) {
  const locked: string[] = [], fade: string[] = [], touch: string[] = [];
  if (/<(?:input|textarea|select|button|a)\b|\bopacity\b/.test(source)) {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const at = (node: ts.Node) => file + ':' + (tree.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    function visit(node: ts.Node, outer: Classes) {
      const classes = ts.isBlock(node) || ts.isFunctionLike(node) ? new Map(outer) : outer;
      if (ts.isFunctionLike(node)) for (const param of node.parameters) shadow(param.name, classes);
      if (ts.isVariableDeclaration(node)) {
        if (ts.isIdentifier(node.name)) classes.set(node.name.text, branches(node.initializer, classes));
        else shadow(node.name, classes);
      }
      if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
        if (lockedIncorrectly(node)) locked.push(at(node));
        if (['button', 'a'].includes(node.tagName.getText()) && !hasTouchFloor(node, classes)) touch.push(at(node));
      }
      if (conditionalFade(node)) fade.push(at(node));
      ts.forEachChild(node, child => visit(child, classes));
    }
    visit(tree, new Map());
  }
  return { locked, fade, touch };
}
