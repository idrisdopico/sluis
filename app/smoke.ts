import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import type { BrowserWindow } from 'electron';

import { createFileAsks } from '../src/adapters/asks/file';
import type { TabView } from '../src/domains/status';
import { taskFrom } from '../src/domains/task';

import { ARM_MS } from './ask-view';
import type { AskWatcher } from './ask-window';
import type { OpenWatcher } from './overlay';

const PAGE_TIMEOUT_MS = 3000;
const STARTUP_MS = 5000;

// A run as `sluis open` writes it: the lookup first, the overlay only once the ticket is found.
const EVENTS = [
  { type: 'begin', run: 'smoke' },
  { type: 'step', id: 'ticket', label: 'Looking up ABC-1 in the tracker', state: 'active' },
  { type: 'step', id: 'workspace', label: 'Creating workspace ABC-1', state: 'pending' },
  { type: 'step', id: 'ticket', label: 'ABC-1: Smoke test', state: 'done' },
  { type: 'step', id: 'workspace', label: 'Creating workspace ABC-1', state: 'active' },
];

type Check = { name: string; shown: string; expected: string };

type SmokeApp = {
  watcher: OpenWatcher;
  dir: string;
  panel: () => BrowserWindow | undefined;
  afterFailedOpen: (ticket: string) => Promise<void>;
  asks: AskWatcher;
  asksDir: string;
  bar: () => BrowserWindow | undefined;
  showPanel: () => Promise<void>;
  showBarTabs: (tabs: TabView[]) => void;
  // The tickets the pages asked to open; the smoke run opens none of them for real.
  opens: () => string[];
  // Ends the app the way Quit does, so no window it closes opens again.
  exit: (code: number) => void;
};

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// A page that does not answer was paused by Chromium: that left the overlay card empty.
async function ask(window: BrowserWindow, script: string): Promise<string> {
  const answer = await Promise.race([
    window.webContents.executeJavaScript(script) as Promise<string>,
    wait(PAGE_TIMEOUT_MS).then(() => undefined),
  ]);
  return answer ?? 'the page did not answer (paused?)';
}

async function overlayShowsSteps({ watcher, dir }: SmokeApp): Promise<Check> {
  const file = path.join(dir, 'ABC-1.jsonl');
  fs.writeFileSync(file, '');
  for (const event of EVENTS) {
    fs.appendFileSync(file, `${JSON.stringify(event)}\n`);
    await wait(150);
  }
  await wait(1000);
  const overlay = watcher.overlay('ABC-1');
  const shown =
    overlay === undefined
      ? 'no overlay window'
      : await ask(
          overlay,
          `document.getElementById('heading').textContent + ' | ' +
           [...document.querySelectorAll('#steps li')].map(li => li.querySelector('.label').textContent === 'ABC-1: Smoke test' ? 'ticket:' + li.dataset.state : 'workspace:' + li.dataset.state).join(' ')`,
        );
  return { name: 'overlay', shown, expected: 'Opening ABC-1 | ticket:done workspace:active' };
}

async function panelKeepsSearch({ panel, afterFailedOpen }: SmokeApp): Promise<Check> {
  const window = panel();
  const check = { name: 'panel after a failed open', expected: 'ABC-2' };
  if (window === undefined) return { ...check, shown: 'no panel window' };
  await ask(
    window,
    `(() => { const q = document.getElementById('query'); q.value = 'ABC-2'; q.dispatchEvent(new Event('input')); return ''; })()`,
  );
  await afterFailedOpen('ABC-2');
  await wait(300);
  return { ...check, shown: await ask(window, `document.getElementById('query').value`) };
}

