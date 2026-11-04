'use client';

import { createElement, type ComponentPropsWithRef, type CSSProperties } from 'react';
import { useCspStyle } from './CspStyleProvider';

type Tag = 'article' | 'b' | 'button' | 'dialog' | 'div' | 'h1' | 'h2' | 'h3' | 'header' | 'img' | 'li' | 'p' | 'section' | 'span' | 'svg' | 'table' | 'td' | 'th' | 'tr' | 'ul';

/** One native element, with dynamic styles in a nonced stylesheet rather than an attribute. */
function styledElement<T extends Tag>(tag: T) {
  function StyledElement({ style, className, ...props }: ComponentPropsWithRef<T> & { style?: CSSProperties; className?: string }) {
    const styleClass = useCspStyle(style);
    return createElement(tag, {
      ...props,
      className: [className, styleClass].filter(Boolean).join(' ') || undefined,
    });
  }
  return StyledElement;
}

// Named exports work across React Server Component boundaries. The object is
// a convenience only for client components, including image/chart adapters.
export const CspArticle = styledElement('article');
export const CspB = styledElement('b');
export const CspButton = styledElement('button');
export const CspDialog = styledElement('dialog');
export const CspDiv = styledElement('div');
export const CspH1 = styledElement('h1');
export const CspH2 = styledElement('h2');
export const CspH3 = styledElement('h3');
export const CspHeader = styledElement('header');
export const CspImg = styledElement('img');
export const CspLi = styledElement('li');
export const CspP = styledElement('p');
export const CspSection = styledElement('section');
export const CspSpan = styledElement('span');
export const CspSvg = styledElement('svg');
export const CspTable = styledElement('table');
export const CspTd = styledElement('td');
export const CspTh = styledElement('th');
export const CspTr = styledElement('tr');
export const CspUl = styledElement('ul');

export const Csp = {
  article: CspArticle, b: CspB, button: CspButton, dialog: CspDialog, div: CspDiv,
  h1: CspH1, h2: CspH2, h3: CspH3, header: CspHeader, img: CspImg, li: CspLi,
  p: CspP, section: CspSection, span: CspSpan, svg: CspSvg, table: CspTable,
  td: CspTd, th: CspTh, tr: CspTr, ul: CspUl,
};
