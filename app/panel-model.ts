import type { TabView, TabWindow } from '../src/domains/status';
import { MAIN_WORKSPACE } from '../src/domains/workspace/open-plan';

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
};

export type Action =
  | { type: 'open'; row: Row }
  | { type: 'close'; ticket: string }
  | { type: 'check'; ticket: string }
  | { type: 'another'; ticket: string }
  | { type: 'pr'; ticket: string }
  | { type: 'session'; ticket: string; windowId?: string }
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

export const emptyPanel: PanelState = { tabs: [], query: '', prefix: '', selected: 0, opening: false, startOnCurrent: false };

export function panelRows(state: PanelState): Row[] {
  // The pre-filled prefix alone is not a search yet.
  const text = state.query.trim() === state.prefix ? '' : state.query.trim();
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
  return { ...without(state, 'confirm', 'checking', 'expanded'), query, selected: 0, startOnCurrent: false };
}

export function shown(state: PanelState, prefix: string, here: string | undefined): PanelState {
  if (state.opening) return state;
  const base = { ...without(state, 'confirm', 'checking', 'expanded', 'here'), prefix, query: prefix, ...(here !== undefined ? { here } : {}) };
  return { ...base, selected: startRow(panelRows(base), here), startOnCurrent: true };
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
function startAnother(state: PanelState): Step {
  const row = selectedRow(state);
  if (row?.kind !== 'tab' || row.tab.draft !== undefined) return { state, handled: true };
  return { state: without(state, 'confirm'), action: { type: 'another', ticket: row.tab.task.ticket }, handled: true };
}

// Straight to the ticket's PR, or to its agent's terminal: without its window, the tab opens.
function jump(state: PanelState, to: 'pr' | 'session'): Step {
  const row = selectedRow(state);
  if (row?.kind !== 'tab') return { state, handled: true };
  const { tab } = row;
  const ticket = tab.task.ticket;
  if (to === 'pr') return tab.pullRequest === undefined ? { state, handled: true } : { state, action: { type: 'pr', ticket }, handled: true };
  return { state, action: { type: 'session', ticket, ...(tab.terminalId !== undefined ? { windowId: tab.terminalId } : {}) }, handled: true };
}

export function onKey(before: PanelState, { key, meta, caretAtEnd }: Key): Step {
  const state = { ...before, startOnCurrent: false };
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
  if (key.toLowerCase() === 'n' && meta) return startAnother(state);
  if (key.toLowerCase() === 'p' && meta) return jump(state, 'pr');
  if (key.toLowerCase() === 't' && meta) return jump(state, 'session');
  if (key === 'Escape') return escape(state);
  return { state, handled: false };
}

// A click opens the row, exactly as ⏎ on it does.
export function onClick(state: PanelState, index: number): Step {
  if (state.opening || index < 0 || index >= panelRows(state).length) return { state, handled: false };
  return open({ ...without(state, 'confirm', 'checking'), selected: index, startOnCurrent: false });
}