// A request as the gate posts it: the window shows the ticket and the state, and Move answers yes.
async function moveWindowAnswers({ asks, asksDir }: SmokeApp): Promise<Check> {
  const channel = createFileAsks(asksDir);
  channel.post({ id: '1-smoke', gate: 'handoff', subject: 'ABC-1', action: 'Moving ABC-1', pid: process.pid });
  await wait(2000);
  const check = { name: 'Move window', expected: 'Move ABC-1 to In Review? | Smoke test | In Review | yes' };
  const window = asks.window();
  if (window === undefined) return { ...check, shown: 'no Move window' };
  const text = await ask(
    window,
    `[document.getElementById('heading').textContent, document.getElementById('title').textContent, [...document.querySelectorAll('.state')].map(s => s.textContent).join(',')].join(' | ')`,
  );
  await wait(ARM_MS);
  await ask(window, `(() => { document.getElementById('yes').click(); return ''; })()`);
  await wait(300);
  return { ...check, shown: `${text} | ${channel.answerOf('1-smoke') ?? 'no answer'}` };
}

const barTab = (ticket: string, status: TabView['status'], detail: string, workspace = ticket): TabView => ({
  task: taskFrom({ ticket, progress: 'building', planApproved: true }),
  title: 'Smoke test',
  workspace,
  windows: [],
  current: false,
  status,
  detail,
});

const ticketColumn = (tab: TabView, windows: { id: string; app: string; title: string }[] = []) => ({
  workspace: tab.workspace,
  kind: 'ticket',
  tab,
  windows: windows.map(window => ({ ...window, workspace: tab.workspace, bundle: '' })),
});

// Types into the search field, then sends the board until the script finds what it looks for:
// a refresh from the real windows can land in between.
async function boardAfterTyping(window: BrowserWindow, text: string, columns: unknown[], tabs: TabView[], script: string): Promise<string> {
  await ask(window, `(() => { const q = document.getElementById('query'); q.value = ${JSON.stringify(text)}; q.dispatchEvent(new Event('input')); return ''; })()`);
  let drawn = '';
  for (let attempt = 0; attempt < 10 && drawn === ''; attempt += 1) {
    window.webContents.send('tabs', tabs);
    window.webContents.send('board', { icons: {}, columns });
    await wait(100);
    drawn = await ask(window, script);
  }
  return drawn;
}

const drawnColumns = `[...document.querySelectorAll('#board .column')].map(column => column.querySelector('.tile').getAttribute('aria-label')).join(', ')`;

// Typing keeps the board: it shows the columns the text names, and what the text can start.
async function panelFilters({ panel }: SmokeApp): Promise<Check> {
  const check = { name: 'panel, typing filters the board', expected: 'Go to ABC-3 | Open new tab: ABC-9 | New session: a new idea, New ticket' };
  const window = panel();
  if (window === undefined) return { ...check, shown: 'no panel window' };
  const tabs = [barTab('ABC-3', 'working', 'Building'), { ...barTab('XYZ-1', 'working', 'Building'), title: 'Other work' }];
  const columns = tabs.map(tab => ticketColumn(tab));
  const only = (text: string): string => `(() => { const drawn = ${drawnColumns}; return drawn.includes(${JSON.stringify(text)}) ? drawn : ''; })()`;
  const named = await boardAfterTyping(window, 'abc-3', columns, tabs, only('ABC-3'));
  const unknown = await boardAfterTyping(window, 'ABC-9', columns, tabs, only('ABC-9'));
  const idea = await boardAfterTyping(
    window,
    'a new idea',
    columns,
    tabs,
    `(() => { const drawn = ${drawnColumns}; const rows = [...document.querySelectorAll('#board .window.create .name')].map(name => name.textContent); return drawn.includes('New session') ? drawn + ', ' + rows.join(', ') : ''; })()`,
  );
  return { ...check, shown: [named, unknown, idea].join(' | ') };
}

