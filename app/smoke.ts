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
  // The tickets the pages asked to open; the smoke run opens none of them for real.
  opens: () => string[];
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

const pillKeys = `[...document.querySelectorAll('#tabs .pill:not(.more) .key')].map(k => k.textContent)`;

// More tabs than fit, with wide letters: the rest goes into "+N" and nothing is cut off.
async function barOverflows({ bar, showBarTabs }: SmokeApp): Promise<Check> {
  const check = { name: 'top bar with too many tabs', expected: 'all 30 accounted for | "+N" shown | nothing cut off' };
  const window = bar();
  if (window === undefined) return { ...check, shown: 'no bar window' };
  showBarTabs(Array.from({ length: 30 }, (_, index) => barTab(`WWWW-${1000 + index}`, 'working', 'Building')));
  await wait(500);
  const shown = await ask(
    window,
    `(() => {
      const tabs = document.getElementById('tabs');
      const more = tabs.querySelector('.pill.more .key');
      const hidden = more === null ? 0 : Number(more.textContent.slice(1));
      const edge = tabs.getBoundingClientRect().right;
      const cut = [...tabs.children].some(child => child.getBoundingClientRect().right > edge + 0.5);
      return [
        ${pillKeys}.length + hidden === 30 ? 'all 30 accounted for' : ${pillKeys}.length + ' shown, ' + hidden + ' hidden',
        more !== null && hidden > 0 ? '"+N" shown' : 'no "+N"',
        cut ? 'a tab is cut off' : 'nothing cut off',
      ].join(' | ');
    })()`,
  );
  return { ...check, shown };
}

// What a waiting tab asks is on screen, on the tab or beside the clock.
async function barShowsTheNote({ bar, showBarTabs }: SmokeApp): Promise<Check> {
  const check = { name: 'top bar, what a tab asks', expected: 'Approve the plan' };
  const window = bar();
  if (window === undefined) return { ...check, shown: 'no bar window' };
  showBarTabs([barTab('ABC-1', 'working', 'Building'), barTab('ABC-2', 'waiting', 'Approve the plan')]);
  await wait(500);
  return { ...check, shown: await ask(window, `[...document.querySelectorAll('.note')].map(n => n.textContent).join(',') || 'no note'`) };
}

// A click on a tab asks for that ticket, and an open panel goes away first: the bar never
// takes the focus, so the panel would keep it and pull you back.
async function barClickSwitches({ bar, panel, opens }: SmokeApp): Promise<Check> {
  const check = { name: 'top bar, a click with the panel open', expected: 'asked for ABC-2 | panel hidden' };
  const window = bar();
  const shownPanel = panel();
  if (window === undefined || shownPanel === undefined) return { ...check, shown: 'no bar or panel window' };
  shownPanel.show();
  await wait(300);
  await ask(window, `(() => { [...document.querySelectorAll('#tabs .pill')].find(p => p.textContent.includes('ABC-2')).click(); return ''; })()`);
  await wait(500);
  return { ...check, shown: `asked for ${opens().at(-1) ?? 'nothing'} | panel ${shownPanel.isVisible() ? 'still shown' : 'hidden'}` };
}

// Something else closes the bar's window (a close command, a tab's close): a new one shows.
async function barComesBack({ bar }: SmokeApp): Promise<Check> {
  const check = { name: 'top bar after its window was closed', expected: 'a new bar with ABC-1,ABC-2' };
  const old = bar();
  if (old === undefined) return { ...check, shown: 'no bar window' };
  old.destroy();
  for (let attempt = 0; attempt < 15; attempt += 1) {
    await wait(200);
    const next = bar();
    if (next !== undefined && next !== old && !next.isDestroyed() && next.isVisible()) {
      await wait(500);
      return { ...check, shown: `a new bar with ${await ask(next, `${pillKeys}.join(',')`)}` };
    }
  }
  return { ...check, shown: 'no new bar within 3 s' };
}

// Starts from the app as it normally runs: its panel shows at start-up, an open arrives later.
export async function smokeApp(target: SmokeApp): Promise<void> {
  await wait(STARTUP_MS);
  const checks = [await overlayShowsSteps(target), await panelKeepsSearch(target), await moveWindowAnswers(target),
    await barShowsTabs(target),
    await barOverflows(target),
    await barShowsTheNote(target),
    await barClickSwitches(target),
    await barComesBack(target),
  ];
  for (const { name, shown, expected } of checks) {
    const ok = shown === expected;
    process.stdout.write(`${ok ? 'ok' : 'FAILED'} smoke test, ${name}: ${shown}\n`);
    if (!ok) process.stdout.write(`expected: ${expected}\n`);
  }
  fs.rmSync(target.dir, { recursive: true, force: true });
  app.exit(checks.every(c => c.shown === c.expected) ? 0 : 1);
}
