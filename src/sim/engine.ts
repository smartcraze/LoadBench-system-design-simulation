/**
 * Flow simulation. Each tick runs forward (how much load reaches each node)
 * and then backward (what share of it succeeds and how long it takes).
 */
import { hitRate } from './cache';
import { around, chain, mix, NONE, percentile, shift, slowerThan, type Spread } from './latency';
import { admit, limiterState, type LimiterState } from './limiter';
import type { Design, DesignNode, Frame, NodeStats } from './types';

interface Memory {
  backlog: number;
  failing: number;
  warm: number;
  instances: number;
  scaledAt: number;
  downSince: number;
  breaker: 'closed' | 'open' | 'half-open';
  openedAt: number;
  limiter?: LimiterState;
}

export interface Conditions {
  /** One availability zone has failed. */
  readonly outage?: boolean;
}

interface Result {
  readonly ok: number;
  readonly spread: Spread;
}

/** Share of a node's outgoing reads and writes that goes to one target. */
interface Share { readonly r: number; readonly w: number }

/** Reads and writes per second. */
interface Load { r: number; w: number }

interface Hop {
  /** Share of arrivals this node handles itself successfully. */
  accept: number;
  own: Spread;
  /** 'all' calls every target, 'one' routes each request to a single target. */
  mode: 'all' | 'one' | 'async';
  /** Share of accepted requests that continue downstream. */
  onward: number;
  /** Share of those continuing requests that are reads. */
  reads: number;
  shares: ReadonlyMap<string, Share>;
  needsTarget: boolean;
}

const num = (node: DesignNode, key: string): number => Number(node.params[key] ?? 0);
export const edgeKey = (from: string, to: string): string => `${from}>${to}`;

const FAILED: Result = { ok: 0, spread: NONE };
const FAILOVER_SECONDS = 10;
const SCALE_EVERY = 5;

export function capacityOf(node: DesignNode, instances = Number(node.params.instances ?? 1)): number {
  if (node.down) return 0;
  const p = node.params;
  if (node.kind === 'limiter') return Number(p.rate);
  if (node.kind === 'stream') return Number(p.partitions) * 1000;
  if (p.workers === undefined || node.kind === 'queue') return Infinity;
  const total = (instances * Number(p.workers) * 1000) / Number(p.time);
  if (node.kind === 'nosql') return total * Number(p.partitions);
  if (node.kind !== 'database') return total;
  // Shards only add throughput up to what the busiest one can take.
  const shards = Number(p.shards ?? 1);
  const hottest = 1 / shards + (p.shardKey === 'hot' ? 0.4 * (1 - 1 / shards) : 0);
  return total / hottest;
}

function trafficAt(node: DesignNode, time: number): number {
  if (node.down) return 0;
  const rps = num(node, 'rps');
  switch (node.params.pattern) {
    case 'spikes': return time % 10 >= 8 ? rps * 3 : rps;
    case 'wave': return rps * (1 + 0.6 * Math.sin((time * Math.PI * 2) / 30));
    case 'ramp': return rps * (0.1 + 1.9 * Math.min(1, time / 60));
    default: return rps;
  }
}

/** Kahn's algorithm. The editor never creates cycles; nodes on one are left out. */
function inOrder(design: Design): DesignNode[] {
  const pending = new Map(design.nodes.map((n) => [n.id, 0]));
  for (const e of design.edges) pending.set(e.to, (pending.get(e.to) ?? 0) + 1);
  const byId = new Map(design.nodes.map((n) => [n.id, n]));
  const order = design.nodes.filter((n) => pending.get(n.id) === 0);
  for (let i = 0; i < order.length; i++) {
    for (const e of design.edges) {
      if (e.from !== order[i].id) continue;
      pending.set(e.to, pending.get(e.to)! - 1);
      if (pending.get(e.to) === 0) order.push(byId.get(e.to)!);
    }
  }
  return order;
}

function balance(algorithm: string, targets: DesignNode[], memory: Map<string, Memory>, tick: number): number[] {
  const capacity = targets.map((t) => Math.min(capacityOf(t, memory.get(t.id)?.instances || undefined), 1e6));
  const spare = targets.map((t, i) => capacity[i] / (1 + (memory.get(t.id)?.backlog ?? 0) / 10));
  const even = targets.map(() => 1);
  switch (algorithm) {
    case 'weighted': return capacity;
    case 'least-connections': return spare;
    case 'two-choices': {
      const total = spare.reduce((a, b) => a + b, 0);
      return spare.map((s) => 1 / targets.length + s / total);
    }
    case 'random': return targets.map((_, i) => 1 + 0.25 * Math.sin(tick * 12.9898 + i * 78.233));
    case 'ip-hash': return targets.map((_, i) => 1 + ((i * 7 + 3) % 5) / 4);
    case 'consistent-hash': return targets.map((_, i) => 1 + ((i * 5 + 2) % 7) / 20);
    default: return even;
  }
}