// A ticket's checks show on the board's card; a click on /e2e asks for it and does not open the tab.
async function panelShowsChecks({ panel, opens }: SmokeApp): Promise<Check> {
  const check = { name: 'panel, the checks of a ticket', expected: 'CI:pass Review:todo /e2e:todo | 1 button | Asked for /e2e. | opened nothing' };
  const window = panel();
  if (window === undefined) return { ...check, shown: 'no panel window' };
  const checked: TabView = {
    ...barTab('ABC-4', 'waiting', 'Not done yet: Review, /e2e'),
    checks: [
      { id: 'ci', label: 'CI', state: 'pass', detail: 'PR #7 green' },
      { id: 'review', label: 'Review', state: 'todo', detail: 'Run /review-pr' },
      { id: 'e2e', label: '/e2e', state: 'todo', detail: 'Comment /e2e on PR #7', run: 'e2e' },
    ],
  };
  const before = opens().length;
  const drawn = await boardAfterTyping(
    window,
    'ABC-4',
    [ticketColumn(checked)],
    [checked],
    `(() => {
      const card = document.getElementById('details');
      const chips = [...card.querySelectorAll('.check')].map(c => c.getAttribute('aria-label').split(',')[0] + ':' + c.dataset.state).join(' ');
      if (chips === '') return '';
      const buttons = card.querySelectorAll('button.check');
      buttons[0]?.click();
      return chips + ' | ' + buttons.length + ' button' + (buttons.length === 1 ? '' : 's');
    })()`,
  );
  await wait(300);
  const said = await ask(window, `document.getElementById('message').textContent`);
  return { ...check, shown: `${drawn} | ${said} | ${opens().length === before ? 'opened nothing' : `opened ${opens().at(-1) ?? ''}`}` };
}

// The board's card takes you to a ticket's PR and its agent, and neither click opens the tab itself.
async function panelJumps({ panel, opens }: SmokeApp): Promise<Check> {
  const check = { name: 'panel, to the PR and the agent', expected: '#7 Agent | pr ABC-5, window 42' };
  const window = panel();
  if (window === undefined) return { ...check, shown: 'no panel window' };
  const before = opens().length;
  const tab = { ...barTab('ABC-5', 'working', 'Building'), pullRequest: 7, terminalId: '42' };
  const drawn = await boardAfterTyping(
    window,
    'ABC-5',
    [ticketColumn(tab)],
    [tab],
    `(() => {
      const buttons = [...document.querySelectorAll('#details button.jump')];
      buttons.forEach(button => button.click());
      return buttons.map(button => button.textContent).join(' ');
    })()`,
  );
  await wait(300);
  return { ...check, shown: `${drawn} | ${opens().slice(before).join(', ')}` };
}

// ⌘T and ⌘N as real key presses, which pass through the app menu as the keyboard does.
async function panelStartsAgents({ panel, opens }: SmokeApp): Promise<Check> {
  const check = { name: 'panel, ⌘T and ⌘N', expected: 'window 42, another ABC-5' };
  const window = panel();
  if (window === undefined) return { ...check, shown: 'no panel window' };
  const before = opens().length;
  const tab = { ...barTab('ABC-5', 'working', 'Building'), terminalId: '42' };
  await boardAfterTyping(window, 'ABC-5', [ticketColumn(tab)], [tab], drawnColumns);
  window.focus();
  for (const keyCode of ['T', 'N']) {
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['meta'] });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: ['meta'] });
    await wait(200);
  }
  await wait(300);
  return { ...check, shown: opens().slice(before).join(', ') || 'nothing' };
}

