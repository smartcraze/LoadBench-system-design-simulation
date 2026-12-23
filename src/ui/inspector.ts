/** Side panel for the selected component: live numbers and its settings. */
import { AWS, CATALOG, type Setting } from '../sim/catalog';
import type { DesignNode, Frame } from '../sim/types';
import { formatRate, h } from './dom';
import { icon, ui } from './icons';

export interface InspectorEvents {
  /** `structural` marks changes that alter how the node is drawn. */
  param(key: string, value: number | string, structural: boolean): void;
  rename(name: string): void;
  toggleDown(): void;
  duplicate(): void;
  remove(): void;
  close(): void;
}

function field(setting: Setting, node: DesignNode, events: InspectorEvents): HTMLElement {
  const current = node.params[setting.key] ?? setting.value;
  if (setting.type === 'choice') {
    const help = h('p', { class: 'muted' });
    const describe = (value: string) => {
      help.textContent = setting.options.find((o) => o.value === value)?.help ?? '';
    };
    const select = h('select', {
      change: () => {
        describe(select.value);
        events.param(setting.key, select.value, false);
      },
    }, ...setting.options.map((o) => h('option', { value: o.value }, o.label)));
    select.value = String(current);
    describe(select.value);
    return h('label', { class: 'field' }, h('span', {}, setting.label), select, help);
  }
  const output = h('output', {}, `${current} ${setting.unit}`);
  const input = h('input', {
    type: 'range', min: setting.min, max: setting.max, step: setting.step,
    input: () => {
      output.textContent = `${input.value} ${setting.unit}`;
      events.param(setting.key, Number(input.value), false);
    },
    change: () => events.param(setting.key, Number(input.value), setting.key === 'instances'),
  });
  input.value = String(current);
  return h('label', { class: 'field' }, h('span', {}, setting.label, output), input, h('p', { class: 'muted' }, setting.help));
}

export function createInspector(host: HTMLElement, events: InspectorEvents) {
  let stats: HTMLElement | null = null;
  let shown: DesignNode | null = null;

  function render(node: DesignNode | null) {
    const scroll = shown && node?.id === shown.id ? host.scrollTop : 0;
    shown = node;
    host.hidden = !node;
    if (!node) return host.replaceChildren();
    const info = CATALOG[node.kind];
    stats = h('dl', { class: 'stats' });
    const name = h('input', { class: 'name', maxlength: 40, 'aria-label': 'Name', change: () => events.rename(name.value.trim() || info.label) });
    name.value = node.name;
    host.replaceChildren(
      h('header', { style: `--hue:${info.hue}` }, icon(node.kind, 22), name, h('button', { class: 'icon-button', title: 'Close (Esc)', 'aria-label': 'Close', click: events.close }, ui('close'))),
      h('p', { class: 'muted' }, info.about),
      h('p', { class: 'aws' }, `AWS: ${AWS[node.kind]}`),
      stats,
      ...info.settings.map((setting) => field(setting, node, events)),
      h('div', { class: 'actions' },
        h('button', { class: 'with-icon', click: events.toggleDown }, ui('power', 15), node.down ? 'Bring back up' : 'Take it down'),
        h('button', { class: 'with-icon', click: events.duplicate }, ui('copy', 15), 'Duplicate'),
        h('button', { class: 'with-icon danger', click: events.remove }, ui('trash', 15), 'Delete'),
      ),
    );
    host.scrollTop = scroll;
  }

  function update(frame: Frame) {
    const stat = shown && frame.nodes[shown.id];
    if (!shown || !stat || !stats) return;
    const rows: [string, string][] = [['Incoming', formatRate(stat.incoming)]];
    if (shown.kind !== 'clients') {
      if (Number.isFinite(stat.capacity)) {
        rows.push(['Capacity', formatRate(stat.capacity)], ['Busy', `${Math.round(stat.busy * 100)}%`]);
      }
      rows.push(['Waiting', String(Math.round(stat.queued))], ['Refused', formatRate(stat.refused)]);
    }
    if (stat.note) rows.push(['Status', stat.note]);
    stats.replaceChildren(...rows.map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value))));
  }

  return { render, update };
}
