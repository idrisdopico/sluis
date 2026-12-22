import { describe, expect, it } from 'vitest';

import { boardColumns, boardStart, columnsOutOfView, emptyBoard, moveSelection, parseBoardWindows, select, selectedWindow, windowName, withColumns } from '../../app/board-model';
import type { BoardColumn, BoardState, BoardWindow } from '../../app/board-model';
import type { TabView } from '../../src/domains/status';

function tab(ticket: string, extra: Partial<TabView> = {}): TabView {
  return {
    task: { ticket, stage: 'build', stageIndex: 1, finished: false } as TabView['task'],
    title: `Title of ${ticket}`,
    workspace: ticket,
    windows: [],
    current: false,
    status: 'working',
    detail: 'Building',
    ...extra,
  };
}

const win = (id: string, workspace: string, app = 'iTerm2', title = ''): BoardWindow => ({ id, workspace, app, title, bundle: `/Applications/${app}.app` });

const WINDOWS = [win('1', 'main', 'Slack'), win('2', 'ABC-1'), win('3', 'ABC-1', 'Dia', 'PR #7'), win('4', '3', 'Dia'), win('5', '10', 'Dia'), win('6', 'ABC-2')];
const TABS = [tab('ABC-1', { terminalId: '2', pullRequest: 7 }), tab('ABC-2')];
const board = (extra: Partial<BoardState> = {}): BoardState => ({ ...emptyBoard, columns: boardColumns(TABS, WINDOWS), ...extra });

describe('the board', () => {
  it('reads every window with its app path and leaves out its own', () => {
    const json = JSON.stringify([
      { 'window-id': 9, workspace: 'main', 'app-name': 'Slack', 'window-title': 'General', 'app-bundle-path': '/Applications/Slack.app' },
      { 'window-id': 10, workspace: 'main', 'app-name': 'Sluis', 'window-title': '', 'app-bundle-path': '/Applications/Sluis.app' },
      { workspace: 'main', 'app-name': 'Broken' },
    ]);
    expect(parseBoardWindows(json, 'Sluis')).toEqual([{ id: '9', workspace: 'main', app: 'Slack', title: 'General', bundle: '/Applications/Slack.app' }]);
  });

  it('puts home first, then workspaces without a tab in number order, then the tabs', () => {
    const columns = boardColumns(TABS, WINDOWS);
    expect(columns.map(column => `${column.kind}:${column.workspace}:${column.windows.map(window => window.id).join(',')}`)).toEqual([
      'home:main:1',
      'spare:3:4',
      'spare:10:5',
      'ticket:ABC-1:2,3',
      'ticket:ABC-2:6',
    ]);
  });

  it('names an agent terminal after the agent and other windows after their title or app', () => {
    const first = TABS[0];
    expect(windowName(win('2', 'ABC-1'), first)).toBe('Agent');
    expect(windowName(win('8', 'ABC-1'), { ...tab('ABC-1'), extraSessions: [{ number: 2, windowId: '8' }] })).toBe('Agent 2');
    expect(windowName(win('3', 'ABC-1', 'Dia', 'PR #7'), first)).toBe('PR #7');
    expect(windowName(win('4', '3', 'Dia'), undefined)).toBe('Dia');
  });

  it('moves the selection with the arrows from tile to windows, staying inside the board', () => {
    let state = board();
    expect(state.row).toBe(-1);
    state = moveSelection(state, 'ArrowLeft');
    expect(state.column).toBe(0);
    state = moveSelection(moveSelection(moveSelection(state, 'ArrowRight'), 'ArrowRight'), 'ArrowRight');
    state = moveSelection(moveSelection(moveSelection(state, 'ArrowDown'), 'ArrowDown'), 'ArrowDown');
    expect(selectedWindow(state)?.id).toBe('3');
    state = moveSelection(state, 'ArrowRight');
    expect(selectedWindow(state)?.id).toBe('6');
    expect(selectedWindow(moveSelection(state, 'ArrowRight'))?.id).toBe('6');
    expect(moveSelection(moveSelection(state, 'ArrowUp'), 'ArrowUp').row).toBe(-1);
  });

  it('comes back to the row it left when ← → pass a shorter column', () => {
    const column = (workspace: string, count: number): BoardColumn => ({
      workspace,
      kind: 'spare',
      windows: Array.from({ length: count }, (_, index) => win(`${workspace}-${index}`, workspace)),
    });
    let state = select({ ...emptyBoard, columns: [column('1', 5), column('2', 1)] }, 0, 4);
    state = moveSelection(state, 'ArrowRight');
    expect(selectedWindow(state)?.id).toBe('2-0');
    state = moveSelection(state, 'ArrowLeft');
    expect(selectedWindow(state)?.id).toBe('1-4');
    const empty = { ...emptyBoard, columns: [column('1', 5), column('2', 0)] };
    const passing = withColumns(moveSelection(select(empty, 0, 4), 'ArrowRight'), empty.columns);
    expect(selectedWindow(moveSelection(passing, 'ArrowLeft'))?.id).toBe('1-4');
    state = moveSelection(moveSelection(moveSelection(state, 'ArrowRight'), 'ArrowUp'), 'ArrowLeft');
    expect(state.row).toBe(-1);
  });

  it('starts on the tile of the workspace you are on, or on home', () => {
    expect(boardStart(board(), 'ABC-1')).toMatchObject({ column: 3, row: -1 });
    expect(boardStart(board(), 'gone')).toMatchObject({ column: 0, row: -1 });
  });

  it('keeps the selected window selected when a refresh moves it, and drops a close whose window is gone', () => {
    const state = { ...select(board(), 3, 1), confirm: '3' };
    const moved = withColumns(state, boardColumns(TABS, WINDOWS.map(window => (window.id === '3' ? { ...window, workspace: 'ABC-2' } : window))));
    expect(moved.column).toBe(4);
    expect(selectedWindow(moved)?.id).toBe('3');
    expect(moved.confirm).toBe('3');
    const gone = withColumns(state, boardColumns(TABS, WINDOWS.filter(window => window.id !== '3')));
    expect(selectedWindow(gone)?.id).toBe('2');
    expect(gone.confirm).toBeUndefined();
  });

  it('keeps a selected tile on its tab when the columns before it change', () => {
    const state = select(board(), 3, -1);
    const next = withColumns(state, boardColumns(TABS, WINDOWS.filter(window => window.workspace !== '3')));
    expect(next.columns[next.column]?.workspace).toBe('ABC-1');
    expect(next.row).toBe(-1);
  });
});

describe('columnsOutOfView', () => {
  const columns = [0, 1, 2, 3, 4].map(index => ({ left: index * 100, right: index * 100 + 90 }));

  it('counts the columns cut off on each side', () => {
    expect(columnsOutOfView(columns, { left: 150, right: 350 })).toEqual({ left: 2, right: 1 });
  });

  it('counts none when everything fits', () => {
    expect(columnsOutOfView(columns, { left: 0, right: 500 })).toEqual({ left: 0, right: 0 });
  });

  it('counts a column more than half hidden as out of view', () => {
    expect(columnsOutOfView(columns, { left: 0, right: 430 })).toEqual({ left: 0, right: 1 });
  });
});