// ⌘D opens the details field with the keys in it; typed lines survive the redraws and ⌘⏎ sends them.
async function panelTakesDetails({ panel, opens }: SmokeApp): Promise<Check> {
  const check = { name: 'panel, details with ⌘D', expected: 'focus on notes | another ABC-5 --details Hi\nthere' };
  const window = panel();
  if (window === undefined) return { ...check, shown: 'no panel window' };
  const before = opens().length;
  const tab = { ...barTab('ABC-5', 'working', 'Building'), terminalId: '42' };
  await boardAfterTyping(window, 'ABC-5', [ticketColumn(tab)], [tab], drawnColumns);
  window.focus();
  const press = async (keyCode: string, modifiers: ('meta' | 'shift')[] = []): Promise<void> => {
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode.length === 1 && modifiers.length === 0) window.webContents.sendInputEvent({ type: 'char', keyCode, modifiers });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await wait(60);
  };
  await press('D', ['meta']);
  await wait(200);
  const focused = await ask(window, '"focus on " + (document.activeElement?.id || "nothing")');
  for (const key of 'Hi') await press(key);
  window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
  window.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
  window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
  await wait(60);
  window.webContents.send('tabs', [tab]);
  await wait(100);
  for (const key of 'there') await press(key);
  await press('Return', ['meta']);
  await wait(300);
  return { ...check, shown: `${focused} | ${opens().slice(before).join(', ') || 'nothing'}` };
}

const tileKeys = `[...document.querySelectorAll('#tabs > .item')].map(item => item.dataset.ticket)`;

// The dock draws the tabs it is sent, and its clock runs on a page that never has focus.
async function barShowsTabs({ bar, showBarTabs }: SmokeApp): Promise<Check> {
  const check = { name: 'dock', expected: 'ABC-1 ABC-2 | clock runs' };
  const window = bar();
  if (window === undefined) return { ...check, shown: 'no bar window' };
  showBarTabs([barTab('ABC-1', 'working', 'Building'), barTab('ABC-2', 'waiting', 'Approve the plan')]);
  await wait(500);
  const shown = await ask(
    window,
    `${tileKeys}.join(' ') + ' | ' +
     (/\\d\\d:\\d\\d/.test(document.getElementById('time').textContent) ? 'clock runs' : 'no clock')`,
  );
  return { ...check, shown };
}

// More tabs than fit on the screen: the rest goes into "+N" and the dock stays on screen.
async function barOverflows({ bar, showBarTabs }: SmokeApp): Promise<Check> {
  const check = { name: 'dock with too many tabs', expected: 'all 30 accounted for | "+N" shown | nothing cut off' };
  const window = bar();
  if (window === undefined) return { ...check, shown: 'no bar window' };
  showBarTabs(Array.from({ length: 30 }, (_, index) => barTab(`WWWW-${1000 + index}`, 'working', 'Building')));
  await wait(500);
  const shown = await ask(
    window,
    `(() => {
      const more = document.querySelector('#tabs .more');
      const hidden = more === null ? 0 : Number(more.textContent.slice(1));
      const box = document.getElementById('dock').getBoundingClientRect();
      const cut = box.top < 0 || box.bottom > window.innerHeight;
      const shown = ${tileKeys}.length;
      return [
        shown + hidden === 30 ? 'all 30 accounted for' : shown + ' shown, ' + hidden + ' hidden',
        more !== null && hidden > 0 ? '"+N" shown' : 'no "+N"',
        cut ? 'a tab is cut off' : 'nothing cut off',
      ].join(' | ');
    })()`,
  );
  return { ...check, shown };
}

// What a waiting tab asks is on screen beside its tile, without a hover.
async function barShowsTheNote({ bar, showBarTabs }: SmokeApp): Promise<Check> {
  const check = { name: 'dock, what a tab asks', expected: 'Approve the plan' };
  const window = bar();
  if (window === undefined) return { ...check, shown: 'no bar window' };
  showBarTabs([barTab('ABC-1', 'working', 'Building'), barTab('ABC-2', 'waiting', 'Approve the plan')]);
  await wait(500);
  return { ...check, shown: await ask(window, `[...document.querySelectorAll('.fly.show .detail')].map(n => n.textContent).join(',') || 'no callout'`) };
}

