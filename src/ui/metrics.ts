import type { Totals } from '../sim/types';
import { formatMs, formatRate, h, s } from './dom';

const HISTORY = 120;
const TILES: [label: string, key: keyof Totals, format: (v: number) => string][] = [
  ['Succeeded', 'succeeded', formatRate],
  ['Failed', 'failed', formatRate],
  ['Sent, with retries', 'sent', formatRate],
  ['p50 latency', 'p50', formatMs],
  ['p99 latency', 'p99', formatMs],
];

export function createMetrics(host: HTMLElement) {
  const tiles = TILES.map(([label, key, format]) => {
    const value = h('strong', {}, '–');
    const line = s('polyline', {});
    host.append(h('div', { class: `tile ${key}` }, h('span', {}, label), value,
      s('svg', { viewBox: `0 0 ${HISTORY} 24`, preserveAspectRatio: 'none' }, line)));
    return { key, format, value, line, history: [] as number[] };
  });

  return {
    update(totals: Totals) {
      for (const tile of tiles) {
        const now = totals[tile.key];
        tile.history = [...tile.history, now].slice(-HISTORY);
        const top = Math.max(...tile.history, 1e-9);
        tile.line.setAttribute('points', tile.history.map((v, i) => `${i},${23 - (v / top) * 21}`).join(' '));
        const unknown = (tile.key === 'p50' || tile.key === 'p99') && totals.succeeded < 0.5;
        tile.value.textContent = unknown ? '–' : tile.format(now);
        if (tile.key === 'failed') {
          const all = totals.succeeded + totals.failed;
          tile.value.textContent += all > 0 ? ` · ${Math.round((now / all) * 100)}%` : '';
          tile.value.classList.toggle('bad', now >= 0.5);
        }
      }
    },
    reset() {
      for (const tile of tiles) tile.history = [];
    },
  };
}
