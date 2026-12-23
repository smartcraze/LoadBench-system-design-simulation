import type { Kind, Params } from './types';

export interface Slider {
  readonly type: 'range';
  readonly key: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly unit: string;
  readonly help: string;
}

export interface Choice {
  readonly type: 'choice';
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string; readonly help: string }[];
}

export type Setting = Slider | Choice;

export interface KindInfo {
  readonly label: string;
  readonly group: string;
  readonly hue: string;
  readonly about: string;
  readonly settings: readonly Setting[];
}

const range = (
  key: string, label: string, min: number, max: number, step: number,
  value: number, unit: string, help: string,
): Slider => ({ type: 'range', key, label, min, max, step, value, unit, help });

const choice = (key: string, label: string, options: [string, string, string][]): Choice => ({
  type: 'choice',
  key,
  label,
  value: options[0][0],
  options: options.map(([value, text, help]) => ({ value, label: text, help })),
});

const errorRate = range('errorRate', 'Error rate', 0, 50, 1, 0, '%',
  'Share of handled requests that fail anyway, as with bugs or bad hardware.');
const waitQueue = (value: number): Slider => range('queueLimit', 'Wait queue', 0, 1000, 10, value, 'req',
  'Requests allowed to wait for a free worker. A long queue turns overload into latency.');

