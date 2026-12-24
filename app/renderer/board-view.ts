import type { TabStatus } from '../../src/domains/status';

import { columnsOutOfView, windowName } from '../board-model';
import type { BoardColumn, BoardWindow, Create } from '../board-model';
import { detailsTarget } from '../panel-model';
import type { PanelState } from '../panel-model';

import { SVG, checkChips, element, jumpButtons, stageBar } from './draw';

// One word on the tile, so a glance says what each tab is doing; the card has the whole line.
const STATE_WORD: Record<TabStatus, string> = { waiting: 'Waiting', failed: 'Failed', working: 'Working', done: 'Done' };

const STATUS_LABEL: Record<TabStatus, string> = {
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
  toggleDetails: () => void;
  notes: (text: string) => void;
  startDetails: () => void;
};

// One field for every redraw: a new one would drop the caret and the focus while you type.
const notesField = element('textarea', 'notes');
notesField.id = 'notes';
notesField.spellcheck = true;
let onNotes: (text: string) => void = () => undefined;
notesField.addEventListener('input', () => onNotes(notesField.value));

function detailsButton(state: PanelState, on: BoardHandlers): HTMLButtonElement {
  const button = action('Details ⌘D', on.toggleDetails);
  button.setAttribute('aria-pressed', String(state.writing));
  button.setAttribute('aria-controls', 'notes');
  return button;
}

function notesBlock(state: PanelState, on: BoardHandlers): HTMLElement {
  onNotes = on.notes;
  if (notesField.value !== state.notes) notesField.value = state.notes;
  const block = element('div', 'notes-block');
  const label = element('label', '', 'Details for the agent');
  label.htmlFor = 'notes';
  const start = action('Start agent ⌘⏎', on.startDetails);
  start.className = 'start';
  start.disabled = state.notes.trim() === '';
  const row = element('div', 'notes-row');
  row.append(element('span', 'note', detailsTarget(state)), start);
  block.append(label, notesField, row);
  return block;
}

// A redraw while dragging would drop the icon being dragged.
let dragging = false;

export function isDragging(): boolean {
  return dragging;
}

