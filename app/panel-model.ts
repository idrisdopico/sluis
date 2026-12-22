import type { TabView, TabWindow } from '../src/domains/status';
import { MAIN_WORKSPACE } from '../src/domains/workspace/open-plan';

import { emptyBoard, boardStart, moveSelection, select, selectedColumn, selectedWindow, withColumns, withoutConfirm } from './board-model';
import type { BoardColumn, BoardState } from './board-model';
import { startRow } from './current-tab';

export type Row =
  | { kind: 'tab'; tab: TabView; position: number }
  | { kind: 'new'; ticket: string }
  | { kind: 'idea'; text: string }
  | { kind: 'session'; text: string }
  | { kind: 'main' }
  | { kind: 'window'; window: TabWindow; ticket: string };

export type Confirm = { ticket: string; warnings: string[] };

export type PanelState = {
  tabs: readonly TabView[];
  query: string;
  prefix: string;
  selected: number;
  here?: string;
  confirm?: Confirm;
  // The tab whose close check is still running: ⏎ must not open it meanwhile.
  checking?: string;
  expanded?: string;
  opening: boolean;
  startOnCurrent: boolean;
  // What shows while nothing is typed: a column per workspace with its windows.
  board: BoardState;
};

export type Action =
  | { type: 'open'; row: Row }
  | { type: 'close'; ticket: string }
  | { type: 'check'; ticket: string }
  | { type: 'another'; ticket: string }
  | { type: 'pr'; ticket: string }
  | { type: 'session'; ticket: string; windowId?: string }
  | { type: 'closeWindow'; id: string }
  | { type: 'hide' };

export type Step = { state: PanelState; action?: Action; handled: boolean };

export type Item = { type: 'header'; label: string } | { type: 'row'; row: Row; index: number };

export type Key = { key: string; meta: boolean; caretAtEnd: boolean };

const TICKET = /^[A-Z][A-Z0-9]+-\d+$/;

const GROUP: Record<NonNullable<TabView['draft']> | 'ticket', string> = {
  ticket: 'Tickets',
  idea: 'Ideas',
  session: 'Sessions',
};

export const emptyPanel: PanelState = { tabs: [], query: '', prefix: '', selected: 0, opening: false, startOnCurrent: false, board: emptyBoard };

// The pre-filled prefix alone is not a search yet.
function typed(state: PanelState): string {
  return state.query.trim() === state.prefix ? '' : state.query.trim();
}

// Typing turns the board into the list: search the tabs, or start a ticket, an idea or a session.
export function searching(state: PanelState): boolean {
  return typed(state) !== '';
}

export function panelRows(state: PanelState): Row[] {
  const text = typed(state);
  const needle = text.toLowerCase();
  const matching = state.tabs
    .map((tab, index) => ({ kind: 'tab' as const, tab, position: index + 1 }))
    .filter(
      row =>
        needle === '' ||
        row.tab.task.ticket.toLowerCase().includes(needle) ||
        row.tab.title.toLowerCase().includes(needle),
    );
  const withWindows = matching.flatMap((row): Row[] =>
    row.tab.task.ticket === state.expanded
      ? [row, ...row.tab.windows.map(window => ({ kind: 'window' as const, window, ticket: row.tab.task.ticket }))]
      : [row],
  );
  const key = text.toUpperCase();
  const known = state.tabs.some(tab => tab.task.ticket === key);
  const main: Row[] = needle === '' || MAIN_WORKSPACE.includes(needle) ? [{ kind: 'main' }] : [];
  // Text that is no ticket key can be an idea for a new one; last, so a search still wins ⏎.
  const idea: Row[] = text.length >= 3 && !TICKET.test(key) ? [{ kind: 'idea', text }] : [];
  const session: Row[] = TICKET.test(key) ? [] : [{ kind: 'session', text }];
  return [...(TICKET.test(key) && !known ? [{ kind: 'new' as const, ticket: key }] : []), ...main, ...withWindows, ...idea, ...session];
}

