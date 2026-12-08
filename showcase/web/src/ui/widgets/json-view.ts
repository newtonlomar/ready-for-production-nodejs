import { h } from '../dom.js';
import { withScrollFade } from './scroll-fade.js';

const MAX_DEPTH = 6;
const MAX_STRING = 240;

function span(cls: string, text: string): HTMLSpanElement {
  return h('span', { class: cls }, text);
}

function render(value: unknown, depth: number, indent: string, out: Node[]): void {
  if (value === null) return void out.push(span('j-null', 'null'));
  if (typeof value === 'string') {
    const shown = value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
    return void out.push(span('j-str', JSON.stringify(shown)));
  }
  if (typeof value === 'number') return void out.push(span('j-num', String(value)));
  if (typeof value === 'boolean') return void out.push(span('j-bool', String(value)));
  if (typeof value !== 'object') return void out.push(span('j-null', String(value)));
  if (depth >= MAX_DEPTH) return void out.push(span('j-punct', '…'));

  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.length === 0) return void out.push(span('j-punct', '[]'));
    out.push(span('j-punct', '[\n'));
    value.forEach((item, index) => {
      out.push(document.createTextNode(inner));
      render(item, depth + 1, inner, out);
      out.push(span('j-punct', index < value.length - 1 ? ',\n' : '\n'));
    });
    out.push(document.createTextNode(indent), span('j-punct', ']'));
    return;
  }

  const entries = Object.entries(value);
  if (entries.length === 0) return void out.push(span('j-punct', '{}'));
  out.push(span('j-punct', '{\n'));
  entries.forEach(([key, item], index) => {
    out.push(
      document.createTextNode(inner),
      span('j-key', JSON.stringify(key)),
      span('j-punct', ': ')
    );
    render(item, depth + 1, inner, out);
    out.push(span('j-punct', index < entries.length - 1 ? ',\n' : '\n'));
  });
  out.push(document.createTextNode(indent), span('j-punct', '}'));
}

/** Syntax-colored JSON. Every node is created with textContent, so server data is inert. */
export function createJsonView(value: unknown): HTMLElement {
  const nodes: Node[] = [];
  render(value, 0, '', nodes);
  return withScrollFade(h('pre', { class: 'json', tabindex: '0' }, ...nodes));
}
