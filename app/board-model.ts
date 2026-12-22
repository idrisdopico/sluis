import type { TabView } from '../src/domains/status';
import { MAIN_WORKSPACE } from '../src/domains/workspace/open-plan';

// `bundle` is the app's path on disk: its icon is read from there.
export type BoardWindow = { id: string; workspace: string; app: string; title: string; bundle: string };

// What typed text can start: the tab for a ticket key, a ticket from an idea, or a session.
export type Create = { kind: 'new'; ticket: string } | { kind: 'idea'; text: string } | { kind: 'session'; text: string };

// The `create` column holds no windows: its tile is the first of `create`, its rows the others.
export type BoardColumn = {
  workspace: string;
  kind: 'home' | 'spare' | 'ticket' | 'create';
  tab?: TabView;
  windows: BoardWindow[];
  create?: Create[];
};

export const CREATE_WORKSPACE = '+';

// `row` -1 is the column's tile, the tab itself; 0 and up are its windows.
export type BoardState = {
  columns: readonly BoardColumn[];
  column: number;
  row: number;
  // The row ← and → aim for: a shorter column in between does not lose it.
  want?: number;
  // A window waiting for a second ⏎ before it is closed.
  confirm?: string;
};

export const emptyBoard: BoardState = { columns: [], column: 0, row: -1 };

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

export function withoutConfirm(state: BoardState): BoardState {
  return { columns: state.columns, column: state.column, row: state.row, ...(state.want !== undefined ? { want: state.want } : {}) };
}

function rowCount(column: BoardColumn | undefined): number {
  if (column === undefined) return 0;
  return column.create !== undefined ? column.create.length - 1 : column.windows.length;
}

export function select(state: BoardState, column: number, row: number): BoardState {
  const columnAt = Math.max(0, Math.min(column, state.columns.length - 1));
  const count = rowCount(state.columns[columnAt]);
  // A row picked here (↑ ↓, the pointer, a refresh) is the one to aim for from now on.
  return { columns: state.columns, column: columnAt, row: Math.max(-1, Math.min(row, count - 1)) };
}

export function moveSelection(state: BoardState, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): BoardState {
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const want = state.want ?? state.row;
    return { ...select(state, state.column + (key === 'ArrowLeft' ? -1 : 1), want), want };
  }
  return select(state, state.column, state.row + (key === 'ArrowDown' ? 1 : -1));
}

// Shown: on the tile of the workspace you are on.
export function boardStart(state: BoardState, here: string | undefined): BoardState {
  const column = state.columns.findIndex(candidate => candidate.workspace === here);
  return select(state, Math.max(column, 0), -1);
}

const hasWindow = (columns: readonly BoardColumn[], id: string | undefined): boolean =>
  columns.some(column => column.windows.some(window => window.id === id));

// A refresh keeps the selection on the same window, wherever it moved to, or on the same tile.
export function withColumns(state: BoardState, columns: readonly BoardColumn[]): BoardState {
  const id = selectedWindow(state)?.id;
  const workspace = selectedColumn(state)?.workspace;
  const windowColumn = columns.findIndex(candidate => candidate.windows.some(window => window.id === id));
  const tileColumn = columns.findIndex(candidate => candidate.workspace === workspace);
  const next =
    id !== undefined && windowColumn !== -1
      ? { ...state, columns, column: windowColumn, row: columns[windowColumn]?.windows.findIndex(window => window.id === id) ?? 0 }
      : select({ ...state, columns }, tileColumn !== -1 ? tileColumn : state.column, id === undefined && selectedColumn(state)?.create === undefined ? -1 : state.row);
  const kept = state.want !== undefined ? { ...next, want: state.want } : next;
  return state.confirm !== undefined && hasWindow(columns, state.confirm) ? { ...kept, confirm: state.confirm } : withoutConfirm(kept);
}

export type Span = { left: number; right: number };

// A column counts as more to that side unless at least half of it is in view.
export function columnsOutOfView(columns: readonly Span[], view: Span): { left: number; right: number } {
  const middle = (span: Span): number => (span.left + span.right) / 2;
  return {
    left: columns.filter(span => middle(span) < view.left).length,
    right: columns.filter(span => middle(span) > view.right).length,
  };
}

// Typed text keeps the columns it names: by ticket, tab title or workspace, or by a window's app or title.
export function filterColumns(columns: readonly BoardColumn[], typed: string): BoardColumn[] {
  const needle = typed.trim().toLowerCase();
  if (needle === '') return [...columns];
  const has = (value: string | undefined): boolean => value?.toLowerCase().includes(needle) === true;
  return columns.filter(
    column =>
      has(column.workspace) ||
      has(column.tab?.task.ticket) ||
      has(column.tab?.title) ||
      column.windows.some(window => has(window.app) || has(window.title)),
  );
}
