
import { MAIN_WORKSPACE } from '../../src/domains/workspace/open-plan';
import { ticketFromPaste } from '../../src/domains/workspace/ticket-key';

import type { BoardColumn, BoardWindow } from '../board-model';
import type { BoardUpdate, CliResult, MenuItem, SluisBridge } from '../bridge';
import { isCurrent } from '../current-tab';
import { checked, emptyPanel, onBoardClick, onBoardHover, onClick, onKey, panelHints, panelLayout, panelRows, searching, shown, withBoard, withQuery, withTabs } from '../panel-model';
import type { Action, Item, PanelState, Row, Step } from '../panel-model';

import { STATUS_LABEL, drawBoard, isDragging } from './board-view';
import type { BoardHandlers } from './board-view';
import { SVG, checkChips, element, jumpButtons, stageBar } from './draw';

function bridge(): SluisBridge {
  const value: unknown = Reflect.get(window, 'sluis');
  if (typeof value !== 'object' || value === null) throw new Error('The Sluis bridge is missing.');
  // Safe: preload.ts exposes exactly a SluisBridge under this name.
  return value as SluisBridge;
}

const sluis = bridge();


const query = document.getElementById('query') as HTMLInputElement;
const list = document.getElementById('rows') as HTMLUListElement;
const pinned = document.getElementById('pinned') as HTMLUListElement;
const message = document.getElementById('message') as HTMLParagraphElement;
const hints = document.getElementById('hints') as HTMLElement;
const panel = document.querySelector('.panel') as HTMLElement;
const columns = document.getElementById('columns') as HTMLElement;
const details = document.getElementById('details') as HTMLElement;

let state: PanelState = emptyPanel;
let icons: Record<string, string> = {};

function windowNode(row: Extract<Row, { kind: 'window' }>, isSelected: boolean): HTMLLIElement {
  const item = element('li', isSelected ? 'row window selected' : 'row window');
  item.setAttribute('role', 'option');
  item.setAttribute('aria-selected', String(isSelected));
  item.append(element('span', 'window-app', row.window.app), element('span', 'title', row.window.title || row.window.app));
  if (isSelected) item.append(element('span', 'hint', '⏎ Focus'));
  return item;
}

function eyeIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'eye');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const outline = document.createElementNS(SVG, 'path');
  outline.setAttribute('d', 'M1.5 8C3 5 5.3 3.5 8 3.5S13 5 14.5 8C13 11 10.7 12.5 8 12.5S3 11 1.5 8Z');
  const pupil = document.createElementNS(SVG, 'circle');
  pupil.setAttribute('cx', '8');
  pupil.setAttribute('cy', '8');
  pupil.setAttribute('r', '2.2');
  svg.append(outline, pupil);
  return svg;
}

function rowNode(row: Row, isSelected: boolean): HTMLLIElement {
  if (row.kind === 'window') return windowNode(row, isSelected);
  const item = element('li', isSelected ? 'row selected' : 'row');
  item.setAttribute('role', 'option');
  item.setAttribute('aria-selected', String(isSelected));
  item.append(element('span', 'dot'));

  const main = element('div', 'main');
  const line = element('div', 'line');
  const side = element('div', 'side');
  if (row.kind === 'main') {
    item.dataset.status = 'main';
    if (state.here === MAIN_WORKSPACE) {
      item.classList.add('current');
      item.setAttribute('aria-current', 'true');
      line.append(eyeIcon());
    }
    line.append(element('span', 'key', 'Main'), element('span', 'title', 'Your own workspace'));
    main.append(line, element('div', 'detail', 'Everything outside a ticket'));
    side.append(element('span', 'hint', '⌥0'));
  } else if (row.kind === 'idea') {
    item.dataset.status = 'new';
    line.append(element('span', 'key', 'New ticket'), element('span', 'title', row.text));
    main.append(line, element('div', 'detail', 'Plans it in a new tab; the ticket is made from the plan'));
  } else if (row.kind === 'session') {
    item.dataset.status = 'new';
    line.append(element('span', 'key', 'New session'), element('span', 'title', row.text === '' ? 'No ticket' : row.text));
    main.append(line, element('div', 'detail', row.text === '' ? 'Claude in a tab of its own, in your main checkout' : 'Sends this to Claude in a tab of its own, no ticket'));
  } else if (row.kind === 'new') {
    item.dataset.status = 'new';
    line.append(element('span', 'key', row.ticket), element('span', 'title', 'Open new tab'));
    main.append(line, element('div', 'detail', 'Sets up a workspace, a terminal and the ticket'));
  } else {
    const { tab } = row;
    item.dataset.status = tab.status;
    if (tab.color !== undefined) item.dataset.color = String(tab.color);
    if (isCurrent(tab, state.here)) {
      item.classList.add('current');
      item.setAttribute('aria-current', 'true');
      line.append(eyeIcon());
    }
    line.append(element('span', 'key', tab.task.ticket), element('span', 'title', tab.title));
    main.append(line, element('div', 'detail', `${STATUS_LABEL[tab.status]} · ${tab.detail}`));
    const tags = element('div', 'tags');
    if (tab.checks !== undefined) tags.append(checkChips(tab.task.ticket, tab.checks));
    tags.append(jumpButtons(tab));
    main.append(tags);
    if (tab.draft !== 'session') side.append(stageBar(tab.task.stageIndex));
    if (row.position <= 9) side.append(element('span', 'hint', `⌥${row.position}`));
  }
  item.append(main, side);

  if (state.confirm !== undefined && row.kind === 'tab' && row.tab.task.ticket === state.confirm.ticket) {
    item.classList.add('confirming');
    item.append(element('div', 'warning', 'Close this tab and all its windows?'));
    for (const warning of state.confirm.warnings) item.append(element('div', 'warning', `⚠︎ ${warning}`));
  }
  return item;
}

