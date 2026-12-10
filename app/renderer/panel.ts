import type { TabStatus, TabView, TabWindow } from '../../src/domains/status';

import { MAIN_WORKSPACE } from '../../src/domains/workspace/open-plan';
import { ticketFromPaste } from '../../src/domains/workspace/ticket-key';

import type { SluisBridge } from '../bridge';
import { isCurrent, startRow } from '../current-tab';

function bridge(): SluisBridge {
  const value: unknown = Reflect.get(window, 'sluis');
  if (typeof value !== 'object' || value === null) throw new Error('The Sluis bridge is missing.');
  // Safe: preload.ts exposes exactly a SluisBridge under this name.
  return value as SluisBridge;
}

const sluis = bridge();

type Row =
  | { kind: 'tab'; tab: TabView; position: number }
  | { kind: 'new'; ticket: string }
  | { kind: 'idea'; text: string }
  | { kind: 'session'; text: string }
  | { kind: 'main' }
  | { kind: 'window'; window: TabWindow; ticket: string };

type Confirm = { ticket: string; warnings: string[] };

const TICKET = /^[A-Z][A-Z0-9]+-\d+$/;
const STAGES = ['Plan', 'Build', 'Review', 'Ready'];
const LABEL: Record<TabStatus, string> = {
  waiting: 'Waiting for you',
  failed: 'Failed',
  working: 'Working',
  done: 'Done',
};

const query = document.getElementById('query') as HTMLInputElement;
const list = document.getElementById('rows') as HTMLUListElement;
const pinned = document.getElementById('pinned') as HTMLUListElement;
const message = document.getElementById('message') as HTMLParagraphElement;
const hints = document.getElementById('hints') as HTMLElement;
const panel = document.querySelector('.panel') as HTMLElement;

let tabs: TabView[] = [];
let selected = 0;
let confirm: Confirm | undefined;
let opening = false;
let prefix = '';
let expanded: string | undefined;
let here: string | undefined;
let startOnCurrent = false;

function rows(): Row[] {
  // The pre-filled prefix alone is not a search yet.
  const text = query.value.trim() === prefix ? '' : query.value.trim();
  const needle = text.toLowerCase();
  const matching = tabs
    .map((tab, index) => ({ kind: 'tab' as const, tab, position: index + 1 }))
    .filter(
      row =>
        needle === '' ||
        row.tab.task.ticket.toLowerCase().includes(needle) ||
        row.tab.title.toLowerCase().includes(needle),
    );
  const withWindows = matching.flatMap((row): Row[] =>
    row.tab.task.ticket === expanded
      ? [row, ...row.tab.windows.map(window => ({ kind: 'window' as const, window, ticket: row.tab.task.ticket }))]
      : [row],
  );
  const key = text.toUpperCase();
  const known = tabs.some(tab => tab.task.ticket === key);
  const main: Row[] = needle === '' || MAIN_WORKSPACE.includes(needle) ? [{ kind: 'main' }] : [];
  // Text that is no ticket key can be an idea for a new one; last, so a search still wins ⏎.
  const idea: Row[] = text.length >= 3 && !TICKET.test(key) ? [{ kind: 'idea', text }] : [];
  const session: Row[] = TICKET.test(key) ? [] : [{ kind: 'session', text }];
  return [...(TICKET.test(key) && !known ? [{ kind: 'new' as const, ticket: key }] : []), ...main, ...withWindows, ...idea, ...session];
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function stageBar(index: number): HTMLElement {
  const bar = element('span', 'stages');
  bar.setAttribute('aria-label', `Stage ${STAGES[index] ?? ''}`);
  STAGES.forEach((_, i) => bar.append(element('i', i <= index ? 'on' : '')));
  return bar;
}

function appChips(windows: readonly TabWindow[]): HTMLElement {
  const counts = new Map<string, number>();
  for (const window of windows) counts.set(window.app, (counts.get(window.app) ?? 0) + 1);
  const chips = element('div', 'apps');
  for (const [app, count] of counts) chips.append(element('span', 'app', count > 1 ? `${app} ×${count}` : app));
  return chips;
}

function windowNode(row: Extract<Row, { kind: 'window' }>, isSelected: boolean): HTMLLIElement {
  const item = element('li', isSelected ? 'row window selected' : 'row window');
  item.setAttribute('role', 'option');
  item.setAttribute('aria-selected', String(isSelected));
  item.append(element('span', 'window-app', row.window.app), element('span', 'title', row.window.title || row.window.app));
  if (isSelected) item.append(element('span', 'hint', '⏎ Focus'));
  return item;
}

const SVG = 'http://www.w3.org/2000/svg';

function eyeIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'eye');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const outline = document.createElementNS(SVG, 'path');
  outline.setAttribute('d', 'M1.5 8C3 5 5.3 3.5 8 3.5S13 5 14.5 8C13 11 10.7 12.5 8 12.5S3 11 1.5 8Z');
  const pupil = document.createElementNS(SVG, 'circle');
  pupil.setAttribute('cx', '8');
  pupil.setAttribute('cy', '8');
  pupil.setAttribute('r', '2.2');
  svg.append(outline, pupil);
  return svg;
}