// A drag can end without a drop or a dragend on its button (the panel hides mid-drag); then
// the board would stop redrawing for good.
export function endDrag(): void {
  dragging = false;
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

type Words = { top: string; key: string; state: string };

function ticketWords(ticket: string, state: string): Words {
  const dash = ticket.lastIndexOf('-');
  return { top: dash > 0 ? ticket.slice(0, dash) : 'Tab', key: dash > 0 ? ticket.slice(dash + 1) : ticket, state };
}

function createWords(create: Create): Words {
  if (create.kind === 'new') return ticketWords(create.ticket, 'Open new tab');
  if (create.kind === 'idea') return { top: 'New', key: 'Ticket', state: create.text };
  return { top: 'New', key: 'Session', state: create.text === '' ? 'No ticket' : create.text };
}

const CREATE_DETAIL: Record<Create['kind'], string> = {
  new: 'Sets up a workspace, a terminal and the ticket.',
  idea: 'Plans it in a new tab; the ticket is made from the plan.',
  session: 'Sends this to Claude in a tab of its own, no ticket.',
};

const CREATE_TERM: Record<Create['kind'], string> = { new: 'Ticket', idea: 'Idea', session: 'Text' };

const CREATE_NAME: Record<Create['kind'], string> = { new: 'Open new tab', idea: 'New ticket', session: 'New session' };

function createSubject(create: Create): string {
  if (create.kind === 'new') return create.ticket;
  return create.text === '' ? 'No ticket' : create.text;
}

function tileWords(column: BoardColumn): Words {
  const first = column.create?.[0];
  if (first !== undefined) return createWords(first);
  if (column.kind === 'home') return { top: 'Home', key: column.workspace, state: 'Your own apps' };
  if (column.kind === 'spare' || column.tab === undefined) return { top: 'Spare', key: column.workspace, state: 'No ticket' };
  return ticketWords(column.tab.task.ticket, STATE_WORD[column.tab.status]);
}

function createButton(state: PanelState, create: Create, at: { column: number; row: number }, on: BoardHandlers): HTMLButtonElement {
  const selected = at.column === state.board.column && at.row === state.board.row;
  const button = element('button', `window create${selected ? ' selected' : ''}`);
  button.type = 'button';
  const mark = element('span', 'mark');
  mark.append(plusIcon());
  button.append(mark, element('span', 'name', CREATE_NAME[create.kind]));
  button.addEventListener('mouseenter', () => on.hover(at.column, at.row));
  button.addEventListener('click', () => on.open(at.column, at.row));
  return button;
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
  if (column.create !== undefined) {
    tile.classList.add('create');
    node.setAttribute('aria-label', 'Start something new');
    const first = column.create[0];
    if (first !== undefined) tile.setAttribute('aria-label', `${CREATE_NAME[first.kind]}: ${createSubject(first)}`);
    column.create.slice(1).forEach((create, row) => node.append(createButton(state, create, { column: index, row }, on)));
    return node;
  }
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
  const typing = document.activeElement === notesField;
  const caret = [notesField.selectionStart, notesField.selectionEnd] as const;
  fillDetails(details, state, icons, on);
  if (state.writing) details.append(notesBlock(state, on));
  if (typing && state.writing) {
    notesField.focus();
    notesField.setSelectionRange(...caret);
  }
}

function fillDetails(details: HTMLElement, state: PanelState, icons: Record<string, string>, on: BoardHandlers): void {
  const { board } = state;
  const column = board.columns[board.column];
  const window = column?.windows[board.row];
  details.replaceChildren();
  if (column === undefined) return;
  const create = column.create?.[board.row + 1];
  if (create !== undefined) {
    const facts = element('dl', 'facts');
    fact(facts, CREATE_TERM[create.kind], createSubject(create));
    const actions = element('div', 'actions');
    actions.append(action(CREATE_NAME[create.kind], () => on.open(board.column, board.row)), detailsButton(state, on));
    details.append(facts, element('p', 'note', CREATE_DETAIL[create.kind]), actions);
    return;
  }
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
  actions.append(detailsButton(state, on));
  details.append(actions);
}

export function drawBoard(root: { columns: HTMLElement; details: HTMLElement }, state: PanelState, icons: Record<string, string>, on: BoardHandlers): void {
  if (dragging) return;
  root.columns.replaceChildren(...state.board.columns.map((column, index) => columnNode(state, column, index, icons, on)));
  root.columns.querySelector('.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  drawDetails(root.details, state, icons, on);
  showMore(root.columns);
}

function moreButton(columns: HTMLElement, side: 'left' | 'right'): HTMLButtonElement | null {
  return columns.parentElement?.querySelector<HTMLButtonElement>(`#more-${side}`) ?? null;
}

// Says how many columns are past each edge of the board; clicking one scrolls a page that way.
function showMore(columns: HTMLElement): void {
  const view = columns.getBoundingClientRect();
  const spans = [...columns.querySelectorAll('.column')].map(column => column.getBoundingClientRect());
  const counts = columnsOutOfView(spans, view);
  for (const side of ['left', 'right'] as const) {
    const button = moreButton(columns, side);
    const count = counts[side];
    columns.parentElement?.classList.toggle(`more-${side}`, count > 0);
    if (button === null) continue;
    button.hidden = count === 0;
    button.textContent = side === 'left' ? `‹ ${count} more` : `${count} more ›`;
    button.setAttribute('aria-label', `${count} more workspace${count === 1 ? '' : 's'} to the ${side}`);
  }
}

export function watchMore(columns: HTMLElement): void {
  columns.addEventListener('scroll', () => showMore(columns), { passive: true });
  new ResizeObserver(() => showMore(columns)).observe(columns);
  for (const side of ['left', 'right'] as const) {
    moreButton(columns, side)?.addEventListener('click', () => {
      columns.scrollBy({ left: (side === 'left' ? -1 : 1) * columns.clientWidth * 0.8, behavior: 'smooth' });
    });
  }
}
