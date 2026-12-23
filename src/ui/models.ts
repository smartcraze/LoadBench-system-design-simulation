/** One isometric model per component. Several change shape with live load. */
import type { Kind } from '../sim/types';
import { ball, bar, box, cylinder, rod, tank } from './iso';

export interface ModelState {
  /** Load from 0 (idle) to 4 (saturated). */
  readonly level: number;
  /** Copies to draw, for components that scale horizontally. */
  readonly count: number;
  /** Circuit breaker only. */
  readonly open: boolean;
}

type Model = (state: ModelState) => SVGElement[];

const times = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));

/** Positions side by side across the screen, for up to three copies. */
const spread = (count: number, gap: number): [number, number][] => {
  const n = Math.min(3, Math.max(1, count));
  return times(n, (i) => [(i - (n - 1) / 2) * gap, -(i - (n - 1) / 2) * gap]);
};

/** A rack cabinet with a load bar that rises up its front. */
const rack = (x: number, y: number): SVGElement[] => [
  box(x, y, 0, 24, 24, 52),
  bar(x, y + 12.2, 16, 6, 40),
];

const MODELS: Record<Kind, Model> = {
  clients: () => [
    box(-10, -16, 0, 6, 6, 8), box(-10, -16, 8, 34, 4, 24), // monitor
    box(16, 6, 0, 22, 18, 3), box(16, -3, 3, 22, 3, 16), // laptop
    box(-16, 18, 0, 11, 4, 22, 'deep'), // phone
  ],
  cdn: () => [
    cylinder(0, 0, 0, 8, 34, 'deep'),
    ...[[-26, 0], [0, -26], [26, 0], [0, 26]].flatMap(([x, y]) => [rod([0, 0, 24], [x, y, 10]), box(x, y, 0, 13, 13, 11)]),
    ball(0, 0, 40, 6),
  ],
  gateway: () => [
    box(0, -20, 0, 14, 10, 40), box(0, 20, 0, 14, 10, 40),
    box(0, 0, 40, 18, 56, 10, 'deep'),
    rod([0, -15, 16], [0, 15, 16], 'rod dashed'),
  ],
  limiter: ({ level }) => [
    box(-4, -24, 0, 13, 13, 34), box(-4, 24, 0, 13, 13, 22),
    // The barrier drops as more traffic is turned away.
    rod([-4, -18, 30], [-4, 20, level >= 4 ? 24 : 46], 'beam'),
    ball(-4, -18, 30, 4),
    box(22, -4, 0, 11, 11, 7, 'deep'), box(22, 14, 0, 11, 11, 7, 'deep'),
  ],
  balancer: () => [
    box(-24, 0, 0, 16, 16, 18, 'deep'),
    ...[-28, 0, 28].flatMap((y) => [rod([-16, 0, 14], [22, y, 8], 'beam thin'), box(22, y, 0, 13, 13, 10)]),
    ball(-24, 0, 24, 5),
  ],
  server: ({ count }) => spread(count, 17).flatMap(([x, y]) => rack(x, y)),
  function: ({ level }) => {
    const spots: [number, number, number][] = [[-14, -14, 0], [14, -14, 0], [-14, 14, 0], [14, 14, 0], [0, 0, 18]];
    return spots.map(([x, y, z], i) => box(x, y, z, 17, 17, 17, i < Math.max(1, level + (level ? 1 : 0)) ? '' : 'ghosted'));
  },
  breaker: ({ open }) => [
    box(-24, 0, 0, 16, 18, 14), box(24, 0, 0, 16, 18, 14),
    rod([-24, 0, 18], open ? [8, 0, 46] : [24, 0, 18], 'beam'),
    ball(-24, 0, 18, 5), ball(24, 0, 18, 5, open ? 'bead alarm' : 'bead'),
  ],
  queue: ({ level }) => [
    box(0, 0, 0, 78, 26, 7, 'deep'),
    ...times(5, (i) => box(28 - i * 14, 0, 7, 10, 18, 14, i < Math.ceil((level * 5) / 4) ? '' : 'ghosted')),
  ],
  pubsub: () => [
    cylinder(0, 0, 0, 7, 40, 'deep'),
    ...[[-26, 10], [10, -26], [26, 10]].flatMap(([x, y]) => [rod([0, 0, 42], [x, y, 14], 'rod dashed'), box(x, y, 0, 12, 12, 9)]),
    ball(0, 0, 46, 8),
  ],
  cache: () => [
    ...times(4, (i) => [rod([-18 + i * 12, 28, 6], [-18 + i * 12, 20, 6]), rod([28, -18 + i * 12, 6], [20, -18 + i * 12, 6])]).flat(),
    box(0, 0, 2, 42, 42, 9),
    box(0, 0, 11, 22, 22, 6, 'deep'),
    bar(0, 21.2, 34, 3, 7),
  ],
  database: () => [tank(0, 0, 23, 48)],
  replicas: ({ count }) => spread(Math.max(2, count), 19).map(([x, y]) => tank(x, y, 11, 40)),
  search: () => [
    ...times(3, (i) => box(-10, -8 + i * 10, 0, 36, 5, 22 + i * 3)),
    cylinder(20, 12, 24, 11, 3, 'deep'), rod([26, 20, 24], [32, 32, 6], 'beam'),
  ],
  storage: () => [
    box(-13, 8, 0, 25, 25, 20), box(15, -8, 0, 25, 25, 20), box(1, 0, 20, 25, 25, 20, 'deep'),
  ],
  dns: () => [
    cylinder(0, 0, 0, 5, 44, 'deep'),
    box(12, -10, 30, 30, 5, 10), box(-12, 10, 17, 30, 5, 10), box(12, -10, 4, 30, 5, 10),
    ball(0, 0, 49, 5),
  ],
  nosql: () => [[-17, -17], [17, -17], [-17, 17], [17, 17]].map(([x, y]) => tank(x, y, 11, 32)),
  stream: ({ level }) => [-16, 0, 16].flatMap((y, row) =>
    times(6, (i) => box(-30 + i * 12, y, 0, 9, 11, 9, i < Math.ceil((level * 6) / 4) + row % 2 ? '' : 'ghosted'))),
  external: () => [
    box(0, 0, 0, 34, 34, 8, 'ghosted'),
    cylinder(0, 0, 8, 5, 20, 'deep'),
    cylinder(0, 0, 28, 20, 4),
    rod([0, 0, 32], [8, -8, 48]), ball(8, -8, 48, 4),
  ],
};

export const buildModel = (kind: Kind, state: ModelState): SVGElement[] => MODELS[kind](state);
