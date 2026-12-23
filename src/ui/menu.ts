/** A button that opens a list of actions, using the native popover. */
import { h } from './dom';
import { ui, type UiIcon } from './icons';

export interface MenuItem {
  readonly label: string;
  readonly hint?: string;
  readonly icon?: UiIcon;
  readonly checked?: boolean;
  action(): void;
  remove?(): void;
}

let count = 0;

export function createMenu(trigger: HTMLButtonElement, items: () => MenuItem[]): HTMLElement[] {
  const panel = h('div', { id: `menu-${++count}`, class: 'menu', popover: 'auto' });
  trigger.setAttribute('popovertarget', panel.id);
  panel.addEventListener('beforetoggle', (event) => {
    if ((event as ToggleEvent).newState !== 'open') return;
    panel.replaceChildren(...items().map((item) => h('div', { class: 'menu-row' },
      h('button', { class: item.checked ? 'menu-item current' : 'menu-item', click: () => { panel.hidePopover(); item.action(); } },
        ui(item.icon ?? 'check'),
        h('span', {}, h('strong', {}, item.label), ...(item.hint ? [h('small', {}, item.hint)] : []))),
      ...(item.remove
        ? [h('button', { class: 'icon-button', title: `Delete ${item.label}`, 'aria-label': `Delete ${item.label}`, click: () => { panel.hidePopover(); item.remove!(); } }, ui('trash', 15))]
        : []),
    )));
    const at = trigger.getBoundingClientRect();
    panel.style.top = `${at.bottom + 6}px`;
    panel.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - 328))}px`;
  });
  return [trigger, panel];
}
