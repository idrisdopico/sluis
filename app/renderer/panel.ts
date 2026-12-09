import type { TabStatus, TabView } from '../../src/domains/status';

import { ticketFromPaste } from '../../src/domains/workspace/ticket-key';

import type { SluisBridge } from '../bridge';

function bridge(): SluisBridge {
  const value: unknown = Reflect.get(window, 'sluis');
  if (typeof value !== 'object' || value === null) throw new Error('The Sluis bridge is missing.');
  // Safe: preload.ts exposes exactly a SluisBridge under this name.
  return value as SluisBridge;
}

const sluis = bridge();

type Row =
  | { kind: 'tab'; tab: TabView; position: number }
  | { kind: 'new'; ticket: string };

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
const message = document.getElementById('message') as HTMLParagraphElement;
const hints = document.getElementById('hints') as HTMLElement;
const panel = document.querySelector('.panel') as HTMLElement;

let tabs: TabView[] = [];
let selected = 0;
let confirm: Confirm | undefined;
let opening = false;
let prefix = '';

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
  const key = text.toUpperCase();
  const known = tabs.some(tab => tab.task.ticket === key);
  return TICKET.test(key) && !known ? [{ kind: 'new', ticket: key }, ...matching] : matching;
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

function rowNode(row: Row, isSelected: boolean): HTMLLIElement {
  const item = element('li', isSelected ? 'row selected' : 'row');
  item.setAttribute('role', 'option');
  item.setAttribute('aria-selected', String(isSelected));
  item.append(element('span', 'dot'));

  const main = element('div', 'main');
  const line = element('div', 'line');
  const side = element('div', 'side');
  if (row.kind === 'new') {
    item.dataset.status = 'new';
    line.append(element('span', 'key', row.ticket), element('span', 'title', 'Open new tab'));
    main.append(line, element('div', 'detail', 'Sets up a workspace, a terminal and the ticket'));
  } else {
    const { tab } = row;
    item.dataset.status = tab.status;
    line.append(element('span', 'key', tab.task.ticket), element('span', 'title', tab.title));
    main.append(line, element('div', 'detail', `${LABEL[tab.status]} · ${tab.detail}`));
    side.append(stageBar(tab.task.stageIndex));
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

function render(): void {
  const all = rows();
  selected = Math.min(selected, Math.max(all.length - 1, 0));
  list.replaceChildren(...all.map((row, index) => rowNode(row, index === selected)));
  if (all.length === 0) {
    list.append(
      element('li', 'empty', tabs.length === 0 ? 'No tabs yet. Type a ticket key to open one.' : 'No tab matches.'),
    );
  }
  list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  hints.replaceChildren(
    ...(confirm !== undefined
      ? [hint(`⏎ Close ${confirm.ticket}`), hint('esc Keep it open')]
      : [hint('⏎ Open'), hint('⌘⌫ Close tab'), hint('↑↓ Select'), hint('⌥0 Main'), hint('esc Hide')]),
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

async function openSelected(): Promise<void> {
  const row = rows()[selected];
  if (row === undefined || opening) return;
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
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    confirm = undefined;
    const count = rows().length;
    if (count > 0) selected = (selected + (event.key === 'ArrowDown' ? 1 : count - 1)) % count;
    render();
  } else if (opening) {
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
  selected = 0;
  confirm = undefined;
  render();
});
document.addEventListener('keydown', onKey);
sluis.onTabs(next => {
  tabs = next;
  render();
});
sluis.onShown(next => {
  if (opening) return;
  prefix = next;
  query.value = prefix;
  selected = 0;
  confirm = undefined;
  say('');
  render();
  query.focus();
  query.setSelectionRange(prefix.length, prefix.length);
});

void reload();
query.focus();
