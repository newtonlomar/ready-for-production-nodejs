type Child = Node | string | null | false | undefined;
type Props = Record<string, string | boolean | number | undefined | ((event: Event) => void)>;

/** Tiny hyperscript. Text always goes through text nodes, never innerHTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (typeof value === 'function') {
      element.addEventListener(name.replace(/^on/, ''), value);
    } else if (name === 'class') {
      element.className = String(value);
    } else {
      element.setAttribute(name, value === true ? '' : String(value));
    }
  }
  for (const child of children) {
    if (child === null || child === false || child === undefined) continue;
    element.append(child);
  }
  return element;
}

export function clear(node: Element): void {
  node.replaceChildren();
}

export function format(template: string, vars: Record<string, string | number>): string {
  let text = template;
  for (const [name, value] of Object.entries(vars))
    text = text.replaceAll(`{${name}}`, String(value));
  return text;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Hand-drawn icon set: one stroke weight, 24px grid. Each entry is a list of path data. */
const ICONS = {
  heart: [
    'M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.6 3.5 4.5 6.8 4.5c2 0 3.5 1.1 5.2 3 1.7-1.9 3.2-3 5.2-3 3.3 0 5.2 3.100 4 6.600-1.700 4.800-9.200 9.400-9.200 9.400Z',
  ],
  github: [
    'M9 19c-4.300 1.400-4.300-2.500-6-3m12 5v-3.500c0-1 .1-1.400-.5-2 2.800-.3 5.500-1.400 5.500-6a4.600 4.600 0 0 0-1.300-3.200 4.200 4.200 0 0 0-.1-3.200s-1.100-.3-3.500 1.300a12.300 12.300 0 0 0-6.200 0C6.500 2.800 5.400 3.100 5.400 3.100a4.200 4.200 0 0 0-.1 3.200A4.600 4.600 0 0 0 4 9.500c0 4.600 2.700 5.700 5.500 6-.6.600-.6 1.200-.5 2V21',
  ],
  template: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M16.500 13v7', 'M13 16.500h7'],
  scale: [
    'M12 3v18',
    'M7 21h10',
    'M5 7h14',
    'M5 7l-3 7a3.500 3.500 0 0 0 6 0Z',
    'M19 7l-3 7a3.500 3.500 0 0 0 6 0Z',
  ],
  menu: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  close: ['M6 6l12 12', 'M18 6 6 18'],
  check: ['M5 12.500l4.500 4.500L19 7.500'],
  chevron: ['M8 10l4 4 4-4'],
  soundOff: ['M4 9.500h3.500L12 6v12l-4.500-3.500H4Z', 'M16 9.500l5 5', 'M21 9.500l-5 5'],
  list: ['M9 6h11', 'M9 12h11', 'M9 18h11', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'],
  cube: ['M12 3l8 4.500v9L12 21l-8-4.500v-9Z', 'M12 12l8-4.500', 'M12 12v9', 'M12 12 4 7.500'],
  external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5'],
  flag: ['M5 21V4', 'M5 4h11l-2 4 2 4H5'],
  lock: ['M6 11h12v9H6z', 'M8.500 11V8a3.500 3.500 0 0 1 7 0v3'],
  wheel: [
    'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z',
    'M12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7Z',
    'M12 3v5.500',
    'M12 15.500V21',
    'M3.500 7.500l5 3',
    'M15.500 13.500l5 3',
    'M20.500 7.500l-5 3',
    'M8.500 13.500l-5 3',
  ],
} as const;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName, size = 20): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', name === 'heart' ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('icon');
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/** Runs a rebuild and puts keyboard focus back on the control carrying the same data-fid. */
export function keepFocus(rebuild: () => void): void {
  const fid =
    document.activeElement instanceof HTMLElement ? document.activeElement.dataset.fid : undefined;
  rebuild();
  if (fid)
    document.querySelector<HTMLElement>(`[data-fid="${fid}"]`)?.focus({ preventScroll: true });
}

/** Text with a <wbr> after every underscore, so codes like RLS_FILTERED wrap at word boundaries. */
export function softBreaks(text: string): (Node | string)[] {
  const parts = text.split('_');
  return parts.flatMap((part, index) =>
    index < parts.length - 1 ? [`${part}_`, document.createElement('wbr')] : [part]
  );
}
