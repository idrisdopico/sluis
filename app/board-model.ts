import type { TabView } from '../src/domains/status';
import { MAIN_WORKSPACE } from '../src/domains/workspace/open-plan';

// `bundle` is the app's path on disk: its icon is read from there.
export type BoardWindow = { id: string; workspace: string; app: string; title: string; bundle: string };

export type BoardColumn = {
  workspace: string;
  kind: 'home' | 'spare' | 'ticket';
  tab?: TabView;
  windows: BoardWindow[];
};

export type BoardState = {
  columns: readonly BoardColumn[];
  column: number;
  row: number;
  // A window waiting for a second ⏎ before it is closed.
  confirm?: string;
};

export type BoardAction =
  | { type: 'focus'; id: string }
  | { type: 'open'; column: BoardColumn }
  | { type: 'pr'; ticket: string }
  | { type: 'another'; ticket: string }
  | { type: 'close'; id: string }
  | { type: 'hide' };

export type BoardStep = { state: BoardState; action?: BoardAction; handled: boolean };

export const emptyBoard: BoardState = { columns: [], column: 0, row: 0 };

const text = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

// AeroSpace's list-windows --json with window-id, workspace, app-name, window-title, app-bundle-path.
export function parseBoardWindows(json: string, ownApp: string): BoardWindow[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const row = entry as Record<string, unknown>;
    const id = text(row['window-id']);
    const workspace = text(row.workspace);
    const app = text(row['app-name']);
    if (id === '' || workspace === '' || app === ownApp) return [];
    return [{ id, workspace, app, title: text(row['window-title']), bundle: text(row['app-bundle-path']) }];
  });
}

// Home first, then workspaces with windows and no tab, then the tabs in their own order.
export function boardColumns(tabs: readonly TabView[], windows: readonly BoardWindow[]): BoardColumn[] {
  const on = (workspace: string): BoardWindow[] => windows.filter(window => window.workspace === workspace);
  const tabbed = new Set(tabs.map(tab => tab.workspace));
  const spares = [...new Set(windows.map(window => window.workspace))]
    .filter(workspace => workspace !== MAIN_WORKSPACE && !tabbed.has(workspace))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return [
    { workspace: MAIN_WORKSPACE, kind: 'home', windows: on(MAIN_WORKSPACE) },
    ...spares.map(workspace => ({ workspace, kind: 'spare' as const, windows: on(workspace) })),
    ...tabs.map(tab => ({ workspace: tab.workspace, kind: 'ticket' as const, tab, windows: on(tab.workspace) })),
  ];
}

// An agent's terminal is named after the agent; any other window after its title.
export function windowName(window: BoardWindow, tab: TabView | undefined): string {
  if (tab?.terminalId === window.id) return 'Agent';
  const extra = tab?.extraSessions?.find(session => session.windowId === window.id);
  if (extra !== undefined) return `Agent ${extra.number}`;
  return window.title.trim() === '' ? window.app : window.title;
}

export function selectedColumn(state: BoardState): BoardColumn | undefined {
  return state.columns[state.column];
}

export function selectedWindow(state: BoardState): BoardWindow | undefined {
  return selectedColumn(state)?.windows[state.row];
}

function withoutConfirm(state: BoardState): BoardState {
  return { columns: state.columns, column: state.column, row: state.row };
}

function clamp(state: BoardState, column: number, row: number): BoardState {
  const columnAt = Math.max(0, Math.min(column, state.columns.length - 1));
  const count = state.columns[columnAt]?.windows.length ?? 0;
  return { ...withoutConfirm(state), column: columnAt, row: Math.max(0, Math.min(row, count - 1)) };
}

const hasWindow = (columns: readonly BoardColumn[], id: string | undefined): boolean =>
  columns.some(column => column.windows.some(window => window.id === id));

// A refresh keeps the selected window selected, wherever it moved to.
export function withColumns(state: BoardState, columns: readonly BoardColumn[]): BoardState {
  const id = selectedWindow(state)?.id;
  const column = columns.findIndex(candidate => candidate.windows.some(window => window.id === id));
  const next =
    id !== undefined && column !== -1
      ? { ...state, columns, column, row: columns[column]?.windows.findIndex(window => window.id === id) ?? 0 }
      : clamp({ ...state, columns }, state.column, state.row);
  return state.confirm !== undefined && hasWindow(columns, state.confirm) ? { ...next, confirm: state.confirm } : withoutConfirm(next);
}

export function select(state: BoardState, column: number, row: number): BoardState {
  return clamp(state, column, row);
}

function ticketOf(column: BoardColumn | undefined): string | undefined {
  return column?.kind === 'ticket' ? column.tab?.task.ticket : undefined;
}

// Where ⏎ takes you: the selected window, else the column's workspace.
function goAction(state: BoardState): BoardAction | undefined {
  const window = selectedWindow(state);
  if (window !== undefined) return { type: 'focus', id: window.id };
  const column = selectedColumn(state);
  return column === undefined ? undefined : { type: 'open', column };
}

export function boardKey(state: BoardState, key: { key: string; meta: boolean }): BoardStep {
  const column = selectedColumn(state);
  const ticket = ticketOf(column);
  if (state.confirm !== undefined) {
    if (key.key === 'Enter') return { state: withoutConfirm(state), action: { type: 'close', id: state.confirm }, handled: true };
    if (key.key === 'Escape') return { state: withoutConfirm(state), handled: true };
    return { state, handled: true };
  }
  if (key.meta) {
    if (key.key === 'p' && ticket !== undefined && column?.tab?.pullRequest !== undefined) return { state, action: { type: 'pr', ticket }, handled: true };
    if (key.key === 't' && column?.tab !== undefined) {
      const terminal = column.tab.terminalId;
      return { state, action: terminal !== undefined ? { type: 'focus', id: terminal } : { type: 'open', column }, handled: true };
    }
    if (key.key === 'n' && ticket !== undefined) return { state, action: { type: 'another', ticket }, handled: true };
    if (key.key === 'Backspace') {
      const window = selectedWindow(state);
      return { state: window === undefined ? state : { ...state, confirm: window.id }, handled: true };
    }
    return { state, handled: false };
  }
  if (key.key === 'ArrowLeft') return { state: clamp(state, state.column - 1, state.row), handled: true };
  if (key.key === 'ArrowRight') return { state: clamp(state, state.column + 1, state.row), handled: true };
  if (key.key === 'ArrowUp') return { state: clamp(state, state.column, state.row - 1), handled: true };
  if (key.key === 'ArrowDown') return { state: clamp(state, state.column, state.row + 1), handled: true };
  if (key.key === 'Enter') {
    const action = goAction(state);
    return { state, ...(action !== undefined ? { action } : {}), handled: true };
  }
  if (key.key === 'Escape') return { state, action: { type: 'hide' }, handled: true };
  return { state, handled: false };
}

export function boardHints(state: BoardState): string[] {
  const window = selectedWindow(state);
  if (state.confirm !== undefined) return [`⏎ Close ${window?.app ?? 'the window'}`, 'esc Keep it open'];
  return ['⏎ Open', '← → ↑ ↓ Move', '⌘P PR', '⌘T Agent', '⌘N Another agent', '⌘⌫ Close'];
}
