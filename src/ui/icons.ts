/** Lucide icons (ISC licence), one per component plus the interface actions. */
import {
  Archive, Check, ChevronDown, CircleCheck, CircleAlert, Copy, Database, DatabaseZap, DoorOpen, Download,
  FilePlus2, FolderOpen, Gauge, Globe, Keyboard, LayoutTemplate, Lightbulb, ListOrdered, Maximize, MemoryStick,
  Minus, MonitorSmartphone, Moon, Pause, Play, Plug, Plus, Power, RadioTower, Redo2, RotateCcw, Search, Server,
  Share2, Signpost, Split, Sun, Table2, Trash2, TriangleAlert, Trophy, Undo2, Unplug, Upload, Waves, X, Zap,
  createElement, type IconNode,
} from 'lucide';
import type { Kind } from '../sim/types';

const KIND_ICONS: Record<Kind, IconNode> = {
  clients: MonitorSmartphone, dns: Signpost, cdn: Globe, gateway: DoorOpen, limiter: Gauge, balancer: Split,
  server: Server, function: Zap, breaker: Unplug, queue: ListOrdered, pubsub: RadioTower, stream: Waves,
  cache: MemoryStick, database: Database, replicas: DatabaseZap, nosql: Table2, search: Search, storage: Archive,
  external: Plug,
};

const UI_ICONS = {
  play: Play, pause: Pause, restart: RotateCcw, undo: Undo2, redo: Redo2, share: Share2, download: Download,
  upload: Upload, moon: Moon, sun: Sun, newFile: FilePlus2, trash: Trash2, copy: Copy, power: Power, close: X,
  down: ChevronDown, examples: LayoutTemplate, challenge: Trophy, keyboard: Keyboard, fit: Maximize, plus: Plus,
  minus: Minus, coach: Lightbulb, check: Check, ok: CircleCheck, bad: CircleAlert, warn: TriangleAlert,
  folder: FolderOpen, search: Search,
} satisfies Record<string, IconNode>;

export type UiIcon = keyof typeof UI_ICONS;

const make = (node: IconNode, size: number): SVGSVGElement =>
  createElement(node, { width: size, height: size, class: 'icon', 'stroke-width': 1.75, 'aria-hidden': 'true' }) as SVGSVGElement;

export const icon = (kind: Kind, size = 18): SVGSVGElement => make(KIND_ICONS[kind], size);
export const ui = (name: UiIcon, size = 17): SVGSVGElement => make(UI_ICONS[name], size);
