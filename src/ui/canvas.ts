/** Infinite pan/zoom SVG canvas holding the components and their connections. */
import { NODE_H, NODE_W, PAD_RX, PAD_Y } from '../design';
import { CATALOG } from '../sim/catalog';
import { edgeKey } from '../sim/engine';
import type { Design, DesignNode, Frame, Kind } from '../sim/types';
import { formatRate, h, s } from './dom';
import { icon, ui } from './icons';
import { setGauge } from './iso';
import { buildModel, type ModelState } from './models';

export type Selection = { type: 'node'; id: string } | { type: 'edge'; from: string; to: string } | null;

export interface CanvasEvents {
  select(selection: Selection): void;
  move(id: string, x: number, y: number): void;
  moveStart(): void;
  moveEnd(): void;
  connect(from: string, to: string): void;
  drop(kind: Kind, x: number, y: number): void;
  example(): void;
}

interface NodeView { group: SVGGElement; detail: SVGTextElement; model: SVGGElement; meter: SVGRectElement; shape: string; fill: number }
interface EdgeView { line: SVGPathElement; flow: SVGPathElement; hit: SVGPathElement; label: SVGTextElement }

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 3;

function curve(x1: number, y1: number, x2: number, y2: number): string {
  const bend = Math.max(48, Math.abs(x2 - x1) / 2);
  return `M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
}

export function createCanvas(host: HTMLElement, events: CanvasEvents) {
  // Isometric floor: two sets of parallel lines at 30 degrees.
  const grid = s('pattern', { id: 'grid', width: 83.14, height: 48, patternUnits: 'userSpaceOnUse' },
    s('path', { d: 'M0 0L83.14 48M0 48L83.14 0', class: 'floor' }));
  const edgeLayer = s('g');
  const nodeLayer = s('g');
  const ghost = s('path', { class: 'ghost' });
  const world = s('g', {}, edgeLayer, nodeLayer, ghost);
  const svg = s('svg', { class: 'canvas' }, s('defs', {}, grid), s('rect', { width: '100%', height: '100%', fill: 'url(#grid)' }), world);
  const zoomLabel = h('button', { title: 'Reset to 100%', click: () => zoomTo(1) }, '100%');
  const hint = h('div', { class: 'empty' },
    h('h2', {}, 'Design your first system'),
    h('p', {}, 'Drag a component from the left, then connect two by pulling from the dot on its right.'),
    h('button', { class: 'primary', click: () => events.example() }, 'Start from an example'));
  host.append(svg, hint, h('div', { class: 'zoom' },
    h('button', { class: 'icon-button', title: 'Zoom out', 'aria-label': 'Zoom out', click: () => zoomTo(view.k / 1.25) }, ui('minus')),
    zoomLabel,
    h('button', { class: 'icon-button', title: 'Zoom in', 'aria-label': 'Zoom in', click: () => zoomTo(view.k * 1.25) }, ui('plus')),
    h('button', { class: 'icon-button', title: 'Fit everything (F)', 'aria-label': 'Fit everything', click: () => fit() }, ui('fit')),
  ));

  let view = { x: 80, y: 200, k: 1 };
  let design: Design = { nodes: [], edges: [] };
  const nodes = new Map<string, NodeView>();
  const edges = new Map<string, EdgeView>();

  const applyView = () => {
    const transform = `translate(${view.x} ${view.y}) scale(${view.k})`;
    world.setAttribute('transform', transform);
    grid.setAttribute('patternTransform', transform);
    zoomLabel.textContent = `${Math.round(view.k * 100)}%`;
  };

  /** Zooms so the given screen point stays put (defaults to the middle). */
  function zoomTo(k: number, sx = svg.clientWidth / 2, sy = svg.clientHeight / 2) {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));
    view = { k: next, x: sx - ((sx - view.x) * next) / view.k, y: sy - ((sy - view.y) * next) / view.k };
    applyView();
  }

  function fit() {
    if (!design.nodes.length) return;
    const left = Math.min(...design.nodes.map((n) => n.x));
    const top = Math.min(...design.nodes.map((n) => n.y));
    const width = Math.max(...design.nodes.map((n) => n.x)) + NODE_W - left;
    const height = Math.max(...design.nodes.map((n) => n.y)) + NODE_H - top;
    const k = Math.min(1.25, Math.max(MIN_ZOOM, Math.min((svg.clientWidth - 80) / width, (svg.clientHeight - 100) / height)));
    view = { k, x: (svg.clientWidth - width * k) / 2 - left * k, y: (svg.clientHeight - height * k) / 2 - top * k };
    applyView();
  }

  const toWorld = (clientX: number, clientY: number) => {
    const box = svg.getBoundingClientRect();
    return { x: (clientX - box.left - view.x) / view.k, y: (clientY - box.top - view.y) / view.k };
  };

  const center = () => {
    const box = svg.getBoundingClientRect();
    return toWorld(box.left + box.width / 2, box.top + box.height / 2);
  };

  /** Follows the pointer until it is released. */
  function drag(start: PointerEvent, onMove: (e: PointerEvent) => void, onEnd?: (e: PointerEvent) => void) {
    svg.setPointerCapture(start.pointerId);
    const end = (e: PointerEvent) => {
      svg.removeEventListener('pointermove', onMove);
      svg.removeEventListener('pointerup', end);
      svg.removeEventListener('pointercancel', end);
      onEnd?.(e);
    };
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
  }

  svg.addEventListener('pointerdown', (event) => {
    const target = event.target as Element;
    const id = target.closest<SVGGElement>('[data-node]')?.dataset.node;
    const node = design.nodes.find((n) => n.id === id);
    const edge = target.closest<SVGElement>('[data-edge]')?.dataset.edge;

    if (node && target.classList.contains('port-out')) {
      const from = { x: node.x + NODE_W / 2 + PAD_RX, y: node.y + PAD_Y };
      drag(event, (e) => {
        const to = toWorld(e.clientX, e.clientY);
        ghost.setAttribute('d', curve(from.x, from.y, to.x, to.y));
      }, (e) => {
        ghost.setAttribute('d', '');
        const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<SVGGElement>('[data-node]')?.dataset.node;
        if (over) events.connect(node.id, over);
      });
    } else if (node && event.button === 0) {
      events.select({ type: 'node', id: node.id });
      const origin = toWorld(event.clientX, event.clientY);
      let moved = false;
      drag(event, (e) => {
        const at = toWorld(e.clientX, e.clientY);
        const dx = at.x - origin.x;
        const dy = at.y - origin.y;
        if (!moved && Math.hypot(dx, dy) < 3) return;
        if (!moved) events.moveStart();
        moved = true;
        events.move(node.id, Math.round(node.x + dx), Math.round(node.y + dy));
      }, () => moved && events.moveEnd());
    } else if (edge) {
      const [from, to] = edge.split('>');
      events.select({ type: 'edge', from, to });
    } else {
      const start = { ...view, px: event.clientX, py: event.clientY };
      let moved = false;
      drag(event, (e) => {
        moved ||= Math.hypot(e.clientX - start.px, e.clientY - start.py) > 3;
        view = { ...view, x: start.x + e.clientX - start.px, y: start.y + e.clientY - start.py };
        applyView();
      }, () => !moved && events.select(null));
    }
  });

  svg.addEventListener('wheel', (event) => {
    event.preventDefault();
    // Sideways or shift scrolling pans; a plain wheel or a pinch zooms.
    if (!event.ctrlKey && (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY))) {
      view = { ...view, x: view.x - (event.deltaX || event.deltaY), y: view.y - (event.shiftKey ? 0 : event.deltaY) };
      applyView();
      return;
    }
    const box = svg.getBoundingClientRect();
    const speed = event.ctrlKey ? 0.01 : 0.0015;
    zoomTo(view.k * Math.exp(-event.deltaY * speed), event.clientX - box.left, event.clientY - box.top);
  }, { passive: false });

  svg.addEventListener('dragover', (event) => event.preventDefault());
  svg.addEventListener('drop', (event) => {
    event.preventDefault();
    const kind = event.dataTransfer?.getData('text/loadbench') ?? '';
    if (!Object.hasOwn(CATALOG, kind)) return;
    const at = toWorld(event.clientX, event.clientY);
    events.drop(kind as Kind, at.x - NODE_W / 2, at.y - NODE_H / 2);
  });

  function draw(view_: NodeView, kind: Kind, state: ModelState) {
    const shape = `${state.level}:${state.open}:${state.count}`;
    if (view_.shape === shape) return;
    view_.shape = shape;
    view_.model.replaceChildren(...buildModel(kind, state));
    for (const gauge of view_.model.querySelectorAll<SVGGElement>('.gauge')) setGauge(gauge, view_.fill);
  }

  function nodeView(node: DesignNode): NodeView {
    const detail = s('text', { x: 36, y: 33, class: 'detail' });
    const glyph = icon(node.kind, 18);
    glyph.setAttribute('x', '11');
    glyph.setAttribute('y', '13');
    const count = Number(node.params.instances ?? 1);
    const model = s('g', { class: 'model', transform: `translate(${NODE_W / 2} ${PAD_Y})` });
    const meter = s('rect', { x: 10, y: 38, width: 0, height: 3, rx: 1.5, class: 'meter' });
    const disc = { cx: NODE_W / 2, rx: PAD_RX, ry: PAD_RX * 0.55 };
    const group = s('g', { 'data-node': node.id, class: 'node', style: `--hue:${CATALOG[node.kind].hue}` },
      s('ellipse', { ...disc, cy: PAD_Y + 6, class: 'pad-edge' }),
      s('ellipse', { ...disc, cy: PAD_Y, class: 'pad' }),
      model,
      s('rect', { width: NODE_W, height: 42, rx: 10, class: 'card' }),
      glyph,
      s('text', { x: 36, y: 18, class: 'name' }, node.name.length > 20 ? `${node.name.slice(0, 19)}…` : node.name),
      detail,
      meter,
      s('circle', { cx: NODE_W - 13, cy: 13, r: 3.5, class: 'health' }),
      ...(count > 1 ? [s('text', { x: NODE_W - 9, y: 33, class: 'count' }, `×${count}`)] : []),
      ...(node.kind === 'clients' ? [] : [s('circle', { cx: NODE_W / 2 - PAD_RX, cy: PAD_Y, r: 4, class: 'port-in' })]),
      s('circle', { cx: NODE_W / 2 + PAD_RX, cy: PAD_Y, r: 7, class: 'port-out' }),
    );
    const view_: NodeView = { group, detail, model, meter, shape: '', fill: 0 };
    draw(view_, node.kind, { level: 0, open: false, count });
    return view_;
  }

  function place() {
    const byId = new Map(design.nodes.map((n) => [n.id, n]));
    for (const node of design.nodes) nodes.get(node.id)?.group.setAttribute('transform', `translate(${node.x} ${node.y})`);
    for (const edge of design.edges) {
      const a = byId.get(edge.from)!;
      const b = byId.get(edge.to)!;
      const view_ = edges.get(edgeKey(edge.from, edge.to))!;
      const x1 = a.x + NODE_W / 2 + PAD_RX;
      const x2 = b.x + NODE_W / 2 - PAD_RX;
      const d = curve(x1, a.y + PAD_Y, x2, b.y + PAD_Y);
      for (const path of [view_.line, view_.flow, view_.hit]) path.setAttribute('d', d);
      view_.label.setAttribute('x', String((x1 + x2) / 2));
      view_.label.setAttribute('y', String((a.y + b.y) / 2 + PAD_Y - 9));
    }
  }

  /** Rebuilds the drawing. Use `reposition` while only coordinates change. */
  function render(next: Design, selection: Selection) {
    design = next;
    nodes.clear();
    edges.clear();
    hint.hidden = design.nodes.length > 0;
    edgeLayer.replaceChildren(...design.edges.map((edge) => {
      const key = edgeKey(edge.from, edge.to);
      const view_: EdgeView = {
        line: s('path', { class: 'wire' }),
        flow: s('path', { class: 'flow' }),
        hit: s('path', { class: 'hit' }),
        label: s('text', { class: 'rate' }),
      };
      edges.set(key, view_);
      const selected = selection?.type === 'edge' && edgeKey(selection.from, selection.to) === key;
      return s('g', { 'data-edge': key, class: selected ? 'edge selected' : 'edge' }, view_.line, view_.flow, view_.hit, view_.label);
    }));
    nodeLayer.replaceChildren(...design.nodes.map((node) => {
      const view_ = nodeView(node);
      view_.group.classList.toggle('selected', selection?.type === 'node' && selection.id === node.id);
      view_.group.classList.toggle('down', node.down === true);
      nodes.set(node.id, view_);
      return view_.group;
    }));
    place();
  }

  function reposition(next: Design) {
    design = next;
    place();
  }

  function update(frame: Frame) {
    for (const node of design.nodes) {
      const view_ = nodes.get(node.id);
      const stat = frame.nodes[node.id];
      if (!view_ || !stat) continue;
      // A limiter running near its rate is doing its job; only refusals count against it.
      const strain = node.kind === 'limiter' ? 0 : stat.busy;
      const hot = node.down || stat.refused >= 1 || strain > 0.9;
      view_.group.dataset.health = hot ? 'bad' : strain > 0.7 ? 'warn' : 'good';
      const busy = node.kind === 'clients' || !Number.isFinite(stat.capacity) ? formatRate(stat.incoming) : `${Math.round(stat.busy * 100)}% busy`;
      view_.detail.textContent = stat.note || busy;
      draw(view_, node.kind, {
        level: stat.busy > 0.01 ? Math.min(4, Math.ceil(stat.busy * 4)) : 0,
        open: stat.note === 'circuit open',
        count: stat.instances,
      });
      // Eased so the level rises and falls instead of jumping.
      view_.fill += (stat.fill - view_.fill) * 0.3;
      view_.meter.setAttribute('width', String(view_.fill * (NODE_W - 20)));
      for (const gauge of view_.model.querySelectorAll<SVGGElement>('.gauge')) setGauge(gauge, view_.fill);
    }
    for (const [key, view_] of edges) {
      const rate = frame.flows[key] ?? 0;
      view_.label.textContent = rate >= 0.5 ? formatRate(rate) : '';
      view_.flow.style.display = rate >= 0.5 ? '' : 'none';
      // Busier links have faster dashes.
      view_.flow.style.animationDuration = `${Math.max(0.25, 2 - Math.log10(rate + 1) * 0.45)}s`;
    }
  }

  applyView();
  return { render, reposition, update, fit, center, zoomBy: (factor: number) => zoomTo(view.k * factor), setPaused: (paused: boolean) => svg.classList.toggle('paused', paused) };
}
