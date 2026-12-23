/** Plain-language diagnosis of what is wrong right now and what to try. */
import type { Design, DesignNode, Frame, Kind, NodeStats } from './sim/types';

export interface Advice {
  readonly nodeId?: string;
  readonly severity: 'bad' | 'warn';
  readonly title: string;
  readonly tip: string;
}

const OVERLOAD: Partial<Record<Kind, string>> = {
  server: 'Add instances or turn on autoscaling. Behind a load balancer you can also add a second server.',
  database: 'For reads, put a cache in front or add read replicas. For writes, add shards, or buffer them in a queue.',
  replicas: 'Add another replica, or cache the hottest reads.',
  cache: 'Raise its connections. The cache itself has become the bottleneck.',
  function: 'Raise the concurrency limit, or put a queue in front to smooth bursts.',
  queue: 'The queue is full. Add consumers: a queue only hides a short burst, not a lasting shortfall.',
  stream: 'Add partitions. Each takes about 1,000 messages a second.',
  external: 'You cannot scale this. Queue the calls, cache answers, or put a circuit breaker in front.',
  search: 'Cache popular queries or add search threads.',
  nosql: 'Add partitions.',
  gateway: 'Raise its connections.',
  cdn: 'Raise its connections.',
  storage: 'Serve files through a CDN.',
};

function about(node: DesignNode, stat: NodeStats): Advice | null {
  const at = { nodeId: node.id };
  if (node.down) {
    return { ...at, severity: 'bad', title: `${node.name} is down`, tip: 'Is there a second path? A balancer with another target, DNS failover or a standby would cover this.' };
  }
  if (stat.note === 'circuit open') {
    return { ...at, severity: 'warn', title: `${node.name} is open`, tip: 'It is failing fast to protect a broken dependency. Fix what is behind it, or return a fallback.' };
  }
  if (stat.note === 'writes rejected') {
    return { ...at, severity: 'bad', title: `Writes are reaching ${node.name}`, tip: 'Replicas are read only. Connect the same caller to a database too, so writes go there.' };
  }
  if (node.kind === 'limiter') {
    return stat.refused >= 1
      ? { ...at, severity: 'warn', title: `${node.name} is refusing traffic`, tip: 'That is its job. If this is real user traffic, raise the rate and add capacity behind it.' }
      : null;
  }
  if (stat.refused >= 1) {
    return { ...at, severity: 'bad', title: `${node.name} is overloaded`, tip: OVERLOAD[node.kind] ?? 'Add capacity.' };
  }
  if ((node.kind === 'queue' || node.kind === 'stream') && stat.fill > 0.5) {
    return { ...at, severity: 'warn', title: `${node.name} is backing up`, tip: 'Consumers are slower than producers, so work is getting later. Add consumers or partitions.' };
  }
  if (stat.busy > 0.85 && node.kind !== 'clients') {
    return { ...at, severity: 'warn', title: `${node.name} is nearly full`, tip: `Little headroom left for a spike. ${OVERLOAD[node.kind] ?? ''}`.trim() };
  }
  return null;
}

export function diagnose(design: Design, frame: Frame): Advice[] {
  const found = design.nodes.flatMap((node) => {
    const stat = frame.nodes[node.id];
    const advice = stat ? about(node, stat) : null;
    return advice ? [advice] : [];
  });
  const { succeeded, failed, sent, p99 } = frame.totals;
  const offered = succeeded + failed;
  const clients = design.nodes.filter((n) => n.kind === 'clients');
  if (!clients.length) {
    found.push({ severity: 'warn', title: 'No traffic yet', tip: 'Add Clients from the Traffic group to start sending requests.' });
  }
  if (clients.some((c) => !design.edges.some((e) => e.from === c.id))) {
    found.push({ severity: 'bad', title: 'Clients are not connected', tip: 'Pull from the dot on their right to the first component.' });
  }
  if (offered > 0 && sent > offered * 1.3) {
    found.push({ severity: 'bad', title: 'Retry storm', tip: 'Retries are multiplying load on a system that is already failing. Use exponential backoff and fewer retries.' });
  }
  if (!found.length && p99 > 500) {
    found.push({ severity: 'warn', title: 'Slowest requests are very slow', tip: 'Look for a long wait queue, a slow dependency or cold starts. Move work you can defer behind a queue.' });
  }
  return found.sort((a, b) => Number(b.severity === 'bad') - Number(a.severity === 'bad'));
}

/** Rough relative monthly cost, for comparing designs. Not AWS pricing. */
export function costOf(design: Design, frame: Frame): number {
  return Math.round(design.nodes.reduce((sum, node) => {
    const p = (key: string) => Number(node.params[key] ?? 0);
    const stat = frame.nodes[node.id];
    switch (node.kind) {
      case 'server': return sum + 70 * (stat?.instances || p('instances')) * Math.max(1, p('workers') / 8);
      case 'database': return sum + 200 * p('shards') * (node.params.standby === 'standby' ? 2 : 1) * Math.max(1, p('workers') / 20);
      case 'replicas': return sum + 150 * p('instances') * Math.max(1, p('workers') / 20);
      case 'cache': return sum + 60 + p('size') * 4;
      case 'nosql': return sum + 40 * p('partitions');
      case 'stream': return sum + 15 * p('partitions');
      case 'search': return sum + 180;
      case 'function': return sum + 0.2 * (stat?.incoming ?? 0);
      case 'clients': case 'external': case 'breaker': return sum;
      default: return sum + 30;
    }
  }, 0));
}