// A click on a tile asks for that ticket, and an open panel goes away first: the dock never
// takes the focus, so the panel would keep it and pull you back.
async function barClickSwitches({ bar, panel, opens }: SmokeApp): Promise<Check> {
  const check = { name: 'dock, a click with the panel open', expected: 'asked for ABC-2 | panel hidden' };
  const window = bar();
  const shownPanel = panel();
  if (window === undefined || shownPanel === undefined) return { ...check, shown: 'no bar or panel window' };
  shownPanel.show();
  await wait(300);
  await ask(window, `(() => { document.querySelector('#tabs .tile[data-ticket="ABC-2"]').click(); return ''; })()`);
  await wait(500);
  return { ...check, shown: `asked for ${opens().at(-1) ?? 'nothing'} | panel ${shownPanel.isVisible() ? 'still shown' : 'hidden'}` };
}

// Home goes back to main, and an open panel goes away first, as with a tile.
async function barGoesHome({ bar, panel, opens }: SmokeApp): Promise<Check> {
  const check = { name: 'dock, home with the panel open', expected: 'asked for main | panel hidden' };
  const window = bar();
  const shownPanel = panel();
  if (window === undefined || shownPanel === undefined) return { ...check, shown: 'no bar or panel window' };
  shownPanel.show();
  await wait(300);
  await ask(window, `(() => { document.getElementById('home').click(); return ''; })()`);
  await wait(500);
  return { ...check, shown: `asked for ${opens().at(-1) ?? 'nothing'} | panel ${shownPanel.isVisible() ? 'still shown' : 'hidden'}` };
}

// The arrows at the top of the dock go back and forward, and only where there is somewhere to go.
async function barTravels({ bar, opens }: SmokeApp): Promise<Check> {
  const check = { name: 'dock, back and forward', expected: 'back on, forward off | asked for back' };
  const window = bar();
  if (window === undefined) return { ...check, shown: 'no bar window' };
  const before = opens().length;
  window.webContents.send('bar', { tabs: [], here: 'main', canGoBack: true, canGoForward: false });
  await wait(300);
  const state = await ask(
    window,
    `(() => { const back = document.getElementById('back'); const forward = document.getElementById('forward'); back.click(); forward.click(); return 'back ' + (back.disabled ? 'off' : 'on') + ', forward ' + (forward.disabled ? 'off' : 'on'); })()`,
  );
  await wait(300);
  return { ...check, shown: `${state} | asked for ${opens().slice(before).join(', ') || 'nothing'}` };
}

// A tab with two terminals is one tile of two cards; a click on a card goes to its terminal.
async function barStacksSessions({ bar, showBarTabs, opens }: SmokeApp): Promise<Check> {
  const check = { name: 'dock, two sessions in one tab', expected: 'ABC-1 ABC-2 | 2 cards | asked for window 902' };
  const window = bar();
  if (window === undefined) return { ...check, shown: 'no bar window' };
  const sessions = [
    { number: 1, windowId: '901', status: 'waiting' as const, detail: 'Approve the plan' },
    { number: 2, windowId: '902', status: 'working' as const, detail: 'Building' },
  ];
  showBarTabs([barTab('ABC-1', 'working', 'Building'), { ...barTab('ABC-2', 'waiting', 'Approve the plan'), sessions }]);
  await wait(500);
  const shown = await ask(
    window,
    `(() => {
      const cards = document.querySelectorAll('#tabs .stack .card .tile');
      cards[1]?.click();
      return ${tileKeys}.join(' ') + ' | ' + cards.length + ' cards';
    })()`,
  );
  await wait(300);
  showBarTabs([barTab('ABC-1', 'working', 'Building'), barTab('ABC-2', 'waiting', 'Approve the plan')]);
  return { ...check, shown: `${shown} | asked for ${opens().at(-1) ?? 'nothing'}` };
}

