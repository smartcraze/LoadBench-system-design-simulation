/** Isometric drawing primitives. x runs down-right, y down-left, z up. */
import { s } from './dom';

const COS = Math.cos(Math.PI / 6);

export const project = (x: number, y: number, z: number): [number, number] => [(x - y) * COS, (x + y) / 2 - z];

const points = (list: [number, number, number][]): string =>
  list.map(([x, y, z]) => project(x, y, z).map((v) => v.toFixed(1)).join(',')).join(' ');

export const face = (corners: [number, number, number][], tone: string): SVGPolygonElement =>
  s('polygon', { points: points(corners), class: tone });

/** A box centred on (x, y), standing on height z. */
export function box(x: number, y: number, z: number, w: number, d: number, h: number, tone = ''): SVGGElement {
  const [x0, x1, y0, y1, top] = [x - w / 2, x + w / 2, y - d / 2, y + d / 2, z + h];
  return s('g', { class: `solid ${tone}` },
    face([[x0, y1, z], [x1, y1, z], [x1, y1, top], [x0, y1, top]], 'left'),
    face([[x1, y0, z], [x1, y1, z], [x1, y1, top], [x1, y0, top]], 'right'),
    face([[x0, y0, top], [x1, y0, top], [x1, y1, top], [x0, y1, top]], 'top'),
  );
}

/** An upright cylinder centred on (x, y). */
export function cylinder(x: number, y: number, z: number, r: number, h: number, tone = ''): SVGGElement {
  const [cx, base] = project(x, y, z);
  const rx = r * COS * Math.SQRT2;
  const ry = (r / Math.SQRT2);
  const top = base - h;
  return s('g', { class: `solid ${tone}` },
    s('path', { class: 'left', d: `M${cx - rx} ${top}V${base}A${rx} ${ry} 0 0 0 ${cx + rx} ${base}V${top}Z` }),
    s('ellipse', { class: 'top', cx, cy: top, rx, ry }),
  );
}

/** A see-through cylinder with liquid in it. Set the level with `setGauge`. */
export function tank(x: number, y: number, r: number, h: number): SVGGElement {
  const [cx, base] = project(x, y, 0);
  const rx = r * COS * Math.SQRT2;
  const ry = r / Math.SQRT2;
  const wall = (top: number) => `M${cx - rx} ${top}V${base}A${rx} ${ry} 0 0 0 ${cx + rx} ${base}V${top}`;
  return s('g', { class: 'tank gauge', 'data-cx': cx, 'data-base': base, 'data-rx': rx, 'data-ry': ry, 'data-h': h },
    s('path', { class: 'shell', d: `${wall(base - h)}Z` }),
    s('path', { class: 'liquid' }),
    s('ellipse', { class: 'surface', cx, rx, ry }),
    s('path', { class: 'glass', d: wall(base - h) }),
    s('ellipse', { class: 'rim', cx, cy: base - h, rx, ry }),
  );
}

/** A vertical load bar on the front face of a box. */
export function bar(x: number, front: number, w: number, z: number, h: number): SVGGElement {
  const track: [number, number, number][] = [[x - w / 2, front, z], [x + w / 2, front, z], [x + w / 2, front, z + h], [x - w / 2, front, z + h]];
  return s('g', { class: 'bar gauge', 'data-bar': JSON.stringify([x, front, w, z, h]) },
    face(track, 'track'), face(track, 'level'));
}

export function setGauge(gauge: SVGGElement, fill: number): void {
  const amount = Math.min(1, Math.max(0, fill));
  if (gauge.dataset.bar) {
    const [x, front, w, z, h] = JSON.parse(gauge.dataset.bar) as number[];
    const top = z + h * amount;
    gauge.lastElementChild!.setAttribute('points', points([[x - w / 2, front, z], [x + w / 2, front, z], [x + w / 2, front, top], [x - w / 2, front, top]]));
    return;
  }
  const { cx, base, rx, ry, h } = Object.fromEntries(Object.entries(gauge.dataset).map(([k, v]) => [k, Number(v)]));
  // A sliver stays visible so an empty store still reads as a container.
  const top = base - Math.max(2, h * amount);
  gauge.querySelector('.liquid')!.setAttribute('d', `M${cx - rx} ${top}V${base}A${rx} ${ry} 0 0 0 ${cx + rx} ${base}V${top}Z`);
  gauge.querySelector('.surface')!.setAttribute('cy', String(top));
}

export function rod(from: [number, number, number], to: [number, number, number], tone = 'rod'): SVGLineElement {
  const [x1, y1] = project(...from);
  const [x2, y2] = project(...to);
  return s('line', { x1, y1, x2, y2, class: tone });
}

export function ball(x: number, y: number, z: number, r: number, tone = 'bead'): SVGCircleElement {
  const [cx, cy] = project(x, y, z);
  return s('circle', { cx, cy, r, class: tone });
}
