/** Pure operations on a design, plus sharing it. */
import { CATALOG, defaultParams } from './sim/catalog';
import type { Design, DesignNode, Kind, Params } from './sim/types';

export const NODE_W = 168;
export const NODE_H = 150;
/** Where the model stands, measured from the top of a node. */
export const PAD_Y = 112;
export const PAD_RX = 60;
export const EMPTY: Design = { nodes: [], edges: [] };

export function makeNode(design: Design, kind: Kind, x: number, y: number, params: Params = {}): DesignNode {
  const taken = new Set(design.nodes.map((n) => n.name));
  const label = CATALOG[kind].label;
  let name = label;
  for (let i = 2; taken.has(name); i++) name = `${label} ${i}`;
  const id = `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return { id, kind, name, x: Math.round(x), y: Math.round(y), params: { ...defaultParams(kind), ...params } };
}

export const updateNode = (design: Design, id: string, change: Partial<DesignNode>): Design => ({
  ...design,
  nodes: design.nodes.map((n) => (n.id === id ? { ...n, ...change } : n)),
});

export const removeNode = (design: Design, id: string): Design => ({
  nodes: design.nodes.filter((n) => n.id !== id),
  edges: design.edges.filter((e) => e.from !== id && e.to !== id),
});

export const removeEdge = (design: Design, from: string, to: string): Design => ({
  ...design,
  edges: design.edges.filter((e) => e.from !== from || e.to !== to),
});

function reaches(design: Design, from: string, to: string): boolean {
  return from === to || design.edges.some((e) => e.from === from && reaches(design, e.to, to));
}

/** Returns why two nodes cannot be connected, or null when they can. */
export function connectProblem(design: Design, from: string, to: string): string | null {
  if (from === to) return 'A component cannot call itself.';
  if (design.nodes.find((n) => n.id === to)?.kind === 'clients') return 'Clients only send requests.';
  if (design.edges.some((e) => e.from === from && e.to === to)) return 'These are already connected.';
  if (reaches(design, to, from)) return 'That would make a loop.';
  return null;
}

/** Rebuilds a design from untrusted data, dropping anything that is not valid. */
export function sanitize(data: unknown): Design {
  const raw = data as { nodes?: unknown; edges?: unknown } | null;
  if (!raw || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) return EMPTY;
  const nodes: DesignNode[] = raw.nodes.slice(0, 300).flatMap((n) => {
    if (!n || typeof n.id !== 'string' || !Object.hasOwn(CATALOG, n.kind)) return [];
    if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) return [];
    const kind = n.kind as Kind;
    const params = Object.fromEntries(CATALOG[kind].settings.map((s) => {
      const value = n.params?.[s.key];
      if (s.type === 'choice') return [s.key, s.options.some((o) => o.value === value) ? value : s.value];
      return [s.key, Number.isFinite(value) ? Math.min(s.max, Math.max(s.min, value)) : s.value];
    }));
    const name = typeof n.name === 'string' ? n.name.slice(0, 40) : CATALOG[kind].label;
    return [{ id: n.id, kind, name, x: n.x, y: n.y, params, down: n.down === true }];
  });
  return raw.edges.slice(0, 900).reduce<Design>((design, e) => {
    const known = (id: unknown) => nodes.some((n) => n.id === id);
    if (!e || !known(e.from) || !known(e.to) || connectProblem(design, e.from, e.to)) return design;
    return { ...design, edges: [...design.edges, { from: e.from, to: e.to }] };
  }, { nodes, edges: [] });
}

const encode = (design: Design): string =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(design))));

export const decode = (text: string): unknown =>
  JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0))));

export const shareUrl = (design: Design): string =>
  `${location.origin}${location.pathname}#d=${encode(design)}`;