function hint(text: string): HTMLElement {
  return element('span', '', text);
}

function itemNode(item: Item, selected: number): HTMLLIElement {
  if (item.type === 'header') {
    const header = element('li', 'group', item.label);
    header.setAttribute('role', 'presentation');
    return header;
  }
  const node = rowNode(item.row, item.index === selected);
  node.dataset.index = String(item.index);
  return node;
}

function render(): void {
  const isSearching = searching(state);
  panel.classList.toggle('searching', isSearching);
  hints.replaceChildren(...panelHints(state).map(hint));
  if (!isSearching) {
    if (!isDragging()) drawBoard({ columns, details }, state, icons, board);
    return;
  }
  const all = panelRows(state);
  const { list: listed, pinned: pinnedItems } = panelLayout(all);
  list.replaceChildren(...listed.map(item => itemNode(item, state.selected)));
  pinned.replaceChildren(...pinnedItems.map(item => itemNode(item, state.selected)));
  if (all.length === 0) {
    list.append(
      element('li', 'empty', state.tabs.length === 0 ? 'No tabs yet. Type a ticket key to open one.' : 'No tab matches.'),
    );
  }
  list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
}

function say(text: string, isError = false): void {
  message.textContent = text;
  message.classList.toggle('error', isError);
}

function setOpening(value: boolean): void {
  state = { ...state, opening: value };
  panel.classList.toggle('busy', value);
  panel.setAttribute('aria-busy', String(value));
  query.readOnly = value;
}

async function open(row: Row): Promise<void> {
  if (row.kind === 'window') {
    const result = await sluis.focusWindow(row.window.id);
    if (!result.ok) say(result.message, true);
    return;
  }
  if (row.kind === 'main') {
    const result = await sluis.goMain();
    if (!result.ok) say(result.message, true);
    return;
  }
  const ticket = row.kind === 'tab' ? row.tab.task.ticket : row.kind === 'new' ? row.ticket : '';
  const starting: Record<'tab' | 'new' | 'idea' | 'session', string> = {
    tab: `Opening ${ticket}…`,
    new: `Looking up ${ticket} in the tracker…`,
    idea: 'Starting a plan for your idea…',
    session: 'Starting a session…',
  };
  setOpening(true);
  say(starting[row.kind]);
  try {
    const result =
      row.kind === 'idea' ? await sluis.idea(row.text) : row.kind === 'session' ? await sluis.session(row.text) : await sluis.open(ticket);
    say(result.ok ? '' : result.message, !result.ok);
  } finally {
    setOpening(false);
    query.focus();
  }
}

async function close(ticket: string): Promise<void> {
  say(`Closing ${ticket}…`);
  const result = await sluis.close(ticket);
  say(result.message);
  state = withTabs(state, await sluis.tabs());
  render();
}

async function check(ticket: string): Promise<void> {
  say('');
  state = checked(state, ticket, await sluis.closeCheck(ticket));
  render();
}

async function jumpTo(result: Promise<CliResult>): Promise<void> {
  const { ok, message: text } = await result;
  if (!ok) say(text, true);
}

function perform(action: Action | undefined): void {
  if (action === undefined) return;
  if (action.type === 'open') void open(action.row);
  else if (action.type === 'close') void close(action.ticket);
  else if (action.type === 'check') void check(action.ticket);
  else if (action.type === 'another') void sluis.another(action.ticket);
  else if (action.type === 'pr') void jumpTo(sluis.openPullRequest(action.ticket));
  else if (action.type === 'session') void jumpTo(action.windowId !== undefined ? sluis.focusWindow(action.windowId) : sluis.open(action.ticket));
  else if (action.type === 'closeWindow') void jumpTo(sluis.closeWindow(action.id));
  else sluis.hide();
}

