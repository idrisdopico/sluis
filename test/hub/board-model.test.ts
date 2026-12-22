import { describe, expect, it } from 'vitest';

import { boardColumns, boardHints, boardKey, emptyBoard, parseBoardWindows, select, selectedWindow, windowName, withColumns } from '../../app/board-model';
import type { BoardState, BoardWindow } from '../../app/board-model';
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
const press = (state: BoardState, key: string, meta = false) => boardKey(state, { key, meta });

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

  it('moves the selection with the arrows, staying inside the board and its columns', () => {
    let state = board();
    state = press(state, 'ArrowLeft').state;
    expect(selectedWindow(state)?.id).toBe('1');
    state = press(press(press(state, 'ArrowRight').state, 'ArrowRight').state, 'ArrowRight').state;
    state = press(press(state, 'ArrowDown').state, 'ArrowDown').state;
    expect(selectedWindow(state)?.id).toBe('3');
    state = press(state, 'ArrowRight').state;
    expect(selectedWindow(state)?.id).toBe('6');
    expect(selectedWindow(press(state, 'ArrowRight').state)?.id).toBe('6');
  });

  it('goes to the selected window on enter and hides on escape', () => {
    expect(press(select(board(), 3, 1), 'Enter').action).toEqual({ type: 'focus', id: '3' });
    expect(press(board(), 'Escape').action).toEqual({ type: 'hide' });
  });

  it("opens the tab's PR, its agent and another agent from the selected column only when it has them", () => {
    const ticket = select(board(), 3, 1);
    expect(press(ticket, 'p', true).action).toEqual({ type: 'pr', ticket: 'ABC-1' });
    expect(press(ticket, 't', true).action).toEqual({ type: 'focus', id: '2' });
    expect(press(ticket, 'n', true).action).toEqual({ type: 'another', ticket: 'ABC-1' });
    const noPr = select(board(), 4, 0);
    expect(press(noPr, 'p', true).action).toBeUndefined();
    expect(press(noPr, 't', true).action).toMatchObject({ type: 'open' });
    expect(press(board(), 'n', true).action).toBeUndefined();
  });

  it('asks before closing a window, and closes only on a second enter', () => {
    const asked = press(select(board(), 3, 0), 'Backspace', true).state;
    expect(asked.confirm).toBe('2');
    expect(boardHints(asked)).toEqual(['⏎ Close iTerm2', 'esc Keep it open']);
    expect(press(asked, 'ArrowRight').state.confirm).toBe('2');
    expect(press(asked, 'Escape').state.confirm).toBeUndefined();
    const closed = press(asked, 'Enter');
    expect(closed.action).toEqual({ type: 'close', id: '2' });
    expect(closed.state.confirm).toBeUndefined();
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
});
