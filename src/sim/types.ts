export type Kind =
  | 'dns' | 'nosql' | 'stream'
  | 'clients' | 'cdn' | 'gateway' | 'limiter' | 'balancer'
  | 'server' | 'function' | 'breaker'
  | 'queue' | 'pubsub'
  | 'cache' | 'database' | 'replicas' | 'search' | 'storage'
  | 'external';

export type Params = Readonly<Record<string, number | string>>;

export interface DesignNode {
  readonly id: string;
  readonly kind: Kind;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly params: Params;
  readonly down?: boolean;
}

export interface Edge {
  readonly from: string;
  readonly to: string;
}

export interface Design {
  readonly nodes: readonly DesignNode[];
  readonly edges: readonly Edge[];
}

export interface NodeStats {
  readonly incoming: number;
  readonly capacity: number;
  readonly busy: number;
  readonly queued: number;
  readonly refused: number;
  readonly note: string;
  /** How full it looks, 0..1: connections in use, or backlog for buffers. */
  readonly fill: number;
  readonly instances: number;
}

export interface Totals {
  readonly succeeded: number;
  readonly failed: number;
  readonly sent: number;
  readonly p50: number;
  readonly p99: number;
}

export interface Frame {
  readonly time: number;
  readonly nodes: Readonly<Record<string, NodeStats>>;
  readonly flows: Readonly<Record<string, number>>;
  readonly totals: Totals;
}