// What the page draws: a header before the first tab of each kind (the tabs arrive sorted by
// kind), and the New session row apart, so it stays in view. A header is never a row.
export function panelLayout(rows: readonly Row[]): { list: Item[]; pinned: Item[] } {
  const list: Item[] = [];
  const pinned: Item[] = [];
  let last: string | undefined;
  rows.forEach((row, index) => {
    if (row.kind === 'session') {
      pinned.push({ type: 'row', row, index });
      return;
    }
    const group = row.kind === 'tab' ? GROUP[row.tab.draft ?? 'ticket'] : undefined;
    if (group !== undefined && group !== last) {
      list.push({ type: 'header', label: group });
      last = group;
    }
    list.push({ type: 'row', row, index });
  });
  return { list, pinned };
}

function rowKey(row: Row | undefined): string | undefined {
  if (row === undefined) return undefined;
  if (row.kind === 'tab') return `tab:${row.tab.task.ticket}`;
  if (row.kind === 'window') return `window:${row.window.id}`;
  if (row.kind === 'new') return `new:${row.ticket}`;
  return row.kind;
}

function clamp(state: PanelState): PanelState {
  const count = panelRows(state).length;
  return { ...state, selected: Math.min(state.selected, Math.max(count - 1, 0)) };
}

function without<K extends keyof PanelState>(state: PanelState, ...keys: K[]): PanelState {
  const next = { ...state };
  for (const key of keys) delete next[key];
  return next;
}

export function selectedRow(state: PanelState): Row | undefined {
  return panelRows(state)[state.selected];
}

// A refresh can add or close tabs: the selection stays on the same row, not on the same place.
export function withTabs(state: PanelState, tabs: readonly TabView[]): PanelState {
  const key = rowKey(selectedRow(state));
  const next = { ...state, tabs };
  const rows = panelRows(next);
  if (state.startOnCurrent) return { ...next, selected: startRow(rows, state.here) };
  const index = rows.findIndex(row => rowKey(row) === key);
  return clamp({ ...next, selected: index === -1 ? state.selected : index });
}

export function withQuery(state: PanelState, query: string): PanelState {
  return { ...without(state, 'confirm', 'checking', 'expanded'), query, selected: 0, startOnCurrent: false, board: withoutConfirm(state.board) };
}

export function withBoard(state: PanelState, columns: readonly BoardColumn[]): PanelState {
  const board = withColumns(state.board, columns);
  return { ...state, board: state.startOnCurrent ? boardStart(board, state.here) : board };
}

export function shown(state: PanelState, prefix: string, here: string | undefined): PanelState {
  if (state.opening) return state;
  const base = { ...without(state, 'confirm', 'checking', 'expanded', 'here'), prefix, query: prefix, ...(here !== undefined ? { here } : {}) };
  return { ...base, selected: startRow(panelRows(base), here), startOnCurrent: true, board: boardStart(state.board, here) };
}

export function checked(state: PanelState, ticket: string, warnings: string[]): PanelState {
  if (state.checking !== ticket) return state;
  return { ...without(state, 'checking'), confirm: { ticket, warnings } };
}

function showWindows(state: PanelState, show: boolean): PanelState | undefined {
  const row = selectedRow(state);
  if (row === undefined || (row.kind !== 'tab' && row.kind !== 'window')) return undefined;
  const ticket = row.kind === 'tab' ? row.tab.task.ticket : row.ticket;
  if (!show && state.expanded === undefined) return undefined;
  if (show && (row.kind === 'window' || state.expanded === ticket)) return undefined;
  const next = show ? { ...without(state, 'confirm'), expanded: ticket } : without(state, 'confirm', 'expanded');
  const index = panelRows(next).findIndex(candidate => candidate.kind === 'tab' && candidate.tab.task.ticket === ticket);
  return { ...next, selected: Math.max(index, 0) };
}

function open(state: PanelState): Step {
  const row = selectedRow(state);
  if (row === undefined || state.opening || state.checking !== undefined) return { state, handled: true };
  return { state, action: { type: 'open', row }, handled: true };
}

