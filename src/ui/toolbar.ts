import { h } from './dom';
import { ui, type UiIcon } from './icons';
import { createMenu, type MenuItem } from './menu';

export interface ToolbarEvents {
  designs(): MenuItem[];
  examples(): MenuItem[];
  challenges(): MenuItem[];
  rename(name: string): void;
  togglePlay(): void;
  restart(): void;
  speed(value: number): void;
  toggleOutage(): void;
  undo(): void;
  redo(): void;
  share(): void;
  exportFile(): void;
  importFile(file: File): void;
  toggleTheme(): void;
  help(): void;
}

const button = (name: UiIcon, label: string, click: () => void, text = false): HTMLButtonElement =>
  h('button', { class: text ? 'with-icon' : 'icon-button', title: label, 'aria-label': label, click }, ui(name), ...(text ? [label] : []));

const logo = () => h('img', { src: '/favicon.svg', width: 30, height: 30, class: 'logo', alt: '' });

export function createToolbar(host: HTMLElement, events: ToolbarEvents) {
  const name = h('input', { class: 'design-name', name: 'design-name', 'aria-label': 'Design name', maxlength: 60, spellcheck: 'false',
    change: () => events.rename(name.value.trim() || 'Untitled') });
  const play = h('button', { class: 'primary icon-button', click: events.togglePlay });
  const clock = h('span', { class: 'clock' });
  const speed = h('select', { name: 'speed', 'aria-label': 'Speed', change: () => events.speed(Number(speed.value)) },
    ...[0.25, 0.5, 1, 2, 4].map((v) => h('option', { value: v }, `${v}×`)));
  speed.value = '1';
  const outage = button('power', 'Fail a zone', events.toggleOutage, true);
  const undo = button('undo', 'Undo (Ctrl+Z)', events.undo);
  const redo = button('redo', 'Redo (Ctrl+Shift+Z)', events.redo);
  const theme = button('moon', 'Dark theme', events.toggleTheme);
  const picker = h('input', { type: 'file', accept: '.json,application/json', hidden: true, change: () => {
    const file = picker.files?.[0];
    if (file) events.importFile(file);
    picker.value = '';
  } });
  const labelled = (icon: UiIcon, text: string) => h('button', { class: 'with-icon' }, ui(icon), text, ui('down', 14));

  host.append(
    h('div', { class: 'group' }, logo(), h('h1', {}, 'Loadbench')),
    h('div', { class: 'group' },
      ...createMenu(h('button', { class: 'icon-button', title: 'My designs', 'aria-label': 'My designs' }, ui('folder')), events.designs),
      name,
      ...createMenu(labelled('examples', 'Examples'), events.examples),
      ...createMenu(labelled('challenge', 'Challenges'), events.challenges)),
    h('div', { class: 'group' }, play, button('restart', 'Restart simulation', events.restart), speed, clock, outage),
    h('span', { class: 'spacer' }),
    h('div', { class: 'group' }, undo, redo,
      button('upload', 'Import from file', () => picker.click()),
      button('download', 'Export to file', events.exportFile),
      button('share', 'Copy share link', events.share),
      button('keyboard', 'Keyboard shortcuts', events.help), theme, picker),
  );

  return {
    setName(value: string) {
      if (document.activeElement !== name) name.value = value;
    },
    setRunning(running: boolean) {
      play.replaceChildren(ui(running ? 'pause' : 'play'));
      play.title = running ? 'Pause (Space)' : 'Play (Space)';
      play.setAttribute('aria-label', play.title);
    },
    setClock(text: string) {
      clock.textContent = text;
    },
    setOutage(failed: boolean) {
      outage.setAttribute('aria-pressed', String(failed));
      outage.lastChild!.textContent = failed ? 'Restore zone' : 'Fail a zone';
    },
    setHistory(canUndo: boolean, canRedo: boolean) {
      undo.disabled = !canUndo;
      redo.disabled = !canRedo;
    },
    setTheme(dark: boolean) {
      theme.replaceChildren(ui(dark ? 'sun' : 'moon'));
      theme.title = dark ? 'Light theme' : 'Dark theme';
      theme.setAttribute('aria-label', theme.title);
    },
  };
}
