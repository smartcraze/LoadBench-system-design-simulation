import { CHALLENGES } from './challenges';
import { costOf, diagnose } from './coach';
import { connectProblem, EMPTY, makeNode, NODE_H, NODE_W, removeEdge, removeNode, sanitize, shareUrl, updateNode } from './design';
import { addDesign, currentOf, loadLibrary, persist, removeDesign, updateCurrent } from './library';
import { PRESETS } from './presets';
import { createSimulation } from './sim/engine';
import type { Design, Kind } from './sim/types';
import './style.css';
import { createCanvas, type Selection } from './ui/canvas';
import { h } from './ui/dom';
import { createGuide } from './ui/guide';
import { createInspector } from './ui/inspector';
import { createMetrics } from './ui/metrics';
import { renderPalette } from './ui/palette';
import { createToolbar } from './ui/toolbar';

const TICK = 0.1;
const HISTORY_LIMIT = 100;
const THEME_KEY = 'loadbench:theme';
const STARTER = 'Uneven fleet behind a balancer';
const $ = (id: string) => document.getElementById(id)!;

let library = loadLibrary(PRESETS[STARTER]);
let design: Design = currentOf(library).design;
let selection: Selection = null;
let past: Design[] = [];
let future: Design[] = [];
/** Setting being dragged, so one slider movement is one undo step. */
let editing = '';
let simulation = createSimulation();
let frame = simulation.step(design, TICK);
let running = true;
let speed = 1;
let outage = false;

const metrics = createMetrics($('metrics'));

const canvas = createCanvas($('stage'), {
  select: (next) => {
    selection = next;
    refresh();
  },
  moveStart: () => remember(),
  move: (id, x, y) => {
    design = updateNode(design, id, { x, y });
    canvas.reposition(design);
  },
  moveEnd: () => save(),
  connect: (from, to) => {
    const problem = connectProblem(design, from, to);
    if (problem) return toast(problem);
    commit({ ...design, edges: [...design.edges, { from, to }] });
  },
  drop: (kind, x, y) => add(kind, x, y),
  example: () => openExample(STARTER),
});

const selectedNode = () =>
  selection?.type === 'node' ? (design.nodes.find((n) => n.id === (selection as { id: string }).id) ?? null) : null;

const inspector = createInspector($('inspector'), {
  param: (key, value, structural) => {
    const node = selectedNode();
    if (!node) return;
    if (node.params[key] !== value) {
      if (editing !== `${node.id}:${key}`) remember();
      editing = `${node.id}:${key}`;
      design = updateNode(design, node.id, { params: { ...node.params, [key]: value } });
      save();
    }
    if (structural) canvas.render(design, selection);
  },
  rename: (name) => edit((id) => updateNode(design, id, { name })),
  toggleDown: () => edit((id) => updateNode(design, id, { down: !selectedNode()?.down })),
  duplicate,
  remove: removeSelected,
  close: () => {
    selection = null;
    refresh();
  },
});

const toolbar = createToolbar($('toolbar'), {
  designs: () => [
    { label: 'New design', icon: 'newFile', action: () => openDesign(addDesign(library, 'Untitled', EMPTY)) },
    ...library.items.map((item) => ({
      label: item.name,
      hint: `${item.design.nodes.length} components`,
      icon: item.id === library.current ? 'check' as const : 'folder' as const,
      checked: item.id === library.current,
      action: () => openDesign({ ...library, current: item.id }),
      remove: () => deleteDesign(item.id),
    })),
  ],
  examples: () => Object.keys(PRESETS).map((name) => ({ label: name, icon: 'examples', action: () => openExample(name) })),
  challenges: () => CHALLENGES.map((c) => ({
    label: c.name,
    hint: c.brief,
    icon: library.passed.includes(c.name) ? 'ok' : 'challenge',
    action: () => guide.start(c.name),
  })),
  rename: (name) => {
    library = updateCurrent(library, { name });
    save();
    toolbar.setName(name);
  },
  togglePlay,
  restart,
  speed: (value) => { speed = value; },
  toggleOutage: () => {
    outage = !outage;
    toolbar.setOutage(outage);
  },
  undo,
  redo,
  share,
  exportFile,
  importFile,
  toggleTheme: () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
  help: () => help.showModal(),
});