function rowNode(row: Row, isSelected: boolean): HTMLLIElement {
  if (row.kind === 'window') return windowNode(row, isSelected);
  const item = element('li', isSelected ? 'row selected' : 'row');
  item.setAttribute('role', 'option');
  item.setAttribute('aria-selected', String(isSelected));
  item.append(element('span', 'dot'));

  const main = element('div', 'main');
  const line = element('div', 'line');
  const side = element('div', 'side');
  if (row.kind === 'main') {
    item.dataset.status = 'main';
    if (here === MAIN_WORKSPACE) {
      item.classList.add('current');
      item.setAttribute('aria-current', 'true');
      line.append(eyeIcon());
    }
    line.append(element('span', 'key', 'Main'), element('span', 'title', 'Your own workspace'));
    main.append(line, element('div', 'detail', 'Everything outside a ticket'));
    side.append(element('span', 'hint', '⌥0'));
  } else if (row.kind === 'idea') {
    item.dataset.status = 'new';
    line.append(element('span', 'key', 'New ticket'), element('span', 'title', row.text));
    main.append(line, element('div', 'detail', 'Plans it in a new tab; the ticket is made from the plan'));
  } else if (row.kind === 'session') {
    item.dataset.status = 'new';
    line.append(element('span', 'key', 'New session'), element('span', 'title', row.text === '' ? 'No ticket' : row.text));
    main.append(line, element('div', 'detail', row.text === '' ? 'Claude in a tab of its own, in your main checkout' : 'Sends this to Claude in a tab of its own, no ticket'));
  } else if (row.kind === 'new') {
    item.dataset.status = 'new';
    line.append(element('span', 'key', row.ticket), element('span', 'title', 'Open new tab'));
    main.append(line, element('div', 'detail', 'Sets up a workspace, a terminal and the ticket'));
  } else {
    const { tab } = row;
    item.dataset.status = tab.status;
    if (isCurrent(tab, here)) {
      item.classList.add('current');
      item.setAttribute('aria-current', 'true');
      line.append(eyeIcon());
    }
    line.append(element('span', 'key', tab.task.ticket), element('span', 'title', tab.title));
    main.append(line, element('div', 'detail', `${LABEL[tab.status]} · ${tab.detail}`));
    if (tab.windows.length > 0) main.append(appChips(tab.windows));
    if (tab.draft !== 'session') side.append(stageBar(tab.task.stageIndex));
    if (row.position <= 9) side.append(element('span', 'hint', `⌥${row.position}`));
  }
  item.append(main, side);

  if (confirm !== undefined && row.kind === 'tab' && row.tab.task.ticket === confirm.ticket) {
    item.classList.add('confirming');
    item.append(element('div', 'warning', 'Close this tab and all its windows?'));
    for (const warning of confirm.warnings) item.append(element('div', 'warning', `⚠︎ ${warning}`));
  }
  return item;
}

function hint(text: string): HTMLElement {
  return element('span', '', text);
}

const GROUP: Record<NonNullable<TabView['draft']> | 'ticket', string> = {
  ticket: 'Tickets',
  idea: 'Ideas',
  session: 'Sessions',
};

// A header before the first tab of each kind; the tabs arrive sorted by kind.
function withGroupHeaders(all: readonly Row[], nodes: readonly HTMLLIElement[]): HTMLLIElement[] {
  let last: string | undefined;
  return nodes.flatMap(node => {
    const row = all[Number(node.dataset.index)];
    if (row?.kind !== 'tab') return [node];
    const group = GROUP[row.tab.draft ?? 'ticket'];
    if (group === last) return [node];
    last = group;
    const header = element('li', 'group', group);
    header.setAttribute('role', 'presentation');
    return [header, node];
  });
}

function render(): void {
  const all = rows();
  selected = Math.min(selected, Math.max(all.length - 1, 0));
  const nodes = all.map((row, index) => {
    const node = rowNode(row, index === selected);
    node.dataset.index = String(index);
    return { node, pin: row.kind === 'session' };
  });
  list.replaceChildren(...withGroupHeaders(all, nodes.filter(({ pin }) => !pin).map(({ node }) => node)));
  pinned.replaceChildren(...nodes.filter(({ pin }) => pin).map(({ node }) => node));
  if (all.length === 0) {
    list.append(
      element('li', 'empty', tabs.length === 0 ? 'No tabs yet. Type a ticket key to open one.' : 'No tab matches.'),
    );
  }
  list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  hints.replaceChildren(
    ...(confirm !== undefined
      ? [hint(`⏎ Close ${confirm.ticket}`), hint('esc Keep it open')]
      : [hint('⏎ Open'), hint(expanded !== undefined ? '← Hide windows' : '→ Windows'), hint('⌘⌫ Close tab'), hint('↑↓ Select'), hint('⌥0 Main'), hint('esc Hide')]),
  );
}

function say(text: string, isError = false): void {
  message.textContent = text;
  message.classList.toggle('error', isError);
}

