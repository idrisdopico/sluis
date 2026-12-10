import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

import { BrowserWindow, ipcMain, screen } from 'electron';

import { createFileAsks } from '../src/adapters/asks/file';

import type { AskShown } from './ask-view';
import { nextAsk } from './ask-view';
import { moveToFocusedArgs } from './panel-workspace';

const POLL_MS = 500;
const RESULT_MS = 1600;

type Options = {
  env: NodeJS.ProcessEnv;
  titleOf: (ticket: string) => string;
  handoffState: () => string;
};

// The gate waits in its hook while this window asks; the answer goes back through the file.
export function watchAsks({ env, titleOf, handoffState }: Options): void {
  const asks = createFileAsks(path.join(os.homedir(), '.sluis', 'asks'));
  asks.listen(process.pid);
  let window: BrowserWindow | undefined;
  let shown: string | undefined;
  let answered = false;

  const close = (): void => {
    window?.destroy();
    window = undefined;
    shown = undefined;
    answered = false;
  };

  const show = (shownAsk: AskShown): void => {
    window ??= new BrowserWindow({
      width: 480,
      height: 300,
      show: false,
      frame: false,
      type: 'panel',
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      vibrancy: 'popover',
      visualEffectState: 'active',
      backgroundColor: '#00000000',
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
    });
    const target = window;
    const { x, y, width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    target.setPosition(Math.round(x + (width - 480) / 2), Math.round(y + height * 0.25));
    void target.loadFile(path.join(__dirname, 'renderer', 'ask.html')).then(() => {
      target.webContents.send('ask', shownAsk);
      target.show();
      try {
        const focused = execFileSync('aerospace', ['list-workspaces', '--focused'], { env, encoding: 'utf8', timeout: 2000 }).trim();
        const move = moveToFocusedArgs(target.getMediaSourceId(), focused);
        if (move !== undefined) execFileSync('aerospace', move, { env, timeout: 2000, stdio: 'ignore' });
      } catch {
        // AeroSpace is not running, or the window is already there.
      }
      target.focus();
    });
  };

  const check = (): void => {
    const pending = asks.pending();
    if (shown !== undefined) {
      // The gate took the request away: it ran out, or the agent's session ended.
      if (!answered && !pending.some(request => request.id === shown)) close();
      return;
    }
    const request = nextAsk(pending, Date.now());
    if (request === undefined) return;
    shown = request.id;
    show({ request, ticket: request.subject, title: titleOf(request.subject), state: handoffState() });
  };

  ipcMain.handle('ask-answer', (_event, id: unknown, answer: unknown) => {
    if (typeof id !== 'string' || id !== shown || (answer !== 'yes' && answer !== 'no')) return;
    answered = true;
    asks.answer(id, answer);
    setTimeout(close, RESULT_MS);
  });

  setInterval(check, POLL_MS);
}
