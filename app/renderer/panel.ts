import { ticketFromPaste } from '../../src/domains/workspace/ticket-key';

import type { BoardColumn, BoardWindow } from '../board-model';
import type { BoardUpdate, CliResult, MenuItem, SluisBridge } from '../bridge';
import { checked, emptyPanel, onBoardClick, onBoardHover, onKey, panelHints, shown, startWithDetails, toggleDetails, withBoard, withNotes, withQuery, withTabs } from '../panel-model';
import type { Action, PanelState, Row, Step } from '../panel-model';

import { drawBoard, endDrag, isDragging, watchMore } from './board-view';
import type { BoardHandlers } from './board-view';
import { element } from './draw';

function bridge(): SluisBridge {
  const value: unknown = Reflect.get(window, 'sluis');
  if (typeof value !== 'object' || value === null) throw new Error('The Sluis bridge is missing.');
  // Safe: preload.ts exposes exactly a SluisBridge under this name.
  return value as SluisBridge;
}

const sluis = bridge();


const query = document.getElementById('query') as HTMLInputElement;
const message = document.getElementById('message') as HTMLParagraphElement;
const hints = document.getElementById('hints') as HTMLElement;
const panel = document.querySelector('.panel') as HTMLElement;
const columns = document.getElementById('columns') as HTMLElement;
const details = document.getElementById('details') as HTMLElement;

let state: PanelState = emptyPanel;
let icons: Record<string, string> = {};

function hint(text: string): HTMLElement {
  return element('span', '', text);
}

function render(): void {
  hints.replaceChildren(...panelHints(state).map(hint));
  if (!isDragging()) drawBoard({ columns, details }, state, icons, board);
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

// Once an agent has them, the details are cleared; a failed start keeps them for another try.
function startedWith(result: CliResult, details: string | undefined): void {
  if (!result.ok || details === undefined) return;
  state = withNotes(state, '');
  render();
}

async function another(ticket: string, details: string | undefined): Promise<void> {
  const result = await sluis.another(ticket, details);
  if (!result.ok) say(result.message, true);
  startedWith(result, details);
}

async function open(row: Row, details?: string): Promise<void> {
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
      row.kind === 'idea' ? await sluis.idea(row.text) : row.kind === 'session' ? await sluis.session(row.text, details) : await sluis.open(ticket);
    say(result.ok ? '' : result.message, !result.ok);
    startedWith(result, details);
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
  if (action.type === 'open') void open(action.row, action.details);
  else if (action.type === 'close') void close(action.ticket);
  else if (action.type === 'check') void check(action.ticket);
  else if (action.type === 'another') void another(action.ticket, action.details);
  else if (action.type === 'pr') void jumpTo(sluis.openPullRequest(action.ticket));
  else if (action.type === 'session') void jumpTo(action.windowId !== undefined ? sluis.focusWindow(action.windowId) : sluis.open(action.ticket));
  else if (action.type === 'closeWindow') void jumpTo(sluis.closeWindow(action.id));
  else sluis.hide();
}

// The keys follow what you write in: the details field while it is open, the search field after.
function focusWriting(): void {
  const notes = document.getElementById('notes');
  if (state.writing) notes?.focus();
  else if (document.activeElement === notes) query.focus();
}

function apply(step: Step): void {
  state = step.state;
  if (query.value !== state.query) query.value = state.query;
  render();
  focusWriting();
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
  close: () => apply(onKey(state, { key: 'Backspace', meta: true })),
  toggleDetails: () => apply({ state: toggleDetails(state), handled: true }),
  notes: text => {
    const wasEmpty = state.notes.trim() === '';
    state = withNotes(state, text);
    if (wasEmpty !== (text.trim() === '')) render();
  },
  startDetails: () => apply(startWithDetails(state)),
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
  const step = onKey(state, { key: event.key, meta: event.metaKey });
  // A key for the details field goes to it untouched: a redraw now could drop the character.
  if (!step.handled && state.writing) return;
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

// The PR and agent buttons, and a check one can ask for, on the board's card.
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
watchMore(columns);
document.addEventListener('dragend', endDrag);
window.addEventListener('blur', endDrag);
sluis.onShown((prefix, workspace) => {
  endDrag();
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
