import fs from 'node:fs';
import path from 'node:path';

import { app, type BrowserWindow } from 'electron';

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
  showBarTabs: (tabs: TabView[]) => void;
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

const barTab = (ticket: string, status: TabView['status'], detail: string): TabView => ({
  task: taskFrom({ ticket, progress: 'building', planApproved: true }),
  title: 'Smoke test',
  workspace: ticket,
  windows: [],
  current: false,
  status,
  detail,
});

// The bar draws the tabs it is sent, and its clock runs on a page that never has focus.
async function barShowsTabs({ bar, showBarTabs }: SmokeApp): Promise<Check> {
  const check = { name: 'top bar', expected: 'ABC-1 ABC-2 | clock runs' };
  const window = bar();
  if (window === undefined) return { ...check, shown: 'no bar window' };
  showBarTabs([barTab('ABC-1', 'working', 'Building'), barTab('ABC-2', 'waiting', 'Approve the plan')]);
  await wait(500);
  const shown = await ask(
    window,
    `[...document.querySelectorAll('#tabs .pill .key')].map(k => k.textContent).join(' ') + ' | ' +
     (/\\d\\d:\\d\\d/.test(document.getElementById('time').textContent) ? 'clock runs' : 'no clock')`,
  );
  return { ...check, shown };
}

// Starts from the app as it normally runs: its panel shows at start-up, an open arrives later.
export async function smokeApp(target: SmokeApp): Promise<void> {
  await wait(STARTUP_MS);
  const checks = [await overlayShowsSteps(target), await panelKeepsSearch(target), await moveWindowAnswers(target), await barShowsTabs(target)];
  for (const { name, shown, expected } of checks) {
    const ok = shown === expected;
    process.stdout.write(`${ok ? 'ok' : 'FAILED'} smoke test, ${name}: ${shown}\n`);
    if (!ok) process.stdout.write(`expected: ${expected}\n`);
  }
  fs.rmSync(target.dir, { recursive: true, force: true });
  app.exit(checks.every(c => c.shown === c.expected) ? 0 : 1);
}
