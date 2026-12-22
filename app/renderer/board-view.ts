import type { TabStatus } from '../../src/domains/status';

import { windowName } from '../board-model';
import type { BoardColumn, BoardWindow } from '../board-model';
import type { PanelState } from '../panel-model';

import { SVG, checkChips, element, jumpButtons, stageBar } from './draw';

export const STATUS_LABEL: Record<TabStatus, string> = {
  waiting: 'Waiting for you',
  failed: 'Failed',
  working: 'Working',
  done: 'Done',
};

export type BoardHandlers = {
  hover: (column: number, row: number) => void;
  open: (column: number, row: number) => void;
  add: (column: BoardColumn) => void;
  move: (window: BoardWindow, workspace: string) => void;
  chooseMove: (window: BoardWindow) => void;
  // ⌘⌫ on what is selected: a window asks first, a tab runs its close check.
  close: () => void;
};

// A redraw while dragging would drop the icon being dragged.
let dragging = false;

export function isDragging(): boolean {
  return dragging;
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

function appIcon(window: BoardWindow, icons: Record<string, string>): HTMLImageElement {
  const image = element('img', '');
  image.alt = '';
  const source = icons[window.bundle];
  if (source !== undefined) image.src = source;
  return image;
}

function tileWords(column: BoardColumn): { top: string; key: string; state: string } {
  if (column.kind === 'home') return { top: 'Home', key: column.workspace, state: 'Your own apps' };
  if (column.kind === 'spare' || column.tab === undefined) return { top: 'Spare', key: column.workspace, state: 'No ticket' };
  const ticket = column.tab.task.ticket;
  const dash = ticket.lastIndexOf('-');
  return { top: dash > 0 ? ticket.slice(0, dash) : 'Tab', key: dash > 0 ? ticket.slice(dash + 1) : ticket, state: column.tab.detail };
}

function windowButton(state: PanelState, window: BoardWindow, column: BoardColumn, at: { column: number; row: number }, icons: Record<string, string>, on: BoardHandlers): HTMLButtonElement {
  const { board } = state;
  const selected = at.column === board.column && at.row === board.row;
  const button = element('button', `window${selected ? ' selected' : ''}${board.confirm === window.id ? ' confirm' : ''}`);
  button.type = 'button';
  button.draggable = true;
  const name = windowName(window, column.tab);
  button.setAttribute('aria-label', `${window.app}, ${name}, on ${column.workspace}`);
  button.append(appIcon(window, icons), element('span', 'name', name));
  button.addEventListener('mouseenter', () => {
    if (!dragging) on.hover(at.column, at.row);
  });
  button.addEventListener('click', () => on.open(at.column, at.row));
  button.addEventListener('dragstart', event => {
    dragging = true;
    event.dataTransfer?.setData('text/plain', window.id);
  });
  button.addEventListener('dragend', () => {
    dragging = false;
  });
  return button;
}

function columnNode(state: PanelState, column: BoardColumn, index: number, icons: Record<string, string>, on: BoardHandlers): HTMLElement {
  const { board } = state;
  const node = element('div', 'column');
  node.setAttribute('role', 'group');
  node.setAttribute('aria-label', `${column.workspace}: ${column.windows.length} window${column.windows.length === 1 ? '' : 's'}`);
  const words = tileWords(column);
  const selected = board.column === index && board.row === -1;
  const closing = state.confirm !== undefined && state.confirm.ticket === column.tab?.task.ticket;
  const tile = element('button', `tile${column.workspace === state.here ? ' here' : ''}${selected ? ' selected' : ''}${closing ? ' confirm' : ''}`);
  tile.type = 'button';
  if (column.tab?.color !== undefined) tile.dataset.color = String(column.tab.color);
  const top = element('span', 'top');
  const dot = element('span', 'dot');
  if (column.tab !== undefined) dot.dataset.status = column.tab.status;
  top.append(dot, element('span', '', words.top));
  tile.append(top, element('span', 'key', words.key), element('span', 'state', words.state));
  tile.setAttribute('aria-label', `Go to ${column.workspace}`);
  tile.title = column.tab?.title ?? column.workspace;
  tile.addEventListener('mouseenter', () => {
    if (!dragging) on.hover(index, -1);
  });
  tile.addEventListener('click', () => on.open(index, -1));
  node.append(tile);
  column.windows.forEach((window, row) => node.append(windowButton(state, window, column, { column: index, row }, icons, on)));
  const add = element('button', 'add');
  add.type = 'button';
  add.setAttribute('aria-label', `Open an app on ${column.workspace}`);
  add.append(plusIcon());
  add.addEventListener('click', () => on.add(column));
  node.append(add);
  node.addEventListener('dragover', event => {
    event.preventDefault();
    node.classList.add('drop');
  });
  node.addEventListener('dragleave', () => node.classList.remove('drop'));
  node.addEventListener('drop', event => {
    event.preventDefault();
    dragging = false;
    node.classList.remove('drop');
    const id = event.dataTransfer?.getData('text/plain');
    const window = board.columns.flatMap(candidate => candidate.windows).find(candidate => candidate.id === id);
    if (window !== undefined) on.move(window, column.workspace);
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

function drawDetails(details: HTMLElement, state: PanelState, icons: Record<string, string>, on: BoardHandlers): void {
  const { board } = state;
  const column = board.columns[board.column];
  const window = column?.windows[board.row];
  details.replaceChildren();
  if (column === undefined) return;
  if (window !== undefined) {
    const head = element('div', 'details-head');
    const words = element('div', '');
    words.append(element('div', 'app', window.app), element('div', 'name', windowName(window, column.tab)));
    head.append(appIcon(window, icons), words);
    details.append(head);
  }
  const { tab } = column;
  const facts = element('dl', 'facts');
  fact(facts, 'Tab', tab?.task.ticket ?? column.workspace);
  if (tab !== undefined) {
    fact(facts, 'Title', tab.title);
    fact(facts, 'Status', `${STATUS_LABEL[tab.status]} · ${tab.detail}`);
  }
  details.append(facts);
  if (tab !== undefined) {
    const tags = element('div', 'tags');
    if (tab.checks !== undefined) tags.append(checkChips(tab.task.ticket, tab.checks));
    if (tab.draft !== 'session') tags.append(stageBar(tab.task.stageIndex));
    details.append(tags, jumpButtons(tab));
  }
  if (state.confirm !== undefined && state.confirm.ticket === tab?.task.ticket) {
    details.append(element('div', 'warning', 'Close this tab and all its windows?'));
    for (const warning of state.confirm.warnings) details.append(element('div', 'warning', `⚠︎ ${warning}`));
  }
  const actions = element('div', 'actions');
  if (window !== undefined) {
    actions.append(
      action('Go to window', () => on.open(board.column, board.row)),
      action('Move to…', () => on.chooseMove(window)),
      action('Close', on.close),
    );
  } else {
    actions.append(action(column.kind === 'home' ? 'Go to main' : 'Go to tab', () => on.open(board.column, -1)));
    if (tab !== undefined) actions.append(action('Close tab', on.close));
  }
  details.append(actions);
}

export function drawBoard(root: { columns: HTMLElement; details: HTMLElement }, state: PanelState, icons: Record<string, string>, on: BoardHandlers): void {
  if (dragging) return;
  root.columns.replaceChildren(...state.board.columns.map((column, index) => columnNode(state, column, index, icons, on)));
  root.columns.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  drawDetails(root.details, state, icons, on);
}
