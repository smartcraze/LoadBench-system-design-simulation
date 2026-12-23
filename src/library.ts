/** The user's saved designs, kept in localStorage. */
import { decode, EMPTY, sanitize } from './design';
import type { Design } from './sim/types';

export interface Saved {
  readonly id: string;
  readonly name: string;
  readonly design: Design;
}

export interface Library {
  readonly current: string;
  readonly items: readonly Saved[];
  /** Names of challenges that have been passed. */
  readonly passed: readonly string[];
}

const KEY = 'loadbench:library';
const OLD_KEY = 'loadbench:design';

export const newId = (): string => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function uniqueName(library: Library, wanted: string): string {
  const taken = new Set(library.items.map((item) => item.name));
  let name = wanted;
  for (let i = 2; taken.has(name); i++) name = `${wanted} ${i}`;
  return name;
}

export const currentOf = (library: Library): Saved =>
  library.items.find((item) => item.id === library.current) ?? library.items[0];

/** Adds a design and switches to it. An untouched empty design is reused. */
export function addDesign(library: Library, name: string, design: Design): Library {
  const rest = library.items.filter((item) => item.id !== library.current || item.design.nodes.length > 0);
  const item = { id: newId(), name: uniqueName({ ...library, items: rest }, name), design };
  return { ...library, current: item.id, items: [item, ...rest] };
}

export function updateCurrent(library: Library, change: Partial<Omit<Saved, 'id'>>): Library {
  const id = currentOf(library).id;
  return { ...library, items: library.items.map((item) => (item.id === id ? { ...item, ...change } : item)) };
}

export function removeDesign(library: Library, id: string): Library {
  const items = library.items.filter((item) => item.id !== id);
  if (!items.length) return addDesign({ ...library, items }, 'Untitled', EMPTY);
  return { ...library, items, current: library.current === id ? items[0].id : library.current };
}

export function persist(library: Library): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(library));
    return true;
  } catch (error) {
    console.warn('Could not save designs', error);
    return false;
  }
}

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch (error) {
    console.warn('Could not read saved designs', error);
    return null;
  }
}

function stored(): Library {
  const raw = read(KEY) as { current?: unknown; items?: unknown; passed?: unknown } | null;
  const items: Saved[] = Array.isArray(raw?.items)
    ? raw.items.flatMap((item) => (item && typeof item.id === 'string'
      ? [{ id: item.id, name: String(item.name ?? 'Untitled').slice(0, 60), design: sanitize(item.design) }]
      : []))
    : [];
  const passed = Array.isArray(raw?.passed) ? raw.passed.filter((p): p is string => typeof p === 'string') : [];
  return { current: String(raw?.current ?? ''), items, passed };
}

/** Loads saved designs. A shared link is added as a new one, never overwriting. */
export function loadLibrary(starter: () => Design): Library {
  let library = stored();
  if (!library.items.length) {
    const old = read(OLD_KEY);
    library = addDesign(library, old ? 'My design' : 'First design', old ? sanitize(old) : starter());
  }
  if (location.hash.startsWith('#d=')) {
    try {
      library = addDesign(library, 'Shared design', sanitize(decode(location.hash.slice(3))));
    } catch (error) {
      console.warn('The shared link could not be read', error);
    }
    history.replaceState(null, '', location.pathname);
  }
  return library;
}