const guide = createGuide($('stage'), () => design, {
  select: (id) => {
    selection = { type: 'node', id };
    refresh();
  },
  passed: (name) => {
    if (library.passed.includes(name)) return;
    library = { ...library, passed: [...library.passed, name] };
    save();
  },
});

const palette = renderPalette($('palette'), addAtCenter);

const SHORTCUTS: [string, string][] = [
  ['Space', 'Play or pause'], ['/', 'Search components'], ['F', 'Fit everything'], ['+ and −', 'Zoom'],
  ['Ctrl Z', 'Undo'], ['Ctrl Shift Z', 'Redo'], ['Ctrl D', 'Duplicate'], ['Delete', 'Remove selection'], ['Esc', 'Deselect'],
];
const help = h('dialog', { class: 'help', 'aria-label': 'Keyboard shortcuts' },
  h('h2', {}, 'Keyboard shortcuts'),
  h('dl', {}, ...SHORTCUTS.map(([keys, what]) => h('div', {}, h('dt', {}, what), h('dd', {}, h('kbd', {}, keys))))),
  h('form', { method: 'dialog' }, h('button', { class: 'primary' }, 'Done')));
document.body.append(help);

let saveFailed = false;
function save() {
  library = updateCurrent(library, { design });
  const saved = persist(library);
  if (!saved && !saveFailed) toast('Your browser is not letting the app save. Export to keep your work.');
  saveFailed = !saved;
}

function remember() {
  past = [...past, design].slice(-HISTORY_LIMIT);
  future = [];
  editing = '';
  guide.stale();
  toolbar.setHistory(true, false);
}

function refresh() {
  canvas.render(design, selection);
  inspector.render(selectedNode());
  toolbar.setName(currentOf(library).name);
  toolbar.setHistory(past.length > 0, future.length > 0);
  draw();
}

function commit(next: Design) {
  remember();
  design = next;
  save();
  refresh();
}

function edit(change: (id: string) => Design) {
  const node = selectedNode();
  if (node) commit(change(node.id));
}

function add(kind: Kind, x: number, y: number) {
  const node = makeNode(design, kind, x, y);
  selection = { type: 'node', id: node.id };
  commit({ ...design, nodes: [...design.nodes, node] });
}

function addAtCenter(kind: Kind) {
  const middle = canvas.center();
  let x = middle.x - NODE_W / 2;
  let y = middle.y - NODE_H / 2;
  // Step aside so repeated clicks do not stack components on top of each other.
  while (design.nodes.some((n) => Math.abs(n.x - x) < 40 && Math.abs(n.y - y) < 40)) {
    x += 48;
    y += 48;
  }
  add(kind, x, y);
}

function duplicate() {
  const node = selectedNode();
  if (!node) return;
  const copy = makeNode(design, node.kind, node.x + 40, node.y + 90, node.params);
  selection = { type: 'node', id: copy.id };
  commit({ ...design, nodes: [...design.nodes, copy] });
}

function removeSelected() {
  if (!selection) return;
  const next = selection.type === 'node' ? removeNode(design, selection.id) : removeEdge(design, selection.from, selection.to);
  selection = null;
  commit(next);
}

/** Moves one step through history in either direction. */
function travel(from: Design[], to: Design[]): boolean {
  const next = from.pop();
  if (!next) return false;
  to.push(design);
  design = next;
  editing = '';
  selection = null;
  guide.stale();
  save();
  refresh();
  return true;
}

function undo() {
  travel(past, future);
}

function redo() {
  travel(future, past);
}

