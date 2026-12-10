import type { BarUpdate, SluisBridge } from '../bridge';
import { clockText, dockView } from '../bar-model';
import type { DockKind, DockSession, DockTile, DockView } from '../bar-model';
import type { Battery } from '../battery';

function bridge(): SluisBridge {
  const value: unknown = Reflect.get(window, 'sluis');
  if (typeof value !== 'object' || value === null) throw new Error('The Sluis bridge is missing.');
  // Safe: preload.ts exposes exactly a SluisBridge under this name.
  return value as SluisBridge;
}

const sluis = bridge();

const SVG = 'http://www.w3.org/2000/svg';
const CLOCK_MS = 10000;
// The room above and below the dock: the body's padding.
const EDGE = 12;
// A fanned-out card sits one tile and a gap further right than the one before it.
const FAN_STEP = 40;
const ICONS: Record<Exclude<DockKind, 'ticket'>, string> = {
  idea: 'M7.5 14.5h5M8.5 17h3M10 3a5 5 0 0 0-3 9c.6.5 1 1.2 1 2h4c0-.8.4-1.5 1-2a5 5 0 0 0-3-9Z',
  session: 'M4 6l4 4-4 4M10.5 14.5H16',
};

const dock = document.getElementById('dock') as HTMLElement;
const tabs = document.getElementById('tabs') as HTMLElement;
const battery = document.getElementById('battery') as HTMLElement;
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

function face(kind: DockKind, label: string): Node {
  if (kind === 'ticket') return document.createTextNode(label);
  const icon = svgNode('svg', { width: '15', height: '15', viewBox: '0 0 20 20', 'aria-hidden': 'true' });
  icon.append(svgNode('path', { d: ICONS[kind] }));
  return icon;
}

function tileButton(kind: DockKind, label: string, session: Pick<DockSession, 'ticket' | 'status' | 'current' | 'detail'>): HTMLButtonElement {
  const button = element('button', session.current ? 'tile current' : 'tile');
  button.type = 'button';
  button.dataset.ticket = session.ticket;
  button.dataset.status = session.status;
  button.setAttribute('aria-label', `${session.ticket}, ${session.detail}`);
  if (session.current) button.setAttribute('aria-current', 'true');
  button.append(face(kind, label), element('span', 'dot'));
  button.addEventListener('click', () => {
    if (!session.current) void sluis.open(session.ticket);
  });
  return button;
}

function textBox(className: string, ticket: string, title: string, detail: string, status: string): HTMLDivElement {
  const box = element('div', className);
  const head = element('span', '');
  head.append(element('span', 'key', ticket), document.createTextNode(`  ${title}`));
  const line = element('span', 'detail', detail);
  line.dataset.status = status;
  box.append(head, line);
  return box;
}

function cardsNode(tile: DockTile): HTMLElement {
  const cards = element('div', 'cards');
  for (const session of tile.sessions) {
    const card = element('div', 'card');
    card.append(
      tileButton(tile.kind, tile.label, session),
      textBox('tip', session.ticket, session.title, session.detail, session.status),
    );
    cards.append(card);
  }
  return cards;
}

function itemNode(tile: DockTile): HTMLElement {
  const stacked = tile.sessions.length > 1;
  const item = element('div', stacked ? 'item stack' : 'item');
  item.dataset.ticket = tile.ticket;
  if (tile.current) item.append(element('span', 'marker'));
  if (stacked) {
    const bridgeNode = element('span', 'bridge');
    bridgeNode.style.width = `${tile.sessions.length * FAN_STEP}px`;
    item.append(bridgeNode, cardsNode(tile));
  } else {
    item.append(tileButton(tile.kind, tile.label, tile));
  }
  const fly = textBox(tile.callout ? 'fly show' : 'fly', tile.ticket, tile.title, tile.detail, tile.status);
  fly.addEventListener('click', () => {
    if (!tile.current) void sluis.open(tile.ticket);
  });
  item.append(fly);
  return item;
}

function moreNode(more: NonNullable<DockView['more']>): HTMLButtonElement {
  const button = element('button', 'tile more', `+${more.count}`);
  button.type = 'button';
  button.dataset.status = more.status;
  button.setAttribute('aria-label', `${more.count} more tabs, open the panel`);
  button.append(element('span', 'dot'));
  button.addEventListener('click', () => sluis.showPanel());
  return button;
}

function batteryNode(level: Battery): SVGElement {
  const icon = svgNode('svg', {
    width: '20',
    height: '10',
    viewBox: '0 0 24 12',
    role: 'img',
    'aria-label': `Battery ${level.percent}%${level.charging ? ', charging' : ''}`,
  });
  icon.append(
    svgNode('rect', { class: 'case', x: '0.75', y: '0.75', width: '20', height: '10.5', rx: '3' }),
    svgNode('rect', { class: 'level', x: '2.5', y: '2.5', width: String((16.5 * level.percent) / 100), height: '7', rx: '1.5' }),
    svgNode('path', { class: 'case', d: 'M22.5 4v4' }),
  );
  if (level.charging) icon.append(svgNode('path', { class: 'bolt', d: 'M11.5 1.5 7.5 6.5h3l-1 4 4-5h-3z' }));
  return icon;
}

function draw(update: BarUpdate): void {
  last = update;
  // Everything in the dock but the tiles keeps its height, whatever the tiles are.
  const fixed = dock.offsetHeight - tabs.offsetHeight;
  const view = dockView({ tabs: update.tabs, here: update.here, height: window.innerHeight - 2 * EDGE - fixed });
  const nodes: Node[] = [];
  for (const tile of view.tiles) {
    if (tile.groupStart) nodes.push(element('span', 'divider'));
    nodes.push(itemNode(tile));
  }
  if (view.more !== undefined) nodes.push(moreNode(view.more));
  tabs.replaceChildren(...nodes);
  battery.replaceChildren(...(update.battery !== undefined ? [batteryNode(update.battery)] : []));
}

function tick(): void {
  time.textContent = clockText(new Date());
}

// The window is wider than the dock, for what slides out of it; everywhere else clicks go
// through to the windows below.
let over = false;

function pointerAt(target: EventTarget | null): void {
  const next = target instanceof Element && dock.contains(target);
  if (next === over) return;
  over = next;
  sluis.pointerOverDock(next);
}

document.addEventListener('mousemove', event => pointerAt(event.target));
document.addEventListener('mouseleave', () => pointerAt(null));
document.getElementById('panel')?.addEventListener('click', () => sluis.showPanel());
document.getElementById('new')?.addEventListener('click', () => sluis.showPanel());
sluis.onBar(draw);
window.addEventListener('resize', () => {
  if (last !== undefined) draw(last);
});
tick();
setInterval(tick, CLOCK_MS);