async function reload(): Promise<void> {
  tabs = await sluis.tabs();
  render();
}

function setOpening(value: boolean): void {
  opening = value;
  panel.classList.toggle('busy', value);
  panel.setAttribute('aria-busy', String(value));
  query.readOnly = value;
}

async function focusWindow(id: string): Promise<void> {
  const result = await sluis.focusWindow(id);
  if (!result.ok) say(result.message, true);
}

function showWindows(show: boolean): boolean {
  const all = rows();
  const row = all[selected];
  if (row === undefined || row.kind === 'new' || row.kind === 'idea' || row.kind === 'session' || row.kind === 'main') return false;
  const ticket = row.kind === 'tab' ? row.tab.task.ticket : row.ticket;
  if (!show && expanded === undefined) return false;
  if (show && (row.kind === 'window' || expanded === ticket)) return false;
  expanded = show ? ticket : undefined;
  confirm = undefined;
  selected = rows().findIndex(candidate => candidate.kind === 'tab' && candidate.tab.task.ticket === ticket);
  render();
  return true;
}

async function openSelected(): Promise<void> {
  const row = rows()[selected];
  if (row === undefined || opening) return;
  if (row.kind === 'window') {
    await focusWindow(row.window.id);
    return;
  }
  if (row.kind === 'main') {
    const result = await sluis.goMain();
    if (!result.ok) say(result.message, true);
    return;
  }
  if (row.kind === 'idea' || row.kind === 'session') {
    setOpening(true);
    say(row.kind === 'idea' ? 'Starting a plan for your idea…' : 'Starting a session…');
    try {
      const result = row.kind === 'idea' ? await sluis.idea(row.text) : await sluis.session(row.text);
      say(result.ok ? '' : result.message, !result.ok);
    } finally {
      setOpening(false);
      query.focus();
    }
    return;
  }
  const ticket = row.kind === 'new' ? row.ticket : row.tab.task.ticket;
  setOpening(true);
  say(row.kind === 'new' ? `Looking up ${ticket} in the tracker…` : `Opening ${ticket}…`);
  try {
    const result = await sluis.open(ticket);
    say(result.ok ? '' : result.message, !result.ok);
  } finally {
    setOpening(false);
    query.focus();
  }
}

async function close(ticket: string): Promise<void> {
  confirm = undefined;
  say(`Closing ${ticket}…`);
  const result = await sluis.close(ticket);
  say(result.message);
  await reload();
}

async function startClose(): Promise<void> {
  const row = rows()[selected];
  if (row?.kind !== 'tab') return;
  const ticket = row.tab.task.ticket;
  confirm = { ticket, warnings: await sluis.closeCheck(ticket) };
  say('');
  render();
}

function onKey(event: KeyboardEvent): void {
  startOnCurrent = false;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    confirm = undefined;
    const count = rows().length;
    if (count > 0) selected = (selected + (event.key === 'ArrowDown' ? 1 : count - 1)) % count;
    render();
  } else if (opening) {
    event.preventDefault();
  } else if (event.key === 'ArrowRight' && query.selectionStart === query.value.length && showWindows(true)) {
    event.preventDefault();
  } else if (event.key === 'ArrowLeft' && showWindows(false)) {
    event.preventDefault();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (confirm !== undefined) void close(confirm.ticket);
    else void openSelected();
  } else if (event.key === 'Backspace' && event.metaKey) {
    event.preventDefault();
    void startClose();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    if (confirm !== undefined) {
      confirm = undefined;
      render();
    } else if (query.value !== '' && query.value !== prefix) {
      query.value = prefix;
      render();
    } else {
      sluis.hide();
    }
  }
}

// A pasted link or key replaces the whole field, prefix included.
query.addEventListener('paste', event => {
  if (opening) return;
  const pasted = event.clipboardData?.getData('text') ?? '';
  event.preventDefault();
  query.value = ticketFromPaste(pasted) ?? pasted.trim();
  query.dispatchEvent(new Event('input'));
});
query.addEventListener('input', () => {
  startOnCurrent = false;
  selected = 0;
  confirm = undefined;
  expanded = undefined;
  render();
});
document.addEventListener('keydown', onKey);
function onClick(event: MouseEvent): void {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>('li.row') : null;
  const index = Number(row?.dataset.index ?? -1);
  if (index === -1 || opening) return;
  selected = index;
  confirm = undefined;
  render();
  void openSelected();
}
list.addEventListener('click', onClick);
pinned.addEventListener('click', onClick);
sluis.onTabs(next => {
  tabs = next;
  if (startOnCurrent) selected = startRow(rows(), here);
  render();
});
sluis.onShown((next, workspace) => {
  if (opening) return;
  prefix = next;
  here = workspace;
  query.value = prefix;
  confirm = undefined;
  expanded = undefined;
  selected = startRow(rows(), here);
  startOnCurrent = true;
  say('');
  render();
  query.focus();
  query.setSelectionRange(prefix.length, prefix.length);
});

void reload();
query.focus();
