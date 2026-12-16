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

function hasTouchFloor(node: Tag, classes: Map<string, string>) {
  // Resolve local class constants including cn(BASE, ...) and template substitutions.
  const cls = attr(node, 'className').replace(/\b\w+\b/g, key => classes.get(key) ?? key);
  if (/(?:^|[\s'"`])(?:dashboard-button|dashboard-control|dashboard-touch|touch-hit)(?=$|[\s'"`])/.test(cls)) return true;
  if (attr(node, 'role') === '"option"') return true;
  if (ts.findAncestor(node, n => ts.isJsxElement(n) && !!attr(n.openingElement, 'data-toolbar'))) return true;
  // Base and phone utilities only. A desktop override cannot satisfy the phone floor.
  return [...cls.matchAll(/(?:^|[\s'"`])(?:dashboard:|max-md:)?(?:min-h|h|size)-(?:([\d.]+)|\[([\d.]+)(px|rem)\])(?=$|[\s'"`])/g)]
    .some(([, units, value, unit]) => units ? Number(units) >= 11 : Number(value) * (unit === 'rem' ? 16 : 1) >= 44);
}

export function controlIssues(file: string, source: string) {
  const locked: string[] = [], fade: string[] = [], touch: string[] = [];
  if (/<(?:input|textarea|select|button|a)\b|\bopacity\b/.test(source)) {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const classes = new Map<string, string>();
    const at = (node: ts.Node) => file + ':' + (tree.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    function visit(node: ts.Node) {
      if (ts.isVariableDeclaration(node) && node.initializer && ts.isIdentifier(node.name)) {
        const value = node.initializer;
        if (ts.isStringLiteralLike(value) || ts.isTemplateExpression(value)
          || (ts.isCallExpression(value) && value.expression.getText() === 'cn')) {
          classes.set(node.name.text, value.getText());
        }
      }
      if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
        if (lockedIncorrectly(node)) locked.push(at(node));
        if (['button', 'a'].includes(node.tagName.getText()) && !hasTouchFloor(node, classes)) touch.push(at(node));
      }
      if (conditionalFade(node)) fade.push(at(node));
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  return { locked, fade, touch };
}