// The pointer over the Sluis icon, home, +, the clock or a tile shows its label, all starting at one line, and moving away hides them.
async function barShowsHovers({ bar }: SmokeApp): Promise<Check> {
  const check = { name: 'dock, hover labels', expected: 'panel:Sluis home:Main new:New status:day tile:ABC-1 | lined up | gone after' };
  const window = bar();
  if (window === undefined) return { ...check, shown: 'no bar window' };
  const shown = await ask(
    window,
    `(() => {
      const lefts = new Set();
      const move = target => target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      const label = (target, name) => {
        move(target);
        const fly = target.closest('.hoverable').querySelector(':scope > .fly');
        const text = getComputedStyle(fly).display === 'flex' ? fly.querySelector('.key').textContent : 'hidden';
        lefts.add(Math.round(fly.getBoundingClientRect().left));
        return name + ':' + (name === 'status' ? (/day/.test(text) ? 'day' : text) : text);
      };
      const parts = [
        label(document.getElementById('panel'), 'panel'),
        label(document.getElementById('home'), 'home'),
        label(document.getElementById('new'), 'new'),
        label(document.getElementById('time'), 'status'),
        label(document.querySelector('#tabs .tile[data-ticket="ABC-1"]'), 'tile'),
      ];
      move(document.body);
      const open = [...document.querySelectorAll('.fly:not(.show)')].some(fly => getComputedStyle(fly).display === 'flex');
      const lined = lefts.size === 1 ? 'lined up' : 'labels start at ' + [...lefts].join(',');
      return parts.join(' ') + ' | ' + lined + ' | ' + (open ? 'still shown' : 'gone after');
    })()`,
  );
  return { ...check, shown };
}

// Something else closes the dock's window (a close command, a tab's close): a new one shows.
async function barComesBack({ bar }: SmokeApp): Promise<Check> {
  const check = { name: 'dock after its window was closed', expected: 'a new dock with ABC-1,ABC-2' };
  const old = bar();
  if (old === undefined) return { ...check, shown: 'no bar window' };
  old.destroy();
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await wait(200);
    const next = bar();
    if (next !== undefined && next !== old && !next.isDestroyed() && next.isVisible()) {
      await wait(500);
      return { ...check, shown: `a new dock with ${await ask(next, `${tileKeys}.join(',')`)}` };
    }
  }
  return { ...check, shown: 'no new bar within 3 s' };
}

// Starts from the app as it normally runs: its panel shows at start-up, an open arrives later.
// The board draws a column per workspace with its windows, and a click goes to that window.
async function boardShowsWindows({ panel, opens }: SmokeApp): Promise<Check> {
  const check = { name: 'panel, the board', expected: 'main:Slack ABC-1:Agent,PR #7 | ⏎ Open · ← → ↑ ↓ Move | window 42' };
  const window = panel();
  if (window === undefined) return { ...check, shown: 'no panel window' };
  const before = opens().length;
  await ask(window, `(() => { const q = document.getElementById('query'); q.value = ''; q.dispatchEvent(new Event('input')); return ''; })()`);
  const update = {
    icons: {},
    columns: [
      { workspace: 'main', kind: 'home', windows: [{ id: '41', workspace: 'main', app: 'Slack', title: '', bundle: '' }] },
      {
        workspace: 'ABC-1',
        kind: 'ticket',
        tab: { ...barTab('ABC-1', 'working', 'Building'), terminalId: '42', pullRequest: 7 },
        windows: [
          { id: '42', workspace: 'ABC-1', app: 'iTerm2', title: 'claude', bundle: '' },
          { id: '43', workspace: 'ABC-1', app: 'Dia', title: 'PR #7', bundle: '' },
        ],
      },
    ],
  };
  const script = `(() => {
      const columns = [...document.querySelectorAll('#board .column')];
      if (columns.length !== 2) return '';
      const drawn = columns.map(column => column.getAttribute('aria-label').split(':')[0] + ':' + [...column.querySelectorAll('.window .name')].map(name => name.textContent).join(',')).join(' ');
      const hints = [...document.querySelectorAll('#hints span')].slice(0, 2).map(hint => hint.textContent).join(' · ');
      columns[1].querySelector('.window').click();
      return drawn + ' | ' + hints;
    })()`;
  // A refresh from the real windows can land in between: send the board again until it shows.
  let drawn = '';
  for (let attempt = 0; attempt < 10 && drawn === ''; attempt += 1) {
    window.webContents.send('board', update);
    await wait(100);
    drawn = await ask(window, script);
  }
  await wait(300);
  return { ...check, shown: `${drawn} | ${opens().slice(before).join(', ')}` };
}

