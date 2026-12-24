import type { TabView, TabWindow } from '../src/domains/status';

import { CREATE_WORKSPACE, emptyBoard, boardStart, filterColumns, moveSelection, select, selectedColumn, selectedWindow, withColumns, withoutConfirm } from './board-model';
import type { BoardColumn, BoardState, Create } from './board-model';

export type Row = Create | { kind: 'tab'; tab: TabView; position: number } | { kind: 'main' } | { kind: 'window'; window: TabWindow; ticket: string };

export type Confirm = { ticket: string; warnings: string[] };

export type PanelState = {
  tabs: readonly TabView[];
  query: string;
  prefix: string;
  here?: string;
  confirm?: Confirm;
  // The tab whose close check is still running: ⏎ must not open it meanwhile.
  checking?: string;
  opening: boolean;
  startOnCurrent: boolean;
  // Every workspace with its windows, as the app last sent them; `board` shows those the text names.
  columns: readonly BoardColumn[];
  board: BoardState;
  // The details field in the card: open or not, and what is in it, kept when it closes.
  writing: boolean;
  notes: string;
};

export type Action =
  | { type: 'open'; row: Row; details?: string }
  | { type: 'close'; ticket: string }
  | { type: 'check'; ticket: string }
  | { type: 'another'; ticket: string; details?: string }
  | { type: 'pr'; ticket: string }
  | { type: 'session'; ticket: string; windowId?: string }
  | { type: 'closeWindow'; id: string }
  | { type: 'hide' };

export type Step = { state: PanelState; action?: Action; handled: boolean };

export type Key = { key: string; meta: boolean };

const TICKET = /^[A-Z][A-Z0-9]+-\d+$/;

export const emptyPanel: PanelState = { tabs: [], query: '', prefix: '', opening: false, startOnCurrent: false, columns: [], board: emptyBoard, writing: false, notes: '' };

// The pre-filled prefix alone is not a search yet.
function typed(state: PanelState): string {
  return state.query.trim() === state.prefix ? '' : state.query.trim();
}

export function searching(state: PanelState): boolean {
  return typed(state) !== '';
}

// Text that is no ticket key starts a session, or (from three letters) a ticket from the idea:
// the session first, so ⏎ starts one. A key without a tab opens its tab.
export function creates(state: PanelState): Create[] {
  const text = typed(state);
  if (text === '') return [];
  const key = text.toUpperCase();
  if (TICKET.test(key)) return state.tabs.some(tab => tab.task.ticket === key) ? [] : [{ kind: 'new', ticket: key }];
  return [{ kind: 'session', text }, ...(text.length >= 3 ? [{ kind: 'idea' as const, text }] : [])];
}

// The columns the text names, then what it can start: last, so a match still wins ⏎.
function boardView(state: PanelState): BoardColumn[] {
  const create = creates(state);
  const matching = filterColumns(state.columns, typed(state));
  return create.length === 0 ? matching : [...matching, { workspace: CREATE_WORKSPACE, kind: 'create', windows: [], create }];
}

function without<K extends keyof PanelState>(state: PanelState, ...keys: K[]): PanelState {
  const next = { ...state };
  for (const key of keys) delete next[key];
  return next;
}

function refreshed(state: PanelState): PanelState {
  const board = withColumns(state.board, boardView(state));
  return { ...state, board: state.startOnCurrent ? boardStart(board, state.here) : board };
}

export function withTabs(state: PanelState, tabs: readonly TabView[]): PanelState {
  return refreshed({ ...state, tabs });
}

export function withBoard(state: PanelState, columns: readonly BoardColumn[]): PanelState {
  return refreshed({ ...state, columns });
}

// New text starts on the tab its key names, else on the first column it names; no text, back on
// the workspace you are on. Other tabs can name a key too, in a window's title.
export function withQuery(state: PanelState, query: string): PanelState {
  const next = { ...without(state, 'confirm', 'checking'), query, startOnCurrent: false };
  const board = { ...withoutConfirm(state.board), columns: boardView(next) };
  if (!searching(next)) return { ...next, board: boardStart(board, state.here) };
  const key = typed(next).toUpperCase();
  return { ...next, board: select(board, Math.max(board.columns.findIndex(column => column.tab?.task.ticket === key), 0), -1) };
}

export function shown(state: PanelState, prefix: string, here: string | undefined): PanelState {
  if (state.opening) return state;
  const base = { ...without(state, 'confirm', 'checking', 'here'), prefix, query: prefix, startOnCurrent: true, writing: false, ...(here !== undefined ? { here } : {}) };
  return { ...base, board: boardStart({ ...state.board, columns: boardView(base) }, here) };
}

export function checked(state: PanelState, ticket: string, warnings: string[]): PanelState {
  if (state.checking !== ticket) return state;
  return { ...without(state, 'confirm', 'checking'), confirm: { ticket, warnings } };
}

function close(state: PanelState): Step {
  if (state.confirm === undefined) return { state, handled: true };
  return { state: without(state, 'confirm'), action: { type: 'close', ticket: state.confirm.ticket }, handled: true };
}

