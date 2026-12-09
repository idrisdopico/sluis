import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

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
const EXPECTED = 'Opening ABC-1 | ticket:done workspace:active';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([promise, wait(ms).then(() => undefined)]);
}

// Plays a fake open into the app's progress folder and asks the real overlay page what it
// shows. A page that does not answer was paused by Chromium: that left the card empty.
export async function smokeOverlay(watcher: OpenWatcher, dir: string): Promise<void> {
  // The real app shows its panel at start-up; an open arrives later, with the panel hidden.
  await wait(STARTUP_MS);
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
      : ((await withTimeout(
          overlay.webContents.executeJavaScript(
            `document.getElementById('heading').textContent + ' | ' +
             [...document.querySelectorAll('#steps li')].map(li => li.querySelector('.label').textContent === 'ABC-1: Smoke test' ? 'ticket:' + li.dataset.state : 'workspace:' + li.dataset.state).join(' ')`,
          ) as Promise<string>,
          PAGE_TIMEOUT_MS,
        )) ?? 'the page did not answer (paused?)');

  const ok = shown === EXPECTED;
  process.stdout.write(`${ok ? 'ok' : 'FAILED'} overlay smoke test: ${shown}\n`);
  if (!ok) process.stdout.write(`expected: ${EXPECTED}\n`);
  fs.rmSync(dir, { recursive: true, force: true });
  app.exit(ok ? 0 : 1);
}