// A drag that never ended (the panel hid mid-drag) once froze the board: a closed window stayed on it.
async function boardRedrawsAfterLostDrag({ panel }: SmokeApp): Promise<Check> {
  const check = { name: 'panel, the board after a lost drag', expected: 'main:Slack,Dia' };
  const window = panel();
  if (window === undefined) return { ...check, shown: 'no panel window' };
  await ask(window, `(() => { document.querySelector('#board .window')?.dispatchEvent(new DragEvent('dragstart', { dataTransfer: new DataTransfer() })); return ''; })()`);
  window.webContents.send('shown', '', undefined);
  const windows = [
    { id: '41', workspace: 'main', app: 'Slack', title: '', bundle: '' },
    { id: '44', workspace: 'main', app: 'Dia', title: '', bundle: '' },
  ];
  const script = `[...document.querySelectorAll('#board .column')].map(column => column.getAttribute('aria-label').split(':')[0] + ':' + [...column.querySelectorAll('.window .name')].map(name => name.textContent).join(',')).join(' ')`;
  let drawn = '';
  for (let attempt = 0; attempt < 10 && drawn !== check.expected; attempt += 1) {
    window.webContents.send('board', { icons: {}, columns: [{ workspace: 'main', kind: 'home', windows }] });
    await wait(100);
    drawn = await ask(window, script);
  }
  return { ...check, shown: drawn };
}

// The shortcut comes while another app has the keys: the panel takes them, so the arrows work at once.
async function panelTakesTheKeys({ panel, showPanel }: SmokeApp): Promise<Check> {
  const check = { name: 'panel, takes the keys when shown', expected: 'focused | query' };
  panel()?.hide();
  await new Promise(resolve => execFile('osascript', ['-e', 'tell application "Finder" to activate'], resolve));
  await wait(500);
  await showPanel();
  const window = panel();
  if (window === undefined) return { ...check, shown: 'no panel window' };
  // macOS hands the keys over a moment after the call: wait for it, up to two seconds.
  let active = '';
  for (let attempt = 0; attempt < 20 && !(window.isFocused() && active === 'query'); attempt += 1) {
    await wait(100);
    active = await ask(window, `document.hasFocus() ? document.activeElement.id : 'page not focused'`);
  }
  return { ...check, shown: `${window.isFocused() ? 'focused' : 'not focused'} | ${active}` };
}

export async function smokeApp(target: SmokeApp): Promise<void> {
  await wait(STARTUP_MS);
  const checks = [await overlayShowsSteps(target), await panelKeepsSearch(target), await moveWindowAnswers(target),
    await panelFilters(target),
    await panelShowsChecks(target),
    await panelJumps(target),
    await boardShowsWindows(target),
    await boardRedrawsAfterLostDrag(target),
    await panelTakesTheKeys(target),
    await barShowsTabs(target),
    await barOverflows(target),
    await barShowsTheNote(target),
    await barClickSwitches(target),
    await barGoesHome(target),
    await panelStartsAgents(target),
    await panelTakesDetails(target),
    await barTravels(target),
    await barStacksSessions(target),
    await barShowsHovers(target),
    await barComesBack(target),
  ];
  for (const { name, shown, expected } of checks) {
    const ok = shown === expected;
    process.stdout.write(`${ok ? 'ok' : 'FAILED'} smoke test, ${name}: ${shown}\n`);
    if (!ok) process.stdout.write(`expected: ${expected}\n`);
  }
  fs.rmSync(target.dir, { recursive: true, force: true });
  target.exit(checks.every(c => c.shown === c.expected) ? 0 : 1);
}