export function createSimulation() {
  const memory = new Map<string, Memory>();
  let time = 0;
  let tick = 0;

  const recall = (id: string): Memory => {
    let m = memory.get(id);
    if (!m) memory.set(id, (m = { backlog: 0, failing: 0, warm: 0, instances: 0, scaledAt: 0, downSince: -1, breaker: 'closed', openedAt: 0 }));
    return m;
  };

  function step(design: Design, dt: number, conditions: Conditions = {}): Frame {
    time += dt;
    tick++;
    const outage = conditions.outage === true;
    const order = inOrder(design);
    const byId = new Map(design.nodes.map((n) => [n.id, n]));
    const targetsOf = (id: string) => design.edges.filter((e) => e.from === id).map((e) => byId.get(e.to)!);
    const load = new Map<string, Load>();
    const sourceRate = new Map<string, number>();
    const hops = new Map<string, Hop>();
    const stats: Record<string, NodeStats> = {};
    const flows: Record<string, number> = {};

    for (const node of order) {
      const m = recall(node.id);
      let incoming = load.get(node.id) ?? { r: 0, w: 0 };
      if (node.kind === 'clients') {
        const fresh = trafficAt(node, time);
        const retries = num(node, 'retries');
        const retryShare = node.params.backoff === 'exponential' ? m.failing * 0.5 : m.failing;
        let attempts = 1;
        for (let i = 1; i <= retries; i++) attempts += retryShare ** i;
        sourceRate.set(node.id, fresh);
        const reads = num(node, 'readShare') / 100;
        incoming = { r: fresh * attempts * reads, w: fresh * attempts * (1 - reads) };
      }
      const { hop, out, stat } = serve(node, m, incoming, targetsOf(node.id), dt, outage);
      hops.set(node.id, hop);
      stats[node.id] = stat;
      for (const [to, share] of hop.shares) {
        const next = load.get(to) ?? { r: 0, w: 0 };
        load.set(to, { r: next.r + out.r * share.r, w: next.w + out.w * share.w });
        flows[edgeKey(node.id, to)] = out.r * share.r + out.w * share.w;
      }
    }

    const results = new Map<string, Result>();
    for (const node of [...order].reverse()) {
      results.set(node.id, resolve(hops.get(node.id)!, results));
      if (node.kind === 'breaker') judge(node, recall(node.id), hops.get(node.id)!, results);
    }

    let succeeded = 0;
    let offered = 0;
    let sent = 0;
    const answered: [Spread, number][] = [];
    for (const node of order) {
      if (node.kind !== 'clients') continue;
      const { ok, spread } = results.get(node.id)!;
      const late = slowerThan(spread, num(node, 'timeout'));
      const attemptOk = ok * (1 - late);
      const rate = sourceRate.get(node.id)!;
      const m = recall(node.id);
      m.failing = 0.7 * m.failing + 0.3 * (1 - attemptOk);
      offered += rate;
      succeeded += rate * (1 - (1 - attemptOk) ** (num(node, 'retries') + 1));
      sent += stats[node.id].incoming;
      if (ok > 0) answered.push([spread, rate * ok]);
    }
    const spread = mix(answered);
    return {
      time,
      nodes: stats,
      flows,
      totals: {
        succeeded,
        failed: Math.max(0, offered - succeeded),
        sent,
        p50: percentile(spread, 0.5),
        p99: percentile(spread, 0.99),
      },
    };
  }

  function serve(node: DesignNode, m: Memory, arriving: Load, targets: DesignNode[], dt: number, outage: boolean) {
    const incoming = arriving.r + arriving.w;
    const reads = incoming > 0 ? arriving.r / incoming : 1;
    const zones = Number(node.params.zones ?? 1);
    const singleZone = node.kind === 'database' || (node.kind === 'server' && zones === 1);
    let down = node.down === true || (outage && singleZone);
    let note = '';

    if (node.kind === 'database') {
      if (!down) m.downSince = -1;
      else if (m.downSince < 0) m.downSince = time;
      if (down && node.params.standby === 'standby') {
        down = time - m.downSince < FAILOVER_SECONDS;
        note = down ? 'failing over' : 'standby serving';
      }
    }

    const set = num(node, 'instances') || 1;
    if (node.kind !== 'server' || node.params.autoscale !== 'on') m.instances = set;
    else m.instances = Math.max(set, m.instances);
    const lost = outage && node.kind === 'server' && zones > 1 ? 1 / zones : 0;
    const capacity = down ? 0 : capacityOf({ ...node, down: false }, m.instances) * (1 - lost);
    const errors = num(node, 'errorRate') / 100;

    const hasPrimary = targets.some((t) => t.kind === 'database' || t.kind === 'nosql');
    const hasReplicas = targets.some((t) => t.kind === 'replicas');
    const split = hasPrimary && hasReplicas;
    // A server that also reads data only queues background work for writes.
    const readsData = node.kind === 'server' && targets.some((t) => ['cache', 'database', 'nosql', 'replicas'].includes(t.kind));
    const background = (t: DesignNode) => readsData && ['queue', 'pubsub', 'stream'].includes(t.kind);
    const shareFor = (t: DesignNode): Share => ({
      r: background(t) || (split && (t.kind === 'database' || t.kind === 'nosql')) ? 0 : 1,
      w: split && t.kind === 'replicas' ? 0 : 1,
    });
    const hop: Hop = {
      accept: down ? 0 : 1, own: NONE, mode: 'all', onward: 1, reads,
      shares: new Map(targets.map((t) => [t.id, shareFor(t)])), needsTarget: false,
    };
    let refused = 0;
    let busy = 0;
    let fill: number | undefined;
    let out: Load | undefined;
    const live = targets.filter((t) => !t.down);

    const routeOne = (weights: number[], chosen: DesignNode[]) => {
      const total = weights.reduce((a, b) => a + b, 0) || 1;
      hop.mode = 'one';
      hop.shares = new Map(chosen.map((t, i) => [t.id, { r: weights[i] / total, w: weights[i] / total }]));
    };
    const scaled = (rate: number): Load => ({ r: rate * reads, w: rate * (1 - reads) });

    /** Workers plus a bounded queue: the common shape of a service. */
    const work = (limit: number, ms: number) => {
      const demand = m.backlog + incoming * dt;
      const done = Math.min(demand, capacity * dt);
      const left = demand - done;
      const dropped = Math.max(0, left - limit);
      m.backlog = left - dropped;
      refused = dropped / dt;
      busy = capacity > 0 ? Math.min(1, demand / (capacity * dt)) : 0;
      hop.accept = down ? 0 : incoming <= 0 ? 1 : Math.max(0, 1 - refused / incoming);
      hop.own = shift(around(ms), capacity > 0 ? (m.backlog / capacity) * 1000 : 0);
      out = scaled(done / dt);
    };

    switch (node.kind) {
      case 'clients':
        hop.needsTarget = true;
        if (live.length) routeOne(live.map(() => 1), live);
        break;
      case 'dns': {
        hop.needsTarget = true;
        const ttl = num(node, 'ttl');
        // Users keep the cached address until the TTL runs out, even if it is dead.
        const known = targets.filter((t) => {
          const seen = recall(`${node.id}:${t.id}`);
          if (!t.down) seen.downSince = -1;
          else if (seen.downSince < 0) seen.downSince = time;
          return seen.downSince < 0 || time - seen.downSince < ttl;
        });
        if (!known.length) break;
        const policy = node.params.policy;
        let weights = known.map(() => 1);
        if (policy === 'failover') weights = known.map((_, i) => (i === 0 ? 1 : 0));
        if (policy === 'weighted' && known.length > 1) {
          const first = num(node, 'weight') / 100;
          weights = known.map((_, i) => (i === 0 ? first : (1 - first) / (known.length - 1)));
        }
        if (policy === 'latency') weights = known.map((t) => 1 / (1 + (memory.get(t.id)?.backlog ?? 0)));
        routeOne(weights, known);
        note = `${String(policy)} routing`;
        break;
      }
      case 'balancer':
      case 'gateway': {
        hop.needsTarget = true;
        if (live.length) {
          const algorithm = node.kind === 'balancer' ? String(node.params.algorithm) : 'round-robin';
          routeOne(balance(algorithm, live, memory, tick), live);
        }
        if (node.kind === 'gateway') work(0, num(node, 'time'));
        break;
      }
      case 'limiter': {
        m.limiter ??= limiterState(num(node, 'burst'));
        const { passed, wait } = admit(
          m.limiter, String(node.params.algorithm), incoming * dt,
          num(node, 'rate'), num(node, 'burst'), time, dt,
        );
        hop.accept = down ? 0 : incoming > 0 ? Math.min(1, passed / (incoming * dt)) : 1;
        hop.own = shift(NONE, wait);
        const through = down ? 0 : passed / dt;
        out = scaled(through);
        refused = Math.max(0, incoming - through);
        busy = Math.min(1, through / capacity) || 0;
        note = `${Math.round(refused)}/s refused`;
        if (live.length) routeOne(live.map(() => 1), live);
        hop.needsTarget = targets.length > 0;
        break;
      }
      case 'breaker': {
        const openMs = (time - m.openedAt) * 1000;
        if (m.breaker === 'open' && openMs >= num(node, 'openFor')) m.breaker = 'half-open';
        const allowed = down || m.breaker === 'open' ? 0 : m.breaker === 'half-open' ? 0.1 : 1;
        hop.accept = allowed;
        hop.needsTarget = true;
        out = scaled(incoming * allowed);
        refused = incoming * (1 - allowed);
        note = `circuit ${m.breaker}`;
        break;
      }
      case 'cdn':
      case 'cache': {
        const hit = node.kind === 'cdn'
          ? num(node, 'hitRate') / 100
          : hitRate(String(node.params.policy), num(node, 'size'), num(node, 'skew'));
        work(0, num(node, 'time'));
        // Writes always go through; only reads can be answered here.
        const missed = out!.r * (1 - hit);
        const passing = missed + out!.w;
        const total = out!.r + out!.w;
        hop.onward = targets.length && total > 0 ? passing / total : 0;
        hop.reads = passing > 0 ? missed / passing : 1;
        out = { r: missed, w: out!.w };
        note = `${Math.round(hit * 100)}% hits`;
        fill = busy;
        break;
      }
      case 'queue': {
        const rate = live.length
          ? Math.min(...live.map((t) => (num(node, 'workers') * 1000) / (Number(t.params.time) || 20)))
          : 0;
        const room = num(node, 'capacity');
        const arrived = down ? 0 : incoming * dt;
        const taken = down ? 0 : Math.min(m.backlog + arrived, rate * dt);
        const left = m.backlog + arrived - taken;
        refused = down ? incoming : Math.max(0, left - room) / dt;
        m.backlog = Math.min(left, room);
        hop.accept = down ? 0 : incoming > 0 ? Math.max(0, 1 - refused / incoming) : 1;
        hop.own = around(3);
        hop.mode = 'async';
        out = scaled(taken / dt);
        busy = m.backlog / room;
        note = `${Math.round(m.backlog)} queued`;
        break;
      }
      case 'stream': {
        const consumers = Math.min(num(node, 'workers'), num(node, 'partitions'));
        const slowest = live.length ? Math.max(...live.map((t) => Number(t.params.time) || 20)) : 0;
        const accepted = down ? 0 : Math.min(incoming, capacity);
        // Stream consumers read in batches of ten.
        const rate = slowest ? (consumers * 10_000) / slowest : 0;
        const taken = Math.min(m.backlog + accepted * dt, rate * dt);
        m.backlog = Math.min(num(node, 'capacity'), Math.max(0, m.backlog + accepted * dt - taken));
        refused = incoming - accepted;
        hop.accept = down ? 0 : incoming > 0 ? accepted / incoming : 1;
        hop.own = around(4);
        hop.mode = 'async';
        out = scaled(taken / dt);
        busy = Math.min(1, incoming / (capacity || 1));
        fill = Math.max(busy, m.backlog / num(node, 'capacity'));
        note = `lag ${Math.round(m.backlog)}`;
        break;
      }
      case 'pubsub':
        hop.mode = 'async';
        hop.own = around(3);
        out = scaled(down ? 0 : incoming);
        break;
      case 'function': {
        const runMs = num(node, 'time');
        const needed = Math.min(num(node, 'workers'), Math.ceil((incoming * runMs) / 1000));
        const cold = needed > 0 ? Math.max(0, needed - m.warm) / needed : 0;
        m.warm = Math.max(needed, m.warm - m.warm * 0.1 * dt);
        work(0, runMs);
        hop.own = mix([[hop.own, 1 - cold], [shift(hop.own, num(node, 'coldStart')), cold]]);
        note = `${Math.round(m.warm)} warm`;
        break;
      }
      case 'nosql': {
        const copies = outage ? 2 : 3;
        const w = num(node, 'writeQuorum');
        const r = num(node, 'readQuorum');
        const ms = num(node, 'time');
        work(0, ms);
        // Waiting for more copies means waiting for slower ones.
        const slower = (quorum: number) => ms * (quorum - 1) * 0.6;
        hop.own = mix([[shift(hop.own, slower(r)), reads], [shift(hop.own, slower(w)), 1 - reads]]);
        hop.accept *= reads * Number(r <= copies) + (1 - reads) * Number(w <= copies);
        note = r + w > 3 ? 'strong reads' : 'eventual reads';
        break;
      }
      case 'replicas': {
        work(num(node, 'queueLimit'), num(node, 'time'));
        // Replicas cannot take writes.
        hop.accept *= reads;
        const stale = 1 - Math.exp(-(arriving.w + arriving.r * 0.1) * num(node, 'lag') / 1_000_000);
        note = arriving.w > 0.5 ? 'writes rejected' : `${(stale * 100).toFixed(1)}% stale`;
        break;
      }
      default:
        work(num(node, 'queueLimit'), num(node, 'time'));
    }

    if (node.kind === 'server') {
      if (node.params.autoscale === 'on' && time - m.scaledAt >= SCALE_EVERY) {
        m.scaledAt = time;
        const wanted = Math.ceil((m.instances * (busy + m.backlog / 200)) / 0.7);
        m.instances = Math.min(Math.max(num(node, 'maxInstances'), set), Math.max(set, wanted));
      }
      if (lost) note = 'one zone down';
    }
    if (node.kind === 'database' && !note && num(node, 'shards') > 1) note = `${Math.round(busy * 100)}% busy, ${num(node, 'shards')} shards`;
    if (down) {
      hop.accept = 0;
      out = { r: 0, w: 0 };
      note = note || 'down';
    }
    hop.accept *= 1 - errors;
    const passThrough = out ?? arriving;
    const keep = node.kind === 'queue' || node.kind === 'cache' || node.kind === 'cdn' ? 1 : 1 - errors;
    const stat: NodeStats = {
      incoming, capacity: down ? 0 : capacity, busy, queued: m.backlog, refused, note,
      fill: down ? 0 : Math.min(1, fill ?? busy), instances: m.instances,
    };
    return { hop, out: { r: passThrough.r * keep, w: passThrough.w * keep }, stat };
  }

  function downstream(hop: Hop, results: Map<string, Result>): Result {
    const targets = [...hop.shares].map(([id, share]) => ({ result: results.get(id) ?? FAILED, share }));
    if (!targets.length) return hop.needsTarget ? FAILED : { ok: 1, spread: NONE };
    if (hop.mode === 'one') {
      const weight = (s: Share) => s.r * hop.reads + s.w * (1 - hop.reads);
      return {
        ok: targets.reduce((sum, t) => sum + t.result.ok * weight(t.share), 0),
        spread: mix(targets.map((t) => [t.result.spread, weight(t.share) * t.result.ok])),
      };
    }
    const callAll = (kind: 'r' | 'w') => targets.filter((t) => t.share[kind] > 0).reduce<Result>(
      (all, t) => ({ ok: all.ok * t.result.ok, spread: chain(all.spread, t.result.spread) }),
      { ok: 1, spread: NONE },
    );
    const read = callAll('r');
    const write = callAll('w');
    return {
      ok: hop.reads * read.ok + (1 - hop.reads) * write.ok,
      spread: mix([[read.spread, hop.reads * read.ok], [write.spread, (1 - hop.reads) * write.ok]]),
    };
  }

  function resolve(hop: Hop, results: Map<string, Result>): Result {
    if (hop.mode === 'async') return { ok: hop.accept, spread: hop.own };
    if (hop.onward === 0) return { ok: hop.accept, spread: hop.own };
    const next = downstream(hop, results);
    const ok = hop.accept * (1 - hop.onward + hop.onward * next.ok);
    const spread = mix([
      [hop.own, 1 - hop.onward],
      [chain(hop.own, next.spread), hop.onward * next.ok],
    ]);
    return { ok, spread };
  }

  function judge(node: DesignNode, m: Memory, hop: Hop, results: Map<string, Result>): void {
    if (m.breaker === 'open' || node.down) return;
    const failing = 1 - downstream(hop, results).ok;
    if (failing * 100 >= num(node, 'threshold')) {
      m.breaker = 'open';
      m.openedAt = time;
    } else m.breaker = 'closed';
  }

  return { step };
}
