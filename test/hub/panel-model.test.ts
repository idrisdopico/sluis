import { describe, expect, it } from 'vitest';

import { boardColumns } from '../../app/board-model';
import type { BoardWindow } from '../../app/board-model';
import { checked, creates, detailsTarget, emptyPanel, onBoardClick, onBoardHover, onKey, panelHints, searching, shown, withBoard, withNotes, withQuery, withTabs } from '../../app/panel-model';
import type { PanelState } from '../../app/panel-model';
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

const press = (state: PanelState, key: string, meta = false) => onKey(state, { key, meta });

describe('the board', () => {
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

  it("opens the selected tab's PR, its agent and another agent", () => {
    const state = board();
    expect(press(state, 'p', true).action).toEqual({ type: 'pr', ticket: 'ABC-1' });
    expect(press(state, 't', true).action).toEqual({ type: 'session', ticket: 'ABC-1', windowId: '2' });
    expect(press(state, 'n', true).action).toEqual({ type: 'another', ticket: 'ABC-1' });
  });

  it('starts a new session from main with ⌘T or ⌘N, and has no PR or close there', () => {
    const home = at(board(), 0, -1);
    for (const key of ['t', 'n']) expect(press(home, key, true).action).toEqual({ type: 'open', row: { kind: 'session', text: '' } });
    for (const key of ['p', 'Backspace']) expect(press(home, key, true).action).toBeUndefined();
    expect(panelHints(home)).toContain('⌘N New session');
    expect(panelHints(home)).not.toContain('⌘N Another agent');
  });

  describe('details for an agent', () => {
    const writing = (state: PanelState, notes: string): PanelState => withNotes(press(state, 'd', true).state, notes);

    it('opens with ⌘D, and lets every key but ⌘⏎ and esc reach the field, arrows and ⏎ too', () => {
      const open = writing(board(), 'Line one');
      expect(open.writing).toBe(true);
      for (const key of ['ArrowLeft', 'ArrowDown', 'Enter', 'a', 'Backspace']) expect(press(open, key).handled).toBe(false);
      expect(press(open, 'ArrowRight').state.board).toBe(open.board);
      expect(panelHints(open)).toEqual(['⌘⏎ Start with details', 'esc Close details']);
    });

    it('starts another agent in the selected ticket with ⌘⏎', () => {
      const step = press(writing(board(), '  Check the e2e first.\n'), 'Enter', true);
      expect(step.action).toEqual({ type: 'another', ticket: 'ABC-1', details: 'Check the e2e first.' });
      expect(step.state.writing).toBe(false);
      expect(step.state.notes).toBe('  Check the e2e first.\n');
    });

    it('starts a new session from main, and says so', () => {
      const home = writing(at(board(), 0, -1), 'Why is CI slow?');
      expect(detailsTarget(home)).toBe('Starts a new session');
      expect(press(home, 'Enter', true).action).toEqual({ type: 'open', row: { kind: 'session', text: '' }, details: 'Why is CI slow?' });
    });

    it('starts nothing without details, and keeps them when esc closes the field', () => {
      expect(press(writing(board(), '   '), 'Enter', true).action).toBeUndefined();
      const closed = press(writing(board(), 'Keep me'), 'Escape').state;
      expect([closed.writing, closed.notes]).toEqual([false, 'Keep me']);
      expect(press(closed, 'd', true).state.notes).toBe('Keep me');
    });

    it('keeps the selection while the pointer moves over the board, so the target stays put', () => {
      const open = writing(board(), 'Notes');
      expect(at(open, 0, -1)).toBe(open);
      expect(detailsTarget(open)).toBe('Starts another agent in ABC-1');
    });
  });

  it('hides on esc, and lets every other key reach the search field', () => {
    expect(press(board(), 'Escape').action).toEqual({ type: 'hide' });
    expect(press(board(), 'a').handled).toBe(false);
    expect(press(board(), 'Backspace').handled).toBe(false);
  });
});