function enter(state: PanelState): Step {
  if (state.confirm === undefined) return open(state);
  return { state: without(state, 'confirm'), action: { type: 'close', ticket: state.confirm.ticket }, handled: true };
}

function escape(state: PanelState): Step {
  if (state.confirm !== undefined || state.checking !== undefined) return { state: without(state, 'confirm', 'checking'), handled: true };
  if (state.query !== '' && state.query !== state.prefix) return { state: clamp({ ...state, query: state.prefix }), handled: true };
  return { state, action: { type: 'hide' }, handled: true };
}

function startClose(state: PanelState): Step {
  const row = selectedRow(state);
  if (row?.kind !== 'tab') return { state, handled: true };
  const ticket = row.tab.task.ticket;
  return { state: { ...without(state, 'confirm'), checking: ticket }, action: { type: 'check', ticket }, handled: true };
}

// Another agent terminal, only in a ticket's tab: ideas and sessions of your own have no flow to share.
function startAnother(state: PanelState, tab: TabView | undefined): Step {
  if (tab === undefined || tab.draft !== undefined) return { state, handled: true };
  return { state: without(state, 'confirm'), action: { type: 'another', ticket: tab.task.ticket }, handled: true };
}

// Straight to the ticket's PR, or to its agent's terminal: without its window, the tab opens.
function jump(state: PanelState, tab: TabView | undefined, to: 'pr' | 'session'): Step {
  if (tab === undefined) return { state, handled: true };
  const ticket = tab.task.ticket;
  if (to === 'pr') return tab.pullRequest === undefined ? { state, handled: true } : { state, action: { type: 'pr', ticket }, handled: true };
  return { state, action: { type: 'session', ticket, ...(tab.terminalId !== undefined ? { windowId: tab.terminalId } : {}) }, handled: true };
}

function rowTab(state: PanelState): TabView | undefined {
  const row = selectedRow(state);
  return row?.kind === 'tab' ? row.tab : undefined;
}

// What a tile or a window on the board opens: the window, the tab, or main.
function boardTarget(state: PanelState, column: number, row: number): Row | undefined {
  const target = state.board.columns[column];
  if (target === undefined) return undefined;
  const window = target.windows[row] ?? (target.kind === 'spare' ? target.windows[0] : undefined);
  if (window !== undefined) return { kind: 'window', window, ticket: target.tab?.task.ticket ?? target.workspace };
  if (target.kind === 'home') return { kind: 'main' };
  const { tab } = target;
  if (tab === undefined) return undefined;
  return { kind: 'tab', tab, position: state.tabs.findIndex(candidate => candidate.task.ticket === tab.task.ticket) + 1 };
}

function boardOpen(state: PanelState): Step {
  if (state.confirm !== undefined) return enter(state);
  const { board } = state;
  if (board.confirm !== undefined) return { state: { ...state, board: withoutConfirm(board) }, action: { type: 'closeWindow', id: board.confirm }, handled: true };
  if (state.checking !== undefined) return { state, handled: true };
  const row = boardTarget(state, board.column, board.row);
  return row === undefined ? { state, handled: true } : { state, action: { type: 'open', row }, handled: true };
}

// ⌘⌫ on a window asks to close that window; on a tile, the tab, with the same check as the list.
function boardClose(state: PanelState): Step {
  const { board } = state;
  const window = selectedWindow(board);
  if (window !== undefined) return { state: { ...without(state, 'confirm', 'checking'), board: { ...board, confirm: window.id } }, handled: true };
  const tab = selectedColumn(board)?.tab;
  if (tab === undefined) return { state, handled: true };
  const ticket = tab.task.ticket;
  return { state: { ...without(state, 'confirm'), checking: ticket, board: withoutConfirm(board) }, action: { type: 'check', ticket }, handled: true };
}

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] as const;

