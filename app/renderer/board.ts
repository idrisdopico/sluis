import type { TabStatus } from '../../src/domains/status';

import { boardHints, boardKey, emptyBoard, select, selectedColumn, selectedWindow, windowName, withColumns } from '../board-model';
import type { BoardAction, BoardColumn, BoardState, BoardWindow } from '../board-model';
import type { BoardUpdate, CliResult, MenuItem, SluisBridge } from '../bridge';

function bridge(): SluisBridge {
  const value: unknown = Reflect.get(window, 'sluis');
  if (typeof value !== 'object' || value === null) throw new Error('The Sluis bridge is missing.');
  // Safe: preload.ts exposes exactly a SluisBridge under this name.
  return value as SluisBridge;
}

const sluis = bridge();

const LABEL: Record<TabStatus, string> = { waiting: 'Waiting for you', failed: 'Failed', working: 'Working', done: 'Done' };
const SVG = 'http://www.w3.org/2000/svg';

const columnsNode = document.getElementById('columns') as HTMLElement;
const details = document.getElementById('details') as HTMLElement;
const count = document.getElementById('count') as HTMLElement;
const message = document.getElementById('message') as HTMLParagraphElement;
const hints = document.getElementById('hints') as HTMLElement;

let state: BoardState = emptyBoard;
let icons: Record<string, string> = {};
let here: string | undefined;
// A redraw while dragging would drop the icon being dragged.
let dragging = false;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function plusIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M8 3v10M3 8h10');
  svg.append(path);
  return svg;
}

function appIcon(window: BoardWindow): HTMLImageElement {
  const image = element('img', '');
  image.alt = '';
  const source = icons[window.bundle];
  if (source !== undefined) image.src = source;
  return image;
}

function say(text: string, isError = false): void {
  message.textContent = text;
  message.classList.toggle('error', isError);
}

function ticketOf(column: BoardColumn): string | undefined {
  return column.kind === 'ticket' ? column.tab?.task.ticket : undefined;
}

function columnLabel(column: BoardColumn): { top: string; key: string; state: string } {
  if (column.kind === 'home') return { top: 'Home', key: column.workspace, state: 'Your own apps' };
  if (column.kind === 'spare' || column.tab === undefined) return { top: 'Spare', key: column.workspace, state: 'No ticket' };
  const [prefix = '', number = column.workspace] = column.tab.task.ticket.split('-');
  return { top: prefix, key: number, state: column.tab.detail };
}

async function goToColumn(column: BoardColumn): Promise<CliResult> {
  if (column.kind === 'home') return sluis.goMain();
  const ticket = ticketOf(column);
  if (ticket !== undefined) return sluis.open(ticket);
  const [first] = column.windows;
  return first === undefined ? { ok: false, message: 'Nothing on this workspace.' } : sluis.focusWindow(first.id);
}

async function run(action: BoardAction): Promise<void> {
  say('');
  let result: CliResult;
  if (action.type === 'hide') {
    sluis.hideBoard();
    return;
  }
  if (action.type === 'focus') result = await sluis.focusWindow(action.id);
  else if (action.type === 'open') result = await goToColumn(action.column);
  else if (action.type === 'pr') result = await sluis.openPullRequest(action.ticket);
  else if (action.type === 'another') result = await sluis.another(action.ticket);
  else result = await sluis.closeWindow(action.id);
  if (!result.ok) say(result.message, true);
}

async function addTo(column: BoardColumn): Promise<void> {
  const ticket = ticketOf(column);
  const items: MenuItem[] = [...(ticket !== undefined ? [{ label: 'Another agent', value: 'agent' }] : []), { label: 'Browser window', value: 'browser' }];
  const picked = await sluis.pick(items);
  if (picked === 'agent' && ticket !== undefined) await run({ type: 'another', ticket });
  if (picked === 'browser') {
    const result = await sluis.openBrowser(column.workspace);
    if (!result.ok) say(result.message, true);
  }
}

async function moveTo(window: BoardWindow, workspace: string): Promise<void> {
  if (workspace === window.workspace) return;
  const result = await sluis.moveWindow(window.id, workspace);
  if (!result.ok) say(result.message, true);
}

async function chooseMove(window: BoardWindow): Promise<void> {
  const items = state.columns
    .filter(column => column.workspace !== window.workspace)
    .map(column => ({ label: column.tab !== undefined ? `${column.workspace} · ${column.tab.title}` : column.workspace, value: column.workspace }));
  const picked = await sluis.pick(items);
  if (picked !== undefined) await moveTo(window, picked);
}

function windowButton(window: BoardWindow, column: BoardColumn, columnIndex: number, row: number): HTMLButtonElement {
  const selected = columnIndex === state.column && row === state.row;
  const button = element('button', `window${selected ? ' selected' : ''}${state.confirm === window.id ? ' confirm' : ''}`);
  button.type = 'button';
  button.draggable = true;
  const name = windowName(window, column.tab);
  button.setAttribute('aria-label', `${window.app}, ${name}, on ${column.workspace}`);
  button.append(appIcon(window), element('span', 'name', name));
  button.addEventListener('mouseenter', () => {
    if (dragging || (state.column === columnIndex && state.row === row)) return;
    state = select(state, columnIndex, row);
    draw();
  });
  button.addEventListener('click', () => void run({ type: 'focus', id: window.id }));
  button.addEventListener('dragstart', event => {
    dragging = true;
    event.dataTransfer?.setData('text/plain', window.id);
  });
  button.addEventListener('dragend', () => {
    dragging = false;
    draw();
  });
  return button;
}

