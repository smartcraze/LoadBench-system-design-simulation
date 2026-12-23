import { makeNode } from './design';
import type { Design, Kind, Params } from './sim/types';

type Spec = [key: string, kind: Kind, column: number, row: number, params?: Params];

function build(specs: Spec[], links: string): Design {
  const ids = new Map<string, string>();
  let design: Design = { nodes: [], edges: [] };
  for (const [key, kind, column, row, params] of specs) {
    const node = makeNode(design, kind, column * 232, row * 178, params);
    ids.set(key, node.id);
    design = { ...design, nodes: [...design.nodes, node] };
  }
  const edges = links.split(' ').map((link) => {
    const [from, to] = link.split('>');
    return { from: ids.get(from)!, to: ids.get(to)! };
  });
  return { ...design, edges };
}

export const PRESETS: Readonly<Record<string, () => Design>> = {
  'Starter: web app and database': () => build(
    [['c', 'clients', 0, 0], ['s', 'server', 1, 0], ['d', 'database', 2, 0]],
    'c>s s>d',
  ),
  'Uneven fleet behind a balancer': () => build(
    [
      ['c', 'clients', 0, 0, { rps: 900 }], ['lb', 'balancer', 1, 0],
      ['a', 'server', 2, -1], ['b', 'server', 2, 0], ['e', 'server', 2, 1, { instances: 3 }],
    ],
    'c>lb lb>a lb>b lb>e',
  ),
  'Read-heavy with caching': () => build(
    [['c', 'clients', 0, 0, { rps: 1500 }], ['s', 'server', 1, 0, { instances: 5 }], ['k', 'cache', 2, 0], ['d', 'database', 3, 0]],
    'c>s s>k k>d',
  ),
  'When retries make it worse': () => build(
    [['c', 'clients', 0, 0, { rps: 350, retries: 4, pattern: 'spikes', backoff: 'none' }], ['s', 'server', 1, 0], ['d', 'database', 2, 0]],
    'c>s s>d',
  ),
  'Smoothing bursty writes': () => build(
    [
      ['c', 'clients', 0, 0, { rps: 200, pattern: 'spikes' }], ['s', 'server', 1, 0, { instances: 2 }],
      ['q', 'queue', 2, 0, { workers: 8 }], ['f', 'function', 3, 0],
    ],
    'c>s s>q q>f',
  ),
  'Unreliable payment provider': () => build(
    [
      ['c', 'clients', 0, 0, { retries: 2 }], ['s', 'server', 1, 0, { instances: 2 }],
      ['b', 'breaker', 2, 0], ['x', 'external', 3, 0, { errorRate: 30 }],
    ],
    'c>s s>b b>x',
  ),
  'Two regions behind DNS': () => build(
    [
      ['c', 'clients', 0, 0, { rps: 600 }], ['n', 'dns', 1, 0, { policy: 'failover', ttl: 20 }],
      ['a', 'server', 2, -1, { instances: 3 }], ['b', 'server', 2, 1, { instances: 3 }], ['d', 'nosql', 3, 0],
    ],
    'c>n n>a n>b a>d b>d',
  ),
  'Survives a zone outage': () => build(
    [
      ['c', 'clients', 0, 0, { rps: 800, readShare: 80 }], ['lb', 'balancer', 1, 0],
      ['s', 'server', 2, 0, { instances: 4, zones: 2, autoscale: 'on' }],
      ['d', 'database', 3, -1, { standby: 'standby', workers: 40 }], ['r', 'replicas', 3, 1],
    ],
    'c>lb lb>s s>d s>r',
  ),
  'Events to many consumers': () => build(
    [['c', 'clients', 0, 0, { rps: 1500, readShare: 0 }], ['g', 'gateway', 1, 0], ['k', 'stream', 2, 0, { partitions: 8, workers: 8 }], ['a', 'function', 3, -1], ['b', 'server', 3, 1, { instances: 6 }]],
    'c>g g>k k>a k>b',
  ),
  'Online store at scale': () => build(
    [
      ['c', 'clients', 0, 0, { rps: 4000 }], ['n', 'cdn', 1, 0, { hitRate: 60 }], ['l', 'limiter', 2, 0, { rate: 2000, burst: 200 }],
      ['lb', 'balancer', 3, 0, { algorithm: 'least-connections' }],
      ['a', 'server', 4, -1, { instances: 3 }], ['b', 'server', 4, 1, { instances: 3 }],
      ['k', 'cache', 5, -1], ['r', 'database', 6, -1, { workers: 40, standby: 'standby' }], ['q', 'queue', 5, 1, { workers: 16 }], ['f', 'function', 6, 1], ['x', 'external', 7, 1, { workers: 150 }],
    ],
    'c>n n>l l>lb lb>a lb>b a>k b>k b>q k>r q>f f>x',
  ),
};
