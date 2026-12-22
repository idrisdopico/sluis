import { describe, expect, it } from 'vitest';

import { boardColumns } from '../../app/board-model';
import type { BoardWindow } from '../../app/board-model';
import { checked, emptyPanel, onBoardClick, onBoardHover, onClick, onKey, panelHints, panelLayout, panelRows, searching, selectedRow, shown, withBoard, withQuery, withTabs } from '../../app/panel-model';
import type { PanelState, Row } from '../../app/panel-model';
import type { TabView } from '../../src/domains/status';

function tab(ticket: string, extra: Partial<TabView> = {}): TabView {
  return {
    task: { ticket, stage: 'build', stageIndex: 1, finished: false } as TabView['task'],
    title: `Title of ${ticket}`,
    workspace: ticket,
    windows: [{ id: `w-${ticket}`, app: 'iTerm2', title: ticket }],
    current: false,
    status: 'working',
    detail: 'Building',
    ...extra,
  };
}

const TABS = [tab('ABC-1'), tab('ABC-2'), tab('NEW-1', { draft: 'idea' }), tab('SESSION-1', { draft: 'session' })];
// Keys work on the list only once something is typed; "i" matches every row, main and New session too.
const panel = (extra: Partial<PanelState> = {}): PanelState => ({ ...emptyPanel, tabs: TABS, query: 'i', ...extra });
const kinds = (rows: readonly Row[]) => rows.map(row => (row.kind === 'tab' ? row.tab.task.ticket : row.kind));
const press = (state: PanelState, key: string, meta = false) => onKey(state, { key, meta, caretAtEnd: true });
const select = (state: PanelState, name: string): PanelState => ({ ...state, selected: kinds(panelRows(state)).indexOf(name) });

describe('the rows of the panel', () => {
  it('lists main, every tab and New session when nothing is typed, the prefix alone included', () => {
    expect(kinds(panelRows(panel({ query: '' })))).toEqual(['main', 'ABC-1', 'ABC-2', 'NEW-1', 'SESSION-1', 'session']);
    expect(kinds(panelRows(panel({ prefix: 'ABC-', query: 'ABC-' })))).toEqual(kinds(panelRows(panel({ query: '' }))));
  });

  it('searches tabs by key and title, with New ticket and New session after the matches', () => {
    expect(kinds(panelRows(panel({ query: 'of abc-2' })))).toEqual(['ABC-2', 'idea', 'session']);
  });

  it('offers a new tab first for a key that has no tab, and no session for a key', () => {
    expect(kinds(panelRows(panel({ query: 'abc-9' })))).toEqual(['new']);
    expect(kinds(panelRows(panel({ query: 'ABC-1' })))).toEqual(['ABC-1']);
  });

  it('shows the windows of the expanded tab under it', () => {
    expect(kinds(panelRows(panel({ expanded: 'ABC-1' })))).toEqual(['main', 'ABC-1', 'window', 'ABC-2', 'NEW-1', 'SESSION-1', 'session']);
  });
});

