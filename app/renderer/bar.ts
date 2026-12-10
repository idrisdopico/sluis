import type { BarUpdate, SluisBridge } from '../bridge';
import { barView, clockText } from '../bar-model';
import type { BarPill, BarView } from '../bar-model';
import type { Battery } from '../battery';

function bridge(): SluisBridge {
  const value: unknown = Reflect.get(window, 'sluis');
  if (typeof value !== 'object' || value === null) throw new Error('The Sluis bridge is missing.');
  // Safe: preload.ts exposes exactly a SluisBridge under this name.
  return value as SluisBridge;
}

const sluis = bridge();

const SVG = 'http://www.w3.org/2000/svg';
// The room between a capsule and the screen edge, and between a capsule and the notch.
const EDGE = 8;
const NOTCH_GAP = 6;
const CLOCK_MS = 10000;

const bar = document.getElementById('bar') as HTMLElement;
const left = document.getElementById('left') as HTMLElement;
const right = document.getElementById('right') as HTMLElement;
const tabs = document.getElementById('tabs') as HTMLElement;
const attention = document.getElementById('attention') as HTMLElement;
const battery = document.getElementById('battery') as HTMLElement;
const date = document.getElementById('date') as HTMLElement;
const time = document.getElementById('time') as HTMLElement;

let last: BarUpdate | undefined;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function svgNode(tag: string, attributes: Record<string, string>): SVGElement {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function pillNode(pill: BarPill): HTMLButtonElement {
  const button = element('button', pill.current ? 'pill current' : 'pill');
  button.type = 'button';
  button.dataset.status = pill.status;
  if (pill.current) button.setAttribute('aria-current', 'true');
  button.append(element('span', 'dot'), element('span', 'key', pill.ticket));
  if (pill.title !== undefined) button.append(element('span', 'title', pill.title));
  if (pill.note !== undefined) button.append(element('span', 'note', pill.note));
  button.addEventListener('click', () => {
    if (!pill.current) void sluis.open(pill.ticket);
  });
  return button;
}

function moreNode(more: NonNullable<BarView['more']>): HTMLButtonElement {
  const button = element('button', 'pill more');
  button.type = 'button';
  button.dataset.status = more.status;
  button.setAttribute('aria-label', `${more.count} more tabs, open the panel`);
  button.append(element('span', 'dot'), element('span', 'key', `+${more.count}`));
  button.addEventListener('click', () => sluis.showPanel());
  return button;
}

function attentionNode(item: NonNullable<BarView['attention']>): HTMLButtonElement {
  const button = element('button', 'pill');
  button.type = 'button';
  button.dataset.status = item.status;
  button.append(element('span', 'key', item.ticket), element('span', 'note', item.note));
  button.addEventListener('click', () => void sluis.open(item.ticket));
  return button;
}

function batteryNodes(level: Battery): Node[] {
  const icon = svgNode('svg', { width: '24', height: '12', viewBox: '0 0 24 12', 'aria-hidden': 'true' });
  icon.append(
    svgNode('rect', { class: 'case', x: '0.75', y: '0.75', width: '20', height: '10.5', rx: '3' }),
    svgNode('rect', { class: 'level', x: '2.5', y: '2.5', width: String((16.5 * level.percent) / 100), height: '7', rx: '1.5' }),
    svgNode('path', { class: 'case', d: 'M22.5 4v4' }),
  );
  if (level.charging) icon.append(svgNode('path', { class: 'bolt', d: 'M11.5 1.5 7.5 6.5h3l-1 4 4-5h-3z' }));
  const label = element('span', '', `${level.percent}%`);
  label.setAttribute('aria-label', `Battery ${level.percent}%${level.charging ? ', charging' : ''}`);
  return [label, icon];
}

function placeCapsules(update: BarUpdate): void {
  bar.className = `bar ${update.layout.kind}`;
  if (update.layout.kind === 'notch') {
    left.style.width = `${update.layout.left - EDGE - NOTCH_GAP}px`;
    right.style.width = `${update.layout.right - EDGE - NOTCH_GAP}px`;
  } else {
    left.style.width = '';
    right.style.width = '';
  }
}

function draw(update: BarUpdate): void {
  last = update;
  placeCapsules(update);
  // Measured with the old pills still in place: the room is fixed by the layout, not by them.
  const view = barView({ tabs: update.tabs, here: update.here, width: tabs.clientWidth, notch: update.layout.kind === 'notch' });
  const nodes: Node[] = [];
  for (const pill of view.pills) {
    if (pill.groupStart) nodes.push(element('span', 'divider'));
    nodes.push(pillNode(pill));
  }
  if (view.more !== undefined) nodes.push(moreNode(view.more));
  tabs.replaceChildren(...nodes);
  attention.replaceChildren(...(view.attention !== undefined ? [attentionNode(view.attention)] : []));
  battery.replaceChildren(...(update.battery !== undefined ? batteryNodes(update.battery) : []));
}

function tick(): void {
  const now = clockText(new Date());
  date.textContent = now.date;
  time.textContent = now.time;
}

document.getElementById('panel')?.addEventListener('click', () => sluis.showPanel());
document.getElementById('new')?.addEventListener('click', () => sluis.showPanel());
sluis.onBar(draw);
window.addEventListener('resize', () => {
  if (last !== undefined) draw(last);
});
tick();
setInterval(tick, CLOCK_MS);
