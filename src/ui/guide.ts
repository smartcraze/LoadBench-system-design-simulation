/** The coach and challenge card in the lower left of the canvas. */
import { CHALLENGES, check, type Challenge, type Check } from '../challenges';
import type { Advice } from '../coach';
import type { Design } from '../sim/types';
import { h } from './dom';
import { ui } from './icons';

export interface GuideEvents {
  select(nodeId: string): void;
  passed(challenge: string): void;
}

export function createGuide(host: HTMLElement, getDesign: () => Design, events: GuideEvents) {
  let challenge: Challenge | null = null;
  let results: Check[] = [];
  let shown = '';
  let open = true;

  const body = h('div', { class: 'guide-body' });
  const toggle = h('button', { class: 'guide-title', 'aria-expanded': 'true', click: () => {
    open = !open;
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  } });
  const title = h('span', {}, 'Coach');
  toggle.append(ui('coach'), title, ui('down', 14));
  const goals = h('div', { class: 'goals' });
  const advice = h('ul', {});
  body.append(goals, advice);
  host.append(h('section', { class: 'guide' }, toggle, body));

  function drawChallenge() {
    if (!challenge) return goals.replaceChildren();
    const c = challenge;
    goals.replaceChildren(
      h('h3', {}, c.name),
      h('p', { class: 'muted' }, c.brief),
      h('p', { class: 'muted' }, `${c.rps} req/s, ${c.readShare}% reads. Succeed ≥ ${c.success}%, p99 ≤ ${c.p99} ms, cost ≤ ${c.budget}.`),
      h('button', { class: 'primary', click: () => {
        results = check(getDesign(), c);
        if (results.every((r) => r.passed)) events.passed(c.name);
        drawChallenge();
      } }, 'Check my design'),
      ...results.map((r) => h('p', { class: r.passed ? 'result pass' : 'result fail' }, ui(r.passed ? 'ok' : 'bad', 15), `${r.label}: ${r.actual}`)),
      ...(results.length && results.every((r) => r.passed) ? [h('p', { class: 'result pass' }, 'Challenge passed.')] : []),
    );
  }

  return {
    start(name: string) {
      challenge = CHALLENGES.find((c) => c.name === name) ?? null;
      results = [];
      open = true;
      body.hidden = false;
      drawChallenge();
    },
    /** Old results no longer describe a design that has changed. */
    stale() {
      if (!results.length) return;
      results = [];
      drawChallenge();
    },
    update(list: Advice[]) {
      const top = list.slice(0, 3);
      const key = JSON.stringify(top);
      title.textContent = list.length ? `Coach · ${list.length} to look at` : 'Coach · all healthy';
      // Rebuilding on every tick would swallow clicks.
      if (key === shown) return;
      shown = key;
      advice.replaceChildren(...top.map((a) => h('li', { class: a.severity },
        h('button', { click: () => a.nodeId && events.select(a.nodeId) }, ui(a.severity === 'bad' ? 'bad' : 'warn', 16),
          h('span', {}, h('strong', {}, a.title), h('small', {}, a.tip))))));
    },
  };
}