describe('the layout of the panel', () => {
  it('puts a header before each kind of tab and keeps New session apart', () => {
    const { list, pinned } = panelLayout(panelRows(panel()));

    expect(list.map(item => (item.type === 'header' ? `# ${item.label}` : kinds([item.row])[0]))).toEqual([
      'main', '# Tickets', 'ABC-1', 'ABC-2', '# Ideas', 'NEW-1', '# Sessions', 'SESSION-1',
    ]);
    expect(pinned.map(item => item.type === 'row' && item.row.kind)).toEqual(['session']);
  });

  it('numbers rows by their place among the rows: a header takes no place', () => {
    const { list, pinned } = panelLayout(panelRows(panel()));
    const indexes = [...list, ...pinned].flatMap(item => (item.type === 'row' ? [item.index] : []));

    expect(indexes).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe('keys and clicks in the panel', () => {
  it('opens the same row on a click as on ⏎, for every kind of row', () => {
    const state = panel({ expanded: 'ABC-1' });

    panelRows(state).forEach((row, index) => {
      const byKey = press({ ...state, selected: index }, 'Enter');
      const byClick = onClick(state, index);
      expect(byClick.action).toEqual({ type: 'open', row });
      expect(byClick.action).toEqual(byKey.action);
    });
  });

  it('moves the selection with the arrows and wraps around', () => {
    const last = panelRows(panel()).length - 1;

    expect(press(panel(), 'ArrowUp').state.selected).toBe(last);
    expect(press(panel({ selected: last }), 'ArrowDown').state.selected).toBe(0);
  });

  it('asks before closing: ⌘⌫ checks, ⏎ then closes, esc keeps the tab', () => {
    const start = press(select(panel(), 'ABC-2'), 'Backspace', true);
    expect(start.action).toEqual({ type: 'check', ticket: 'ABC-2' });

    const asked = checked(start.state, 'ABC-2', ['An agent may still be working']);
    expect(asked.confirm).toEqual({ ticket: 'ABC-2', warnings: ['An agent may still be working'] });
    expect(press(asked, 'Enter').action).toEqual({ type: 'close', ticket: 'ABC-2' });
    expect(press(asked, 'Escape').state.confirm).toBeUndefined();
    expect(press(asked, 'Escape').action).toBeUndefined();
  });

  it('does not open the tab on ⏎ while its close check is still running', () => {
    const { state } = press(select(panel(), 'ABC-2'), 'Backspace', true);

    expect(press(state, 'Enter').action).toBeUndefined();
  });

  it('drops a close check that comes back after you moved on', () => {
    const { state } = press(select(panel(), 'ABC-2'), 'Backspace', true);
    const moved = press(state, 'ArrowDown').state;

    expect(checked(moved, 'ABC-2', []).confirm).toBeUndefined();
  });

  it('closes nothing for a row that is no tab', () => {
    expect(press(select(panel(), 'main'), 'Backspace', true).action).toBeUndefined();
    expect(press(select(panel(), 'session'), 'Backspace', true).action).toBeUndefined();
  });

  it('clears a search on esc before it hides the panel', () => {
    const typed = withQuery(panel({ prefix: 'ABC-' }), 'ABC-2');
    const cleared = press(typed, 'Escape');

    expect(cleared.state.query).toBe('ABC-');
    expect(cleared.action).toBeUndefined();
    expect(press(cleared.state, 'Escape').action).toEqual({ type: 'hide' });
  });

  it('takes no key but the arrows, and no click, while something is opening', () => {
    const busy = panel({ opening: true });

    expect(press(busy, 'Enter').action).toBeUndefined();
    expect(press(busy, 'Escape').action).toBeUndefined();
    expect(onClick(busy, 1).action).toBeUndefined();
  });

  it('shows and hides the windows of a tab with → and ←, staying on the tab', () => {
    const open = press(select(panel(), 'ABC-2'), 'ArrowRight');
    expect(open.state.expanded).toBe('ABC-2');
    expect(kinds([selectedRow(open.state) as Row])).toEqual(['ABC-2']);

    expect(press(open.state, 'ArrowLeft').state.expanded).toBeUndefined();
    expect(press(select(panel(), 'main'), 'ArrowRight').handled).toBe(false);
    expect(onKey(select(panel(), 'ABC-2'), { key: 'ArrowRight', meta: false, caretAtEnd: false }).handled).toBe(false);
  });
});

describe('the selection across a refresh', () => {
  it('stays on the same tab when the list is reordered', () => {
    const state = select(panel(), 'ABC-2');

    const next = withTabs(state, [tab('ABC-2'), tab('ABC-1'), TABS[2] as TabView, TABS[3] as TabView]);

    expect(kinds([selectedRow(next) as Row])).toEqual(['ABC-2']);
  });

  it('stays in range when the selected tab is gone', () => {
    const state = select(panel(), 'session');

    const next = withTabs(state, [tab('ABC-1')]);

    expect(selectedRow(next)).toBeDefined();
  });

  it('starts on the tab you are on when the panel is shown, also once its tabs arrive', () => {
    const fresh = shown({ ...emptyPanel }, 'ABC-', 'ABC-2');

    expect(kinds([selectedRow(withTabs(fresh, TABS)) as Row])).toEqual(['ABC-2']);
  });

  it('starts on main when you are there, and resets what was typed', () => {
    const state = shown(withQuery(panel(), 'something'), 'ABC-', 'main');

    expect(state.query).toBe('ABC-');
    expect(kinds([selectedRow(state) as Row])).toEqual(['main']);
  });
});

describe("jumping to a ticket's PR or agent", () => {
  const tabs = [tab('ABC-1', { pullRequest: 7, terminalId: '42' }), tab('ABC-2')];

  it("shows the PR on ⌘P, only once Sluis knows it", () => {
    expect(press(select(panel({ tabs }), 'ABC-1'), 'p', true).action).toEqual({ type: 'pr', ticket: 'ABC-1' });
    const step = press(select(panel({ tabs }), 'ABC-2'), 'p', true);
    expect(step.action).toBeUndefined();
    expect(step.handled).toBe(true);
  });

  it("goes to the agent's terminal on ⌘T, or opens the tab when its window is not known", () => {
    expect(press(select(panel({ tabs }), 'ABC-1'), 't', true).action).toEqual({ type: 'session', ticket: 'ABC-1', windowId: '42' });
    expect(press(select(panel({ tabs }), 'ABC-2'), 't', true).action).toEqual({ type: 'session', ticket: 'ABC-2' });
  });

  it('does nothing on main, New session, or without ⌘', () => {
    for (const row of ['main', 'session']) expect(press(select(panel({ tabs }), row), 't', true).action).toBeUndefined();
    expect(press(select(panel({ tabs }), 'ABC-1'), 'p').action).toBeUndefined();
  });
});

describe('another session from the panel', () => {
  it('asks for another session of the selected ticket on ⌘N', () => {
    expect(press(select(panel(), 'ABC-2'), 'n', true).action).toEqual({ type: 'another', ticket: 'ABC-2' });
  });

  it('does nothing for an idea, a session of your own, main, or N without ⌘', () => {
    for (const row of ['NEW-1', 'SESSION-1', 'main', 'session']) {
      expect(press(select(panel(), row), 'n', true).action).toBeUndefined();
    }
    expect(press(select(panel(), 'ABC-2'), 'n').action).toBeUndefined();
  });
});

describe('the board, while nothing is typed', () => {
  const win = (id: string, workspace: string, app = 'iTerm2'): BoardWindow => ({ id, workspace, app, title: '', bundle: '' });
  const tabs = [tab('ABC-1', { pullRequest: 7, terminalId: '2' }), tab('ABC-2')];
  const windows = [win('1', 'main', 'Slack'), win('2', 'ABC-1'), win('3', 'ABC-1', 'Dia'), win('4', '3', 'Dia')];
  const board = (extra: Partial<PanelState> = {}): PanelState =>
    withBoard(shown({ ...emptyPanel, tabs, ...extra }, 'ABC-', 'ABC-1'), boardColumns(tabs, windows));
  const at = (state: PanelState, column: number, row: number): PanelState => onBoardHover(state, column, row);

  it('shows the board until something past the prefix is typed, and starts on the tile you are on', () => {
    const state = board();
    expect(searching(state)).toBe(false);
    expect(searching(withQuery(state, 'ABC-9'))).toBe(true);
    expect(state.board.columns.map(column => column.workspace)).toEqual(['main', '3', 'ABC-1', 'ABC-2']);
    expect({ column: state.board.column, row: state.board.row }).toEqual({ column: 2, row: -1 });
    expect(panelHints(state).at(-1)).toBe('Type to search or start a ticket');
  });

  it('moves over the board with the arrows and opens a tile, a window and main on ⏎ or a click', () => {
    const state = board();
    const down = press(state, 'ArrowDown').state;
    expect(press(down, 'Enter').action).toEqual({ type: 'open', row: { kind: 'window', window: windows[1], ticket: 'ABC-1' } });
    expect(press(state, 'Enter').action).toMatchObject({ type: 'open', row: { kind: 'tab', position: 1 } });
    const home = press(press(state, 'ArrowLeft').state, 'ArrowLeft').state;
    expect(press(home, 'Enter').action).toEqual({ type: 'open', row: { kind: 'main' } });
    expect(onBoardClick(state, 1, -1).action).toEqual({ type: 'open', row: { kind: 'window', window: windows[3], ticket: '3' } });
    expect(onBoardClick(state, 2, 1).action).toEqual(press(press(down, 'ArrowDown').state, 'Enter').action);
  });

  it('closes a tab from its tile with the same check as the list, and a window only after a second ⏎', () => {
    const tile = press(board(), 'Backspace', true);
    expect(tile.action).toEqual({ type: 'check', ticket: 'ABC-1' });
    const asked = checked(tile.state, 'ABC-1', ['An agent may still be working']);
    expect(press(asked, 'Enter').action).toEqual({ type: 'close', ticket: 'ABC-1' });

    const window = press(at(board(), 2, 0), 'Backspace', true);
    expect(window.action).toBeUndefined();
    expect(panelHints(window.state)).toEqual(['⏎ Close iTerm2', 'esc Keep it open']);
    expect(press(window.state, 'Escape').state.board.confirm).toBeUndefined();
    expect(press(window.state, 'Enter').action).toEqual({ type: 'closeWindow', id: '2' });
  });

  it("opens the selected tab's PR, its agent and another agent, and nothing for main", () => {
    const state = board();
    expect(press(state, 'p', true).action).toEqual({ type: 'pr', ticket: 'ABC-1' });
    expect(press(state, 't', true).action).toEqual({ type: 'session', ticket: 'ABC-1', windowId: '2' });
    expect(press(state, 'n', true).action).toEqual({ type: 'another', ticket: 'ABC-1' });
    const home = at(state, 0, -1);
    for (const key of ['p', 't', 'n', 'Backspace']) expect(press(home, key, true).action).toBeUndefined();
  });

  it('hides on esc, and lets every other key reach the search field', () => {
    expect(press(board(), 'Escape').action).toEqual({ type: 'hide' });
    expect(press(board(), 'a').handled).toBe(false);
    expect(press(board(), 'Backspace').handled).toBe(false);
  });
});
