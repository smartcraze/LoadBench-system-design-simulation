/** Goals to design against, checked by running the design headless. */
import { costOf } from './coach';
import { createSimulation } from './sim/engine';
import type { Design } from './sim/types';

export interface Challenge {
  readonly name: string;
  readonly brief: string;
  readonly rps: number;
  readonly readShare: number;
  readonly success: number;
  readonly p99: number;
  readonly budget: number;
  readonly outage?: boolean;
}

export const CHALLENGES: readonly Challenge[] = [
  { name: 'Launch day', brief: 'A small product gets noticed. Stay up without overspending.', rps: 1500, readShare: 80, success: 99.5, p99: 300, budget: 2000 },
  { name: 'Read-heavy feed', brief: 'Almost everyone is scrolling, hardly anyone is posting.', rps: 8000, readShare: 95, success: 99.5, p99: 150, budget: 4000 },
  { name: 'Write flood', brief: 'Sensors report constantly. Most requests are writes.', rps: 4000, readShare: 20, success: 99, p99: 300, budget: 4000 },
  { name: 'Lose a zone', brief: 'One availability zone fails halfway through. Users should barely notice.', rps: 1000, readShare: 80, success: 99, p99: 400, budget: 3500, outage: true },
];

export interface Check {
  readonly label: string;
  readonly actual: string;
  readonly passed: boolean;
}

const DT = 0.1;
const STEPS = 900;
const OUTAGE_AT = 300;
/** Measure after warm-up, and after any failover has had time to happen. */
const MEASURE_FROM = 450;

export function check(design: Design, challenge: Challenge): Check[] {
  const clients = design.nodes.filter((n) => n.kind === 'clients').length;
  if (!clients) return [{ label: 'Add Clients and connect them', actual: 'none', passed: false }];
  const test: Design = {
    ...design,
    nodes: design.nodes.map((n) => n.kind === 'clients'
      ? { ...n, down: false, params: { ...n.params, rps: challenge.rps / clients, readShare: challenge.readShare, pattern: 'steady' } }
      : n),
  };
  const simulation = createSimulation();
  let ok = 0;
  let all = 0;
  let p99 = 0;
  let cost = 0;
  for (let i = 0; i < STEPS; i++) {
    const frame = simulation.step(test, DT, { outage: challenge.outage && i >= OUTAGE_AT });
    if (i < MEASURE_FROM) continue;
    ok += frame.totals.succeeded;
    all += frame.totals.succeeded + frame.totals.failed;
    p99 = Math.max(p99, frame.totals.p99);
    cost = Math.max(cost, costOf(test, frame));
  }
  const success = all > 0 ? (ok / all) * 100 : 0;
  return [
    { label: `At least ${challenge.success}% succeed`, actual: `${success.toFixed(1)}%`, passed: success >= challenge.success - 0.05 },
    { label: `p99 within ${challenge.p99} ms`, actual: ok > 0 ? `${Math.round(p99)} ms` : 'no answers', passed: ok > 0 && p99 <= challenge.p99 },
    { label: `Cost within ${challenge.budget}`, actual: String(cost), passed: cost <= challenge.budget },
  ];
}
