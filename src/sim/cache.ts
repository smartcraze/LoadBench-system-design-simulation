const KEYS = 500;
const ACCESSES = 20000;
const WARMUP = 5000;
const memo = new Map<string, number>();

function randomSource(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/** Runs an eviction policy over a Zipf key stream and returns the hit share (0..1). */
export function hitRate(policy: string, sizePercent: number, skewTenths: number): number {
  const id = `${policy}:${sizePercent}:${skewTenths}`;
  const known = memo.get(id);
  if (known !== undefined) return known;

  const random = randomSource(7);
  const cumulative: number[] = [];
  let total = 0;
  for (let k = 1; k <= KEYS; k++) cumulative.push((total += 1 / k ** (skewTenths / 10)));
  const nextKey = () => {
    const target = random() * total;
    let low = 0;
    let high = KEYS - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (cumulative[mid] < target) low = mid + 1;
      else high = mid;
    }
    return low;
  };

  const size = Math.max(1, Math.round((KEYS * sizePercent) / 100));
  // Map keeps insertion order, so re-inserting on a hit gives LRU and not doing so gives FIFO.
  const held = new Map<number, number>();
  const uses = new Array<number>(KEYS).fill(0);
  let hits = 0;
  for (let i = 0; i < ACCESSES; i++) {
    const key = nextKey();
    uses[key]++;
    if (held.has(key)) {
      if (i >= WARMUP) hits++;
      if (policy === 'lru') {
        held.delete(key);
        held.set(key, 1);
      }
      continue;
    }
    if (held.size >= size) held.delete(victim(policy, held, uses, random));
    held.set(key, 1);
  }
  const rate = hits / (ACCESSES - WARMUP);
  memo.set(id, rate);
  return rate;
}

function victim(policy: string, held: Map<number, number>, uses: number[], random: () => number): number {
  if (policy === 'lfu') {
    let worst = -1;
    for (const key of held.keys()) if (worst < 0 || uses[key] < uses[worst]) worst = key;
    return worst;
  }
  if (policy === 'random') return [...held.keys()][Math.floor(random() * held.size)];
  return held.keys().next().value!;
}
