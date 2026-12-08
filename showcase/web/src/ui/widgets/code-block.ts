import { h } from '../dom.js';
import { withScrollFade } from './scroll-fade.js';

/** Read-only code with a line-number gutter (CSS counters, so copying gives clean code). */
export function createCodeBlock(code: string, label: string): HTMLElement {
  const lines = code.replace(/\n$/, '').split('\n');
  const codeEl = h(
    'code',
    {},
    ...lines.map((line) => h('span', { class: 'code-line' }, line === '' ? ' ' : line, '\n'))
  );
  return h(
    'figure',
    { class: 'code-block' },
    h('figcaption', {}, label),
    withScrollFade(h('pre', { tabindex: '0' }, codeEl))
  );
}
