const SVG_NS = 'http://www.w3.org/2000/svg';

type Attrs = Record<string, string | number | boolean | ((event: never) => void)>;

function apply<T extends Element>(element: T, attrs: Attrs, children: (Node | string)[]): T {
  for (const [key, value] of Object.entries(attrs)) {
    if (typeof value === 'function') element.addEventListener(key, value as EventListener);
    else if (value !== false) element.setAttribute(key, value === true ? '' : String(value));
  }
  element.append(...children);
  return element;
}

export const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Attrs = {}, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] => apply(document.createElement(tag), attrs, children);

export const s = <K extends keyof SVGElementTagNameMap>(
  tag: K, attrs: Attrs = {}, ...children: (Node | string)[]
): SVGElementTagNameMap[K] => apply(document.createElementNS(SVG_NS, tag), attrs, children);

export function formatRate(value: number): string {
  if (!Number.isFinite(value)) return 'unlimited';
  return value >= 1000 ? `${(value / 1000).toFixed(1)}k/s` : `${Math.round(value)}/s`;
}

export const formatMs = (ms: number): string =>
  ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(ms < 10 ? 1 : 0)} ms`;
