import { AWS, CATALOG, KINDS } from '../sim/catalog';
import type { Kind } from '../sim/types';
import { h } from './dom';
import { icon, ui } from './icons';

export function renderPalette(host: HTMLElement, add: (kind: Kind) => void) {
  const list = h('div', { class: 'palette-list' });
  const search = h('input', { type: 'search', name: 'component-search', placeholder: 'Search components', 'aria-label': 'Search components', input: () => draw(),
    keydown: (event: KeyboardEvent) => {
      if (event.key === 'Escape') { search.value = ''; draw(); search.blur(); }
      const first = matches()[0];
      if (event.key === 'Enter' && first) add(first);
    } });

  // Searching by AWS name works too, so "sqs" finds the message queue.
  const matches = () => KINDS.filter((kind) =>
    `${CATALOG[kind].label} ${AWS[kind]} ${CATALOG[kind].group}`.toLowerCase().includes(search.value.trim().toLowerCase()));

  function draw() {
    let group = '';
    list.replaceChildren(...matches().flatMap((kind) => {
      const info = CATALOG[kind];
      const heading = info.group === group ? [] : [h('h2', {}, (group = info.group))];
      return [...heading, h('button', {
        class: 'item', draggable: 'true', title: `${info.about}\nAWS: ${AWS[kind]}`, style: `--hue:${info.hue}`,
        click: () => add(kind),
        dragstart: (event: DragEvent) => event.dataTransfer?.setData('text/loadbench', kind),
      }, h('span', { class: 'chip' }, icon(kind, 16)), info.label)];
    }));
    if (!list.childElementCount) list.append(h('p', { class: 'muted' }, 'Nothing matches.'));
  }

  draw();
  host.append(h('div', { class: 'search' }, ui('search', 15), search), list);
  return { focusSearch: () => search.focus() };
}