export const CATALOG: Readonly<Record<Kind, KindInfo>> = {
  clients: {
    label: 'Clients', group: 'Traffic', hue: '#3f68c9',
    about: 'Where requests start. Latency and failures are measured from here.',
    settings: [
      range('rps', 'Requests per second', 10, 20000, 10, 200, 'req/s', 'Average load these users send.'),
      choice('pattern', 'Traffic shape', [
        ['steady', 'Steady', 'The same rate all the time.'],
        ['spikes', 'Spikes', 'Every 10 s the rate triples for 2 s.'],
        ['wave', 'Wave', 'Rises and falls smoothly over 30 s.'],
        ['ramp', 'Ramp', 'Climbs from 10% to 200% over 60 s.'],
      ]),
      range('readShare', 'Reads', 0, 100, 5, 90, '%', 'The rest are writes. Caches and replicas only help reads.'),
      range('timeout', 'Timeout', 50, 5000, 50, 1000, 'ms', 'A slower answer counts as a failure.'),
      range('retries', 'Retries', 0, 5, 1, 0, '', 'Extra attempts after a failure. Each one adds load.'),
      choice('backoff', 'Retry backoff', [
        ['none', 'Immediate', 'Retries land at once and can pile on an overloaded system.'],
        ['exponential', 'Exponential', 'Retries are spread out, so fewer arrive while things are still bad.'],
      ]),
    ],
  },
  cdn: {
    label: 'CDN', group: 'Edge', hue: '#7c4fc0',
    about: 'Serves stored copies close to users and passes misses on.',
    settings: [
      range('hitRate', 'Hit rate', 0, 100, 1, 90, '%', 'Share answered from the edge copy.'),
      range('time', 'Edge time', 1, 50, 1, 3, 'ms', 'Time to look up and send a copy.'),
      range('workers', 'Connections', 1, 1000, 1, 500, '', 'Requests handled at once.'),
    ],
  },
  gateway: {
    label: 'API gateway', group: 'Edge', hue: '#7c4fc0',
    about: 'Single front door for auth, routing and logging. Picks one of its targets per request.',
    settings: [
      range('time', 'Overhead per request', 1, 50, 1, 2, 'ms', 'Added by auth checks and routing.'),
      range('workers', 'Connections', 1, 1000, 1, 256, '', 'Requests handled at once.'),
    ],
  },
  limiter: {
    label: 'Rate limiter', group: 'Edge', hue: '#c2416a',
    about: 'Refuses traffic above an agreed rate so what is behind it stays healthy.',
    settings: [
      choice('algorithm', 'Algorithm', [
        ['token', 'Token bucket', 'Tokens refill at the allowed rate. Saved tokens absorb short bursts.'],
        ['leaky', 'Leaky bucket', 'Requests queue and leave at a constant rate. Smooth output, added wait.'],
        ['fixed', 'Fixed window', 'A counter resets every second. Can spend the whole quota at once.'],
        ['sliding', 'Sliding window', 'Weights the previous second into this one, softening the edges.'],
      ]),
      range('rate', 'Allowed rate', 10, 20000, 10, 300, 'req/s', 'Long-run requests let through.'),
      range('burst', 'Burst', 1, 2000, 1, 50, 'req', 'Bucket size, used by the two bucket algorithms.'),
    ],
  },
  balancer: {
    label: 'Load balancer', group: 'Edge', hue: '#7c4fc0',
    about: 'Spreads requests over its targets and skips ones that are down.',
    settings: [
      choice('algorithm', 'Algorithm', [
        ['round-robin', 'Round robin', 'Each target takes the next request in turn, whatever its size.'],
        ['least-connections', 'Least connections', 'Favours targets with the most spare room.'],
        ['weighted', 'Weighted round robin', 'Turns in proportion to each target’s capacity.'],
        ['random', 'Random', 'Picks any target. Even on average, uneven moment to moment.'],
        ['two-choices', 'Power of two choices', 'Samples two targets and takes the less loaded.'],
        ['ip-hash', 'IP hash', 'A client always reaches the same target. Sticky but lopsided.'],
        ['consistent-hash', 'Consistent hashing', 'Keys map to a ring, so adding a target only moves a small share of them.'],
      ]),
    ],
  },
  server: {
    label: 'App server', group: 'Compute', hue: '#bd6a12',
    about: 'Runs your code and calls what it is connected to. With a database and replicas, writes go to the database. Beside data stores, queues only get writes.',
    settings: [
      range('instances', 'Instances', 1, 20, 1, 1, '', 'Copies of the server. This is horizontal scaling.'),
      choice('autoscale', 'Autoscaling', [
        ['off', 'Off', 'The instance count stays where you set it.'],
        ['on', 'On, target 70% busy', 'Adds or removes copies every 5 s. New copies are not instant.'],
      ]),
      range('maxInstances', 'Autoscaling maximum', 1, 50, 1, 10, '', 'Upper limit when autoscaling is on.'),
      range('zones', 'Availability zones', 1, 3, 1, 1, '', 'Copies are spread over zones. One zone means a zone outage takes all of them.'),
      range('workers', 'Workers per instance', 1, 64, 1, 8, '', 'Requests one copy handles at once.'),
      range('time', 'Time per request', 1, 500, 1, 20, 'ms', 'Its own processing time.'),
      waitQueue(200),
      errorRate,
    ],
  },
  function: {
    label: 'Serverless function', group: 'Compute', hue: '#bd6a12',
    about: 'Scales with demand up to a limit. New copies start cold.',
    settings: [
      range('workers', 'Concurrency limit', 1, 1000, 1, 200, '', 'Most copies allowed at once.'),
      range('time', 'Time per request', 1, 500, 1, 30, 'ms', 'Run time when warm.'),
      range('coldStart', 'Cold start', 0, 2000, 10, 300, 'ms', 'Extra delay while a new copy boots.'),
    ],
  },
  breaker: {
    label: 'Circuit breaker', group: 'Compute', hue: '#bd6a12',
    about: 'Stops calling a failing dependency and fails fast until it recovers.',
    settings: [
      range('threshold', 'Trip at error rate', 5, 100, 5, 50, '%', 'Failure share that opens the circuit.'),
      range('openFor', 'Open for', 500, 20000, 500, 5000, 'ms', 'Wait before letting a few probes through.'),
    ],
  },
  queue: {
    label: 'Message queue', group: 'Messaging', hue: '#0f8a75',
    about: 'Accepts work now and lets consumers handle it later.',
    settings: [
      range('capacity', 'Capacity', 10, 50000, 10, 5000, 'msg', 'Messages held before new ones are refused.'),
      range('workers', 'Consumers', 1, 64, 1, 4, '', 'Workers pulling messages off the queue.'),
    ],
  },
  pubsub: {
    label: 'Pub/sub topic', group: 'Messaging', hue: '#0f8a75',
    about: 'Sends a copy of each message to every subscriber without waiting for them.',
    settings: [],
  },
  cache: {
    label: 'Cache', group: 'Data', hue: '#977c00',
    about: 'Keeps popular items in memory. The hit rate comes from running the eviction policy.',
    settings: [
      choice('policy', 'Eviction policy', [
        ['lru', 'LRU', 'Drops the item unused for longest.'],
        ['lfu', 'LFU', 'Drops the item used least often.'],
        ['fifo', 'FIFO', 'Drops the oldest insert, however popular.'],
        ['random', 'Random', 'Drops any item.'],
      ]),
      range('size', 'Size', 1, 100, 1, 20, '% of keys', 'How much of the data set fits.'),
      range('skew', 'Key popularity skew', 0, 15, 1, 10, '/10', '0 means all keys are equal. Higher means a few hot keys.'),
      range('time', 'Lookup time', 1, 50, 1, 1, 'ms', 'Time for one lookup.'),
      range('workers', 'Connections', 1, 256, 1, 64, '', 'Lookups handled at once.'),
    ],
  },
  database: {
    label: 'Database', group: 'Data', hue: '#3f68c9',
    about: 'The source of truth. Usually the first thing to saturate.',
    settings: [
      range('workers', 'Connections', 1, 200, 1, 20, '', 'Queries running at once.'),
      range('time', 'Query time', 1, 200, 1, 10, 'ms', 'Time for one query.'),
      waitQueue(100),
      choice('standby', 'Standby (Multi-AZ)', [
        ['none', 'None', 'If the primary dies, the database is gone.'],
        ['standby', 'Standby replica', 'Takes over about 10 s after the primary fails.'],
      ]),
      range('shards', 'Shards', 1, 16, 1, 1, '', 'Splits the data, and the writes, across databases.'),
      choice('shardKey', 'Shard key', [
        ['even', 'Spreads evenly', 'Something like a hashed user id.'],
        ['hot', 'Has hot spots', 'Something like a date: one shard takes much of the load.'],
      ]),
      choice('partitioning', 'Partitioning', [
        ['consistent', 'Consistent hashing', 'Adding a shard moves only about 1/N of the keys.'],
        ['modulo', 'Hash modulo N', 'Adding a shard moves most keys.'],
      ]),
      errorRate,
    ],
  },
  replicas: {
    label: 'Read replicas', group: 'Data', hue: '#3f68c9',
    about: 'Copies of the database that share the read load.',
    settings: [
      range('instances', 'Replicas', 1, 10, 1, 2, '', 'Number of copies.'),
      range('workers', 'Connections per replica', 1, 200, 1, 20, '', 'Queries per copy at once.'),
      range('time', 'Query time', 1, 200, 1, 10, 'ms', 'Time for one query.'),
      waitQueue(100),
      range('lag', 'Replication lag', 0, 5000, 50, 100, 'ms', 'Delay before a write shows up here. Reads in that gap are stale.'),
    ],
  },
  search: {
    label: 'Search index', group: 'Data', hue: '#3f68c9',
    about: 'Answers text queries. Slower per query than a key lookup.',
    settings: [
      range('workers', 'Search threads', 1, 64, 1, 16, '', 'Queries running at once.'),
      range('time', 'Query time', 1, 500, 1, 40, 'ms', 'Time for one search.'),
      waitQueue(100),
    ],
  },
  storage: {
    label: 'Object storage', group: 'Data', hue: '#3f68c9',
    about: 'Holds large files. Very parallel, slow to start replying.',
    settings: [
      range('workers', 'Parallel requests', 1, 2000, 1, 1000, '', 'Requests served at once.'),
      range('time', 'Time to first byte', 1, 500, 1, 60, 'ms', 'Delay before data arrives.'),
      errorRate,
    ],
  },
  dns: {
    label: 'DNS', group: 'Edge', hue: '#2b7fa8',
    about: 'Turns your domain name into an address, and so decides where users go first.',
    settings: [
      choice('policy', 'Routing policy', [
        ['simple', 'Simple', 'Answers with any target, evenly.'],
        ['weighted', 'Weighted', 'Sends a set share to the first target. Good for canary releases.'],
        ['latency', 'Latency based', 'Favours the target that is answering fastest.'],
        ['failover', 'Failover', 'Uses the first target, and the second only when the first is down.'],
      ]),
      range('weight', 'Share to first target', 0, 100, 5, 90, '%', 'Used by weighted routing.'),
      range('ttl', 'TTL', 0, 120, 5, 30, 's', 'How long users cache an answer. A dead target keeps getting traffic this long.'),
    ],
  },
  nosql: {
    label: 'NoSQL store', group: 'Data', hue: '#3f68c9',
    about: 'Key-value data spread over partitions, with three copies of each item.',
    settings: [
      range('partitions', 'Partitions', 1, 64, 1, 4, '', 'Each adds read and write throughput.'),
      range('workers', 'Requests per partition', 1, 100, 1, 20, '', 'Handled at once by one partition.'),
      range('time', 'Replica response time', 1, 100, 1, 5, 'ms', 'Time for one copy to answer.'),
      range('writeQuorum', 'Write quorum (W)', 1, 3, 1, 2, 'of 3', 'Copies that must confirm a write.'),
      range('readQuorum', 'Read quorum (R)', 1, 3, 1, 1, 'of 3', 'Copies asked on a read. R + W above 3 gives strong reads.'),
    ],
  },
  stream: {
    label: 'Event stream', group: 'Messaging', hue: '#0f8a75',
    about: 'An ordered, replayable log. Every connected consumer reads all of it.',
    settings: [
      range('partitions', 'Partitions', 1, 64, 1, 2, '', 'About 1,000 messages a second each. Order holds within one.'),
      range('workers', 'Consumers per group', 1, 64, 1, 4, '', 'Each reads in batches of 10. Extras beyond the partition count sit idle.'),
      range('capacity', 'Retention', 1000, 100000, 1000, 50000, 'msg', 'Unread messages kept before the oldest are lost.'),
    ],
  },
  external: {
    label: 'Third-party API', group: 'Outside', hue: '#5f6b80',
    about: 'A service you call but cannot scale or fix.',
    settings: [
      range('workers', 'Concurrent calls allowed', 1, 500, 1, 50, '', 'The provider’s limit on you.'),
      range('time', 'Response time', 1, 2000, 1, 150, 'ms', 'Time for them to answer.'),
      { ...errorRate, value: 2 },
    ],
  },
};

/** The closest AWS service for each component. */
export const AWS: Readonly<Record<Kind, string>> = {
  clients: 'Your users', dns: 'Route 53', cdn: 'CloudFront', gateway: 'API Gateway', limiter: 'AWS WAF rate rules, API Gateway throttling',
  balancer: 'Application or Network Load Balancer', server: 'EC2, ECS or EKS', function: 'Lambda', breaker: 'No direct service: a library or service mesh',
  queue: 'SQS', pubsub: 'SNS', stream: 'Kinesis or MSK (Kafka)', cache: 'ElastiCache', database: 'RDS or Aurora',
  replicas: 'RDS or Aurora read replicas', nosql: 'DynamoDB', search: 'OpenSearch', storage: 'S3', external: 'Outside AWS',
};

const GROUPS = ['Traffic', 'Edge', 'Compute', 'Messaging', 'Data', 'Outside'];
export const KINDS = (Object.keys(CATALOG) as Kind[])
  .sort((a, b) => GROUPS.indexOf(CATALOG[a].group) - GROUPS.indexOf(CATALOG[b].group));

export function defaultParams(kind: Kind): Params {
  return Object.fromEntries(CATALOG[kind].settings.map((s) => [s.key, s.value]));
}