/** Switches to the current design of an updated library. History does not carry over. */
function openDesign(next: typeof library) {
  library = next;
  design = currentOf(library).design;
  past = [];
  future = [];
  editing = '';
  selection = null;
  guide.stale();
  save();
  refresh();
  restart();
  canvas.fit();
}

/** Examples open as their own design, so nothing you have built is overwritten. */
function openExample(name: string) {
  openDesign(addDesign(library, name, PRESETS[name]()));
}

function deleteDesign(id: string) {
  const before = library;
  openDesign(removeDesign(library, id));
  toast('Design deleted', { label: 'Undo', run: () => openDesign({ ...before, current: id }) });
}

function restart() {
  simulation = createSimulation();
  metrics.reset();
  advance();
}

function draw() {
  canvas.update(frame);
  inspector.update(frame);
  guide.update(diagnose(design, frame));
  toolbar.setClock(`${frame.time.toFixed(1)} s · cost ${costOf(design, frame)}`);
}

function advance() {
  frame = simulation.step(design, TICK, { outage });
  metrics.update(frame.totals);
  draw();
}

function togglePlay() {
  running = !running;
  toolbar.setRunning(running);
  canvas.setPaused(!running);
}

function toast(message: string, action?: { label: string; run(): void }) {
  document.querySelector('.toast')?.remove();
  const note = h('div', { class: 'toast', role: 'status' }, message);
  if (action) note.append(h('button', { click: () => { note.remove(); action.run(); } }, action.label));
  document.body.append(note);
  setTimeout(() => note.remove(), action ? 6000 : 2500);
}

async function share() {
  const url = shareUrl(design);
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  } catch (error) {
    console.warn('Clipboard unavailable', error);
    window.prompt('Copy this link', url);
  }
}

function exportFile() {
  const { name } = currentOf(library);
  const url = URL.createObjectURL(new Blob([JSON.stringify({ name, ...design }, null, 2)], { type: 'application/json' }));
  h('a', { href: url, download: `${name.replace(/[^\w-]+/g, '-').toLowerCase()}.json` }).click();
  URL.revokeObjectURL(url);
}

async function importFile(file: File) {
  try {
    const data = JSON.parse(await file.text());
    const imported = sanitize(data);
    if (!imported.nodes.length) return toast('That file has no components in it.');
    openDesign(addDesign(library, String(data.name ?? 'Imported design').slice(0, 60), imported));
  } catch (error) {
    console.warn('Import failed', error);
    toast('That file is not a Loadbench design.');
  }
}

function setTheme(theme: string) {
  document.documentElement.dataset.theme = theme;
  toolbar.setTheme(theme === 'dark');
  localStorage.setItem(THEME_KEY, theme);
}

window.addEventListener('keydown', (event) => {
  if ((event.target as Element).matches('input, select, textarea') || help.open) return;
  const command = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (key === 'delete' || key === 'backspace') removeSelected();
  else if (command && key === 'z') (event.shiftKey ? redo : undo)();
  else if (command && key === 'y') redo();
  else if (command && key === 'd') duplicate();
  else if (command) return;
  else if (key === ' ' && !(event.target as Element).matches('button')) togglePlay();
  else if (key === '/') palette.focusSearch();
  else if (key === 'f') canvas.fit();
  else if (key === '+' || key === '=') canvas.zoomBy(1.25);
  else if (key === '-') canvas.zoomBy(0.8);
  else if (key === '?') help.showModal();
  else if (key === 'escape') { selection = null; refresh(); }
  else return;
  event.preventDefault();
});

let last = performance.now();
let owed = 0;
function loop(now: number) {
  // Capped so a background tab does not replay minutes of traffic at once.
  if (running) owed += Math.min(0.25, (now - last) / 1000) * speed;
  last = now;
  while (owed >= TICK) {
    advance();
    owed -= TICK;
  }
  requestAnimationFrame(loop);
}

setTheme(localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light');
toolbar.setRunning(running);
toolbar.setOutage(outage);
save();
refresh();
canvas.fit();
requestAnimationFrame(loop);