function escape(state: PanelState): Step {
  if (state.confirm !== undefined || state.checking !== undefined) return { state: without(state, 'confirm', 'checking'), handled: true };
  if (state.board.confirm !== undefined) return { state: { ...state, board: withoutConfirm(state.board) }, handled: true };
  if (searching(state)) return { state: withQuery(state, state.prefix), handled: true };
  return { state, action: { type: 'hide' }, handled: true };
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

// What a tile or a row on the board opens: a window, the tab, main, or something new.
function boardTarget(state: PanelState, column: number, row: number): Row | undefined {
  const target = state.board.columns[column];
  if (target === undefined) return undefined;
  if (target.create !== undefined) return target.create[row + 1];
  const window = target.windows[row] ?? (target.kind === 'spare' ? target.windows[0] : undefined);
  if (window !== undefined) return { kind: 'window', window, ticket: target.tab?.task.ticket ?? target.workspace };
  if (target.kind === 'home') return { kind: 'main' };
  const { tab } = target;
  if (tab === undefined) return undefined;
  return { kind: 'tab', tab, position: state.tabs.findIndex(candidate => candidate.task.ticket === tab.task.ticket) + 1 };
}

function boardOpen(state: PanelState): Step {
  if (state.confirm !== undefined) return close(state);
  const { board } = state;
  if (board.confirm !== undefined) return { state: { ...state, board: withoutConfirm(board) }, action: { type: 'closeWindow', id: board.confirm }, handled: true };
  if (state.checking !== undefined) return { state, handled: true };
  const row = boardTarget(state, board.column, board.row);
  return row === undefined ? { state, handled: true } : { state, action: { type: 'open', row }, handled: true };
}

// ⌘⌫ on a window asks to close that window; on a tile, the tab, after its close check.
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

export function toggleDetails(state: PanelState): PanelState {
  return { ...without(state, 'confirm'), writing: !state.writing };
}

export function withNotes(state: PanelState, notes: string): PanelState {
  return { ...state, notes };
}

// The details go to another agent in a ticket's tab, and start a new session anywhere else.
function detailsTicket(state: PanelState): string | undefined {
  const tab = selectedColumn(state.board)?.tab;
  return tab !== undefined && tab.draft === undefined ? tab.task.ticket : undefined;
}

export function detailsTarget(state: PanelState): string {
  const ticket = detailsTicket(state);
  return ticket !== undefined ? `Starts another agent in ${ticket}` : 'Starts a new session';
}

// The notes stay until the start succeeds: a failed start must not lose a long text.
export function startWithDetails(state: PanelState): Step {
  const details = state.notes.trim();
  if (details === '' || state.opening) return { state, handled: true };
  const next = { ...state, writing: false };
  const ticket = detailsTicket(state);
  if (ticket !== undefined) return { state: next, action: { type: 'another', ticket, details }, handled: true };
  const create = selectedColumn(state.board)?.create?.[state.board.row + 1];
  const text = create?.kind === 'session' || create?.kind === 'idea' ? create.text : '';
  return { state: next, action: { type: 'open', row: { kind: 'session', text }, details }, handled: true };
}

// Any key the board does not use goes on to the search field.
export function onKey(before: PanelState, { key, meta }: Key): Step {
  const state = { ...before, startOnCurrent: false };
  if (state.writing) {
    if (key === 'Escape' || (meta && key.toLowerCase() === 'd')) return { state: { ...state, writing: false }, handled: true };
    if (meta && key === 'Enter') return startWithDetails(state);
    return { state, handled: false };
  }
  const arrow = ARROWS.find(candidate => candidate === key);
  if (arrow !== undefined) return { state: { ...without(state, 'confirm', 'checking'), board: moveSelection(state.board, arrow) }, handled: true };
  if (state.opening) return { state, handled: true };
  if (key === 'Enter') return boardOpen(state);
  if (key === 'Escape') return escape(state);
  if (!meta) return { state, handled: false };
  const column = selectedColumn(state.board);
  const tab = column?.tab;
  if (key.toLowerCase() === 'd' && column !== undefined) return { state: toggleDetails(state), handled: true };
  if (column?.kind === 'home' && ['t', 'n'].includes(key.toLowerCase())) {
    return { state, action: { type: 'open', row: { kind: 'session', text: '' } }, handled: true };
  }
  if (key === 'Backspace') return boardClose(state);
  if (key.toLowerCase() === 'n') return startAnother(state, tab);
  if (key.toLowerCase() === 'p') return jump(state, tab, 'pr');
  if (key.toLowerCase() === 't') return jump(state, tab, 'session');
  return { state, handled: false };
}

// The pointer over a window or a tile selects it, so the card beside the board describes it.
// While you write details the pointer leaves the selection alone: it says where they go.
export function onBoardHover(state: PanelState, column: number, row: number): PanelState {
  if (state.writing || (state.board.column === column && state.board.row === row)) return state;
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
  if (state.writing) return ['⌘⏎ Start with details', 'esc Close details'];
  const last = searching(state) ? 'esc Clear' : 'Type to search or start a ticket';
  if (selectedColumn(state.board)?.kind === 'home') return ['⏎ Open', '← → ↑ ↓ Move', '⌘N New session', '⌘D Details', last];
  return ['⏎ Open', '← → ↑ ↓ Move', '⌘P PR', '⌘T Agent', '⌘N Another agent', '⌘D Details', '⌘⌫ Close', last];
}