function columnNode(column: BoardColumn, index: number): HTMLElement {
  const node = element('div', 'column');
  node.setAttribute('role', 'group');
  const label = columnLabel(column);
  node.setAttribute('aria-label', `${column.workspace}: ${column.windows.length} window${column.windows.length === 1 ? '' : 's'}`);
  const tile = element('button', `tile${column.workspace === here ? ' here' : ''}`);
  tile.type = 'button';
  if (column.tab?.color !== undefined) tile.dataset.color = String(column.tab.color);
  const top = element('span', 'top');
  const dot = element('span', 'dot');
  if (column.tab !== undefined) dot.dataset.status = column.tab.status;
  top.append(dot, element('span', '', label.top));
  tile.append(top, element('span', 'key', label.key), element('span', 'state', label.state));
  tile.setAttribute('aria-label', `Go to ${column.workspace}`);
  tile.title = column.tab?.title ?? column.workspace;
  tile.addEventListener('click', () => void run({ type: 'open', column }));
  node.append(tile);
  column.windows.forEach((window, row) => node.append(windowButton(window, column, index, row)));
  const add = element('button', 'add');
  add.type = 'button';
  add.setAttribute('aria-label', `Open an app on ${column.workspace}`);
  add.append(plusIcon());
  add.addEventListener('click', () => void addTo(column));
  node.append(add);
  node.addEventListener('dragover', event => {
    event.preventDefault();
    node.classList.add('drop');
  });
  node.addEventListener('dragleave', () => node.classList.remove('drop'));
  node.addEventListener('drop', event => {
    event.preventDefault();
    node.classList.remove('drop');
    const id = event.dataTransfer?.getData('text/plain');
    const window = state.columns.flatMap(candidate => candidate.windows).find(candidate => candidate.id === id);
    if (window !== undefined) void moveTo(window, column.workspace);
  });
  return node;
}

function fact(list: HTMLElement, term: string, value: string): void {
  list.append(element('dt', '', term), element('dd', '', value));
}

function action(label: string, onClick: () => void): HTMLButtonElement {
  const button = element('button', '', label);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function drawDetails(): void {
  const column = selectedColumn(state);
  const window = selectedWindow(state);
  details.replaceChildren();
  if (column === undefined) {
    details.append(element('p', 'empty', 'No windows open.'));
    return;
  }
  if (window !== undefined) {
    const head = element('div', 'details-head');
    const words = element('div', '');
    words.append(element('div', 'app', window.app), element('div', 'name', windowName(window, column.tab)));
    head.append(appIcon(window), words);
    details.append(head);
  }
  const facts = element('dl', 'facts');
  fact(facts, 'Tab', column.workspace);
  if (column.tab !== undefined) {
    fact(facts, 'Ticket', column.tab.title);
    fact(facts, 'Status', `${LABEL[column.tab.status]} · ${column.tab.detail}`);
    fact(facts, 'PR', column.tab.pullRequest !== undefined ? `#${column.tab.pullRequest}` : 'None yet');
  }
  details.append(facts);
  const actions = element('div', 'actions');
  if (window !== undefined) {
    actions.append(
      action('Go to window', () => void run({ type: 'focus', id: window.id })),
      action('Move to…', () => void chooseMove(window)),
      action('Close', () => {
        state = { ...state, confirm: window.id };
        draw();
      }),
    );
  } else actions.append(action('Go to tab', () => void run({ type: 'open', column })));
  details.append(actions);
}

function draw(): void {
  if (dragging) return;
  const windows = state.columns.reduce((sum, column) => sum + column.windows.length, 0);
  count.textContent = `${state.columns.length} tabs · ${windows} window${windows === 1 ? '' : 's'}`;
  columnsNode.replaceChildren(...state.columns.map(columnNode));
  drawDetails();
  hints.replaceChildren(...boardHints(state).map(hint => element('span', '', hint)));
}

function update(next: BoardUpdate): void {
  icons = { ...icons, ...next.icons };
  here = next.here;
  if (next.shown === true) {
    say('');
    const column = next.columns.findIndex(candidate => candidate.workspace === here);
    state = select({ ...emptyBoard, columns: next.columns }, Math.max(column, 0), 0);
  } else state = withColumns(state, next.columns);
  draw();
}

document.addEventListener('keydown', event => {
  const step = boardKey(state, { key: event.key, meta: event.metaKey });
  if (!step.handled) return;
  event.preventDefault();
  state = step.state;
  draw();
  if (step.action !== undefined) void run(step.action);
});

sluis.onBoard(update);
void sluis.board().then(update);
