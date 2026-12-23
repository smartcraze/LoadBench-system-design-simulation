/** A latency distribution: [milliseconds, weight] pairs whose weights sum to 1. */
export type Spread = readonly (readonly [number, number])[];

const MAX_POINTS = 24;
const SHAPE: Spread = [[0.6, 0.3], [0.9, 0.35], [1.3, 0.25], [2, 0.08], [3.5, 0.02]];

export const NONE: Spread = [[0, 1]];

/** Spread of one hop around its typical time. */
export const around = (ms: number): Spread => SHAPE.map(([f, w]) => [ms * f, w]);

export const shift = (spread: Spread, ms: number): Spread => spread.map(([l, w]) => [l + ms, w]);

export function mix(parts: readonly (readonly [Spread, number])[]): Spread {
  const total = parts.reduce((sum, [, w]) => sum + w, 0);
  if (total <= 0) return NONE;
  return compact(parts.flatMap(([spread, share]) => spread.map(([l, w]) => [l, (w * share) / total] as const)));
}

export function chain(a: Spread, b: Spread): Spread {
  return compact(a.flatMap(([la, wa]) => b.map(([lb, wb]) => [la + lb, wa * wb] as const)));
}

function compact(points: Spread): Spread {
  const sorted = [...points].filter(([, w]) => w > 0).sort((x, y) => x[0] - y[0]);
  if (sorted.length <= MAX_POINTS) return sorted;
  const out: [number, number][] = [];
  let latency = 0;
  let weight = 0;
  let seen = 0;
  for (const [l, w] of sorted) {
    latency += l * w;
    weight += w;
    seen += w;
    // Finer buckets in the tail keep p99 honest.
    const size = seen > 0.9 ? 0.01 : 0.075;
    if (weight >= size) {
      out.push([latency / weight, weight]);
      latency = weight = 0;
    }
  }
  if (weight > 0) out.push([latency / weight, weight]);
  return out;
}

export function percentile(spread: Spread, p: number): number {
  let seen = 0;
  for (const [l, w] of spread) {
    seen += w;
    if (seen >= p - 1e-9) return l;
  }
  return spread.at(-1)?.[0] ?? 0;
}

export const slowerThan = (spread: Spread, ms: number): number =>
  spread.reduce((sum, [l, w]) => sum + (l > ms ? w : 0), 0);