function boardKey(state: PanelState, { key, meta }: Key): Step {
  const arrow = ARROWS.find(candidate => candidate === key);
  if (arrow !== undefined) return { state: { ...without(state, 'confirm', 'checking'), board: moveSelection(state.board, arrow) }, handled: true };
  if (state.opening) return { state, handled: true };
  if (key === 'Enter') return boardOpen(state);
  if (key === 'Escape' && state.board.confirm !== undefined) return { state: { ...state, board: withoutConfirm(state.board) }, handled: true };
  if (key === 'Escape') return escape(state);
  if (!meta) return { state, handled: false };
  const tab = selectedColumn(state.board)?.tab;
  if (key === 'Backspace') return boardClose(state);
  if (key.toLowerCase() === 'n') return startAnother(state, tab);
  if (key.toLowerCase() === 'p') return jump(state, tab, 'pr');
  if (key.toLowerCase() === 't') return jump(state, tab, 'session');
  return { state, handled: false };
}

// The pointer over a window or a tile selects it, so the card beside the board describes it.
export function onBoardHover(state: PanelState, column: number, row: number): PanelState {
  if (state.board.column === column && state.board.row === row) return state;
  return { ...without(state, 'confirm', 'checking'), startOnCurrent: false, board: select(state.board, column, row) };
}

// A click opens the window or tile, exactly as ⏎ on it does.
export function onBoardClick(state: PanelState, column: number, row: number): Step {
  if (state.opening) return { state, handled: false };
  const next = { ...without(state, 'confirm', 'checking'), startOnCurrent: false, board: select(state.board, column, row) };
  const target = boardTarget(next, column, row);
  return target === undefined ? { state: next, handled: true } : { state: next, action: { type: 'open', row: target }, handled: true };
}

export function panelHints(state: PanelState): string[] {
  if (state.confirm !== undefined) return [`⏎ Close ${state.confirm.ticket}`, 'esc Keep it open'];
  const closing = state.board.confirm === undefined ? undefined : state.board.columns.flatMap(column => column.windows).find(window => window.id === state.board.confirm);
  if (closing !== undefined) return [`⏎ Close ${closing.app}`, 'esc Keep it open'];
  if (!searching(state)) return ['⏎ Open', '← → ↑ ↓ Move', '⌘P PR', '⌘T Agent', '⌘N Another agent', '⌘⌫ Close', 'Type to search or start a ticket'];
  return ['⏎ Open', state.expanded !== undefined ? '← Hide windows' : '→ Windows', '⌘P PR', '⌘T Agent', '⌘N Another agent', '⌘⌫ Close'];
}

export function onKey(before: PanelState, { key, meta, caretAtEnd }: Key): Step {
  const state = { ...before, startOnCurrent: false };
  if (!searching(state)) return boardKey(state, { key, meta, caretAtEnd });
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    const count = panelRows(state).length;
    const selected = count === 0 ? 0 : (state.selected + (key === 'ArrowDown' ? 1 : count - 1)) % count;
    return { state: { ...without(state, 'confirm', 'checking'), selected }, handled: true };
  }
  if (state.opening) return { state, handled: true };
  if (key === 'ArrowRight' || key === 'ArrowLeft') {
    const next = key === 'ArrowLeft' || caretAtEnd ? showWindows(state, key === 'ArrowRight') : undefined;
    return next === undefined ? { state, handled: false } : { state: next, handled: true };
  }
  if (key === 'Enter') return enter(state);
  if (key === 'Backspace' && meta) return startClose(state);
  if (key.toLowerCase() === 'n' && meta) return startAnother(state, rowTab(state));
  if (key.toLowerCase() === 'p' && meta) return jump(state, rowTab(state), 'pr');
  if (key.toLowerCase() === 't' && meta) return jump(state, rowTab(state), 'session');
  if (key === 'Escape') return escape(state);
  return { state, handled: false };
}

// A click opens the row, exactly as ⏎ on it does.
export function onClick(state: PanelState, index: number): Step {
  if (state.opening || index < 0 || index >= panelRows(state).length) return { state, handled: false };
  return open({ ...without(state, 'confirm', 'checking'), selected: index, startOnCurrent: false });
}