describe('typing on the board', () => {
  const win = (id: string, workspace: string, app = 'iTerm2', title = ''): BoardWindow => ({ id, workspace, app, title, bundle: '' });
  const tabs = [tab('ABC-1', { title: 'Safari button' }), tab('ABC-2', { title: 'Speel knop' })];
  const windows = [win('1', 'main', 'Slack'), win('2', 'ABC-1'), win('3', 'ABC-2', 'Dia', 'PR #9')];
  const board = (): PanelState => withBoard(shown({ ...emptyPanel, tabs }, 'ABC-', 'main'), boardColumns(tabs, windows));
  const typed = (text: string): PanelState => withQuery(board(), text);
  const names = (state: PanelState) => state.board.columns.map(column => column.create?.map(create => create.kind).join('+') ?? column.workspace);

  it('keeps the columns the text names: by ticket, title, workspace, app or window title', () => {
    expect(names(typed('ABC-1'))).toEqual(['ABC-1']);
    expect(names(typed('safari'))).toEqual(['ABC-1', 'session+idea']);
    expect(names(typed('slack'))).toEqual(['main', 'session+idea']);
    expect(names(typed('pr #9'))).toEqual(['ABC-2', 'session+idea']);
  });

  it('offers what the text can start last: a new tab for an unknown key, else a ticket and a session', () => {
    expect(creates(typed('ABC-9'))).toEqual([{ kind: 'new', ticket: 'ABC-9' }]);
    expect(creates(typed('abc-1'))).toEqual([]);
    expect(creates(typed('fix the menu'))).toEqual([{ kind: 'session', text: 'fix the menu' }, { kind: 'idea', text: 'fix the menu' }]);
    expect(creates(typed('fi'))).toEqual([{ kind: 'session', text: 'fi' }]);
    expect(creates(typed('ABC-'))).toEqual([]);
  });

  it('starts on the tab a typed key names, even when another tab mentions that key first', () => {
    const mentions = [win('1', 'main', 'Slack'), win('3', 'ABC-1', 'Dia', 'Review ABC-2'), win('2', 'ABC-2')];
    const state = withQuery(withBoard(shown({ ...emptyPanel, tabs }, 'ABC-', 'main'), boardColumns(tabs, mentions)), 'ABC-2');
    expect(names(state)).toEqual(['ABC-1', 'ABC-2']);
    expect(press(state, 'Enter').action).toMatchObject({ type: 'open', row: { kind: 'tab', tab: { task: { ticket: 'ABC-2' } } } });
  });

  it('starts on the first match, so a match wins ⏎, and on what it can start when nothing matches', () => {
    expect(press(typed('speel'), 'Enter').action).toMatchObject({ type: 'open', row: { kind: 'tab', tab: { task: { ticket: 'ABC-2' } } } });
    expect(press(typed('ABC-9'), 'Enter').action).toEqual({ type: 'open', row: { kind: 'new', ticket: 'ABC-9' } });
    const idea = typed('fix the menu');
    expect(press(idea, 'Enter').action).toEqual({ type: 'open', row: { kind: 'session', text: 'fix the menu' } });
    expect(press(press(idea, 'ArrowDown').state, 'Enter').action).toEqual({ type: 'open', row: { kind: 'idea', text: 'fix the menu' } });
    expect(onBoardClick(idea, 0, -1).action).toEqual({ type: 'open', row: { kind: 'session', text: 'fix the menu' } });
    expect(onBoardClick(idea, 0, 0).action).toEqual({ type: 'open', row: { kind: 'idea', text: 'fix the menu' } });
  });

  it('stays on the same start row when the board or the tabs refresh', () => {
    const idea = press(typed('fix the menu'), 'ArrowDown').state;
    const after = withTabs(withBoard(idea, boardColumns(tabs, windows)), tabs);
    expect(press(after, 'Enter').action).toEqual({ type: 'open', row: { kind: 'idea', text: 'fix the menu' } });
  });

  it('clears the text on esc and goes back to the whole board, then hides', () => {
    const cleared = press(typed('speel'), 'Escape');
    expect(cleared.state.query).toBe('ABC-');
    expect(cleared.action).toBeUndefined();
    expect(names(cleared.state)).toEqual(['main', 'ABC-1', 'ABC-2']);
    expect(press(cleared.state, 'Escape').action).toEqual({ type: 'hide' });
    expect(panelHints(typed('speel')).at(-1)).toBe('esc Clear');
  });

  it('takes no ⏎ or esc while something is opening', () => {
    const busy = { ...typed('ABC-9'), opening: true };
    expect(press(busy, 'Enter').action).toBeUndefined();
    expect(press(busy, 'Escape').action).toBeUndefined();
  });

  it('drops a close check that comes back after you moved on', () => {
    const { state } = press(typed('ABC-2'), 'Backspace', true);
    expect(press(state, 'Enter').action).toBeUndefined();
    const moved = press(state, 'ArrowDown').state;
    expect(checked(moved, 'ABC-2', []).confirm).toBeUndefined();
  });
});