function apply(step: Step): void {
  state = step.state;
  if (query.value !== state.query) query.value = state.query;
  render();
  perform(step.action);
}

async function addTo(column: BoardColumn): Promise<void> {
  const ticket = column.kind === 'ticket' && column.tab?.draft === undefined ? column.tab?.task.ticket : undefined;
  const items: MenuItem[] = [...(ticket !== undefined ? [{ label: 'Another agent', value: 'agent' }] : []), { label: 'Browser window', value: 'browser' }];
  const picked = await sluis.pick(items);
  if (picked === 'agent' && ticket !== undefined) void sluis.another(ticket);
  if (picked === 'browser') await jumpTo(sluis.openBrowser(column.workspace));
}

async function moveTo(window: BoardWindow, workspace: string): Promise<void> {
  if (workspace !== window.workspace) await jumpTo(sluis.moveWindow(window.id, workspace));
}

async function chooseMove(window: BoardWindow): Promise<void> {
  const items = state.board.columns
    .filter(column => column.workspace !== window.workspace)
    .map(column => ({ label: column.tab !== undefined ? `${column.workspace} · ${column.tab.title}` : column.workspace, value: column.workspace }));
  const picked = await sluis.pick(items);
  if (picked !== undefined) await moveTo(window, picked);
}

const board: BoardHandlers = {
  hover: (column, row) => {
    const next = onBoardHover(state, column, row);
    if (next === state) return;
    state = next;
    render();
  },
  open: (column, row) => apply(onBoardClick(state, column, row)),
  add: column => void addTo(column),
  move: (window, workspace) => void moveTo(window, workspace),
  chooseMove: window => void chooseMove(window),
  close: () => apply(onKey(state, { key: 'Backspace', meta: true, caretAtEnd: true })),
};

// A pasted link or key replaces the whole field, prefix included.
query.addEventListener('paste', event => {
  if (state.opening) return;
  const pasted = event.clipboardData?.getData('text') ?? '';
  event.preventDefault();
  query.value = ticketFromPaste(pasted) ?? pasted.trim();
  query.dispatchEvent(new Event('input'));
});
query.addEventListener('input', () => {
  state = withQuery(state, query.value);
  render();
});
document.addEventListener('keydown', event => {
  const step = onKey(state, { key: event.key, meta: event.metaKey, caretAtEnd: query.selectionStart === query.value.length });
  if (step.handled) event.preventDefault();
  apply(step);
});
async function runCheck(button: HTMLElement): Promise<void> {
  const { ticket, run } = button.dataset;
  if (ticket === undefined || (run !== 'e2e' && run !== 'alpha')) return;
  button.setAttribute('disabled', '');
  const result = await sluis.runCheck(ticket, run);
  say(result.message, !result.ok);
}

// The PR and agent buttons, and a check one can ask for, in a list row or on the board's card.
function jumpedOrRan(event: MouseEvent): boolean {
  const jump = event.target instanceof Element ? event.target.closest<HTMLElement>('button.jump') : null;
  if (jump !== null) {
    const { pr, window: windowId, open: ticket } = jump.dataset;
    if (pr !== undefined) void jumpTo(sluis.openPullRequest(pr));
    else if (windowId !== undefined) void jumpTo(sluis.focusWindow(windowId));
    else if (ticket !== undefined) void jumpTo(sluis.open(ticket));
    return true;
  }
  const button = event.target instanceof Element ? event.target.closest<HTMLElement>('button[data-run]') : null;
  if (button === null) return false;
  void runCheck(button);
  return true;
}

function clicked(event: MouseEvent): void {
  if (jumpedOrRan(event)) return;
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>('li.row') : null;
  apply(onClick(state, Number(row?.dataset.index ?? -1)));
}
list.addEventListener('click', clicked);
pinned.addEventListener('click', clicked);
details.addEventListener('click', event => void jumpedOrRan(event));
sluis.onBoard((next: BoardUpdate) => {
  icons = { ...icons, ...next.icons };
  state = withBoard(state, next.columns);
  render();
});
sluis.onTabs(next => {
  state = withTabs(state, next);
  render();
});
sluis.onShown((prefix, workspace) => {
  if (state.opening) return;
  state = shown(state, prefix, workspace);
  query.value = state.query;
  say('');
  render();
  query.focus();
  query.setSelectionRange(prefix.length, prefix.length);
});

void sluis.board().then(next => {
  icons = { ...icons, ...next.icons };
  state = withBoard(state, next.columns);
  render();
});
void sluis.tabs().then(tabs => {
  state = withTabs(state, tabs);
  render();
});
query.focus();
